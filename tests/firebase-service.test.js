import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRoomService } from '../functions/roomService.js';

/**
 * Lightweight in-memory Firestore emulator matching the Admin SDK API used by roomService.js.
 */
function createMockFirestore() {
  const store = new Map(); // path -> cloned object

  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

  function docRef(path) {
    const parts = path.split('/');
    return {
      id: parts[parts.length - 1],
      path,
      collection(sub) {
        return colRef(`${path}/${sub}`);
      },
      async get() {
        const data = store.get(path);
        return {
          id: parts[parts.length - 1],
          ref: this,
          exists: data !== undefined,
          data: () => clone(data)
        };
      },
      async set(val) {
        store.set(path, clone(val));
      },
      async update(patch) {
        const cur = store.get(path);
        if (!cur) throw new Error(`Missing doc at ${path}`);
        store.set(path, { ...cur, ...clone(patch) });
      },
      async delete() {
        store.delete(path);
      }
    };
  }

  function colRef(path) {
    return {
      path,
      doc(id) {
        const docId = id || crypto.randomBytes(8).toString('hex');
        return docRef(`${path}/${docId}`);
      },
      async add(val) {
        const ref = this.doc();
        await ref.set(val);
        return ref;
      },
      async get() {
        const prefix = `${path}/`;
        const docs = [];
        for (const [k, v] of store.entries()) {
          if (!k.startsWith(prefix)) continue;
          const rest = k.slice(prefix.length);
          if (!rest.includes('/')) {
            docs.push({
              id: rest,
              ref: docRef(k),
              exists: true,
              data: () => clone(v)
            });
          }
        }
        return { empty: docs.length === 0, docs };
      }
    };
  }

  return {
    store,
    collection: (name) => colRef(name),
    batch() {
      const ops = [];
      return {
        set: (ref, val) => ops.push(() => ref.set(val)),
        update: (ref, patch) => ops.push(() => ref.update(patch)),
        delete: (ref) => ops.push(() => ref.delete()),
        async commit() {
          for (const op of ops) await op();
        }
      };
    },
    async runTransaction(fn) {
      const ops = [];
      const tx = {
        get: (ref) => ref.get(),
        set: (ref, val) => ops.push(() => ref.set(val)),
        update: (ref, patch) => ops.push(() => ref.update(patch)),
        delete: (ref) => ops.push(() => ref.delete())
      };
      const result = await fn(tx);
      for (const op of ops) await op();
      return result;
    }
  };
}

test('Firebase Service: registration, strict 2-player lock, UNO/Quiz isolation, Host ID rotation, Exit & Logs', async () => {
  const db = createMockFirestore();
  const deletedAuthUsers = [];
  const revokedTokensFor = [];
  const authAdmin = {
    revokeRefreshTokens: async (uid) => revokedTokensFor.push(uid),
    deleteUser: async (uid) => deletedAuthUsers.push(uid)
  };
  const svc = createRoomService({ db, authAdmin });

  // 1. Register Alice, Bob, and Eve; duplicate username blocked
  await svc.registerProfile({ uid: 'u1', usernameRaw: 'alice_1', displayNameRaw: 'Alice', ipHash: 'h1' });
  await svc.registerProfile({ uid: 'u2', usernameRaw: 'bob_2', displayNameRaw: 'Bob', ipHash: 'h2' });
  await svc.registerProfile({ uid: 'u3', usernameRaw: 'eve_3', displayNameRaw: 'Eve', ipHash: 'h3' });

  await assert.rejects(
    () => svc.registerProfile({ uid: 'u4', usernameRaw: 'alice_1', displayNameRaw: 'Fake', ipHash: 'h4' }),
    (err) => err.code === 'already-exists'
  );

  // 2. Alice creates PIN-protected Couple UNO room
  const { hostId } = await svc.createRoom({ uid: 'u1', gameType: 'uno', passcode: '2468', ipHash: 'h1' });
  assert.match(hostId, /^DUO-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/);

  // 3. Wrong PIN rejected
  await assert.rejects(
    () => svc.joinRoom({ uid: 'u2', hostIdRaw: hostId, passcode: '9999', ipHash: 'h2' }),
    (err) => err.code === 'permission-denied'
  );

  // 4. Bob joins with right PIN -> room locks at 2/2
  await svc.joinRoom({ uid: 'u2', hostIdRaw: hostId, passcode: '2468', ipHash: 'h2' });

  // 5. Third user Eve blocked even with correct Host ID & PIN!
  await assert.rejects(
    () => svc.joinRoom({ uid: 'u3', hostIdRaw: hostId, passcode: '2468', ipHash: 'h3' }),
    (err) => err.code === 'permission-denied'
  );

  // 6. Verify zero-leak isolation in Firestore documents for UNO
  const publicRoom = db.store.get(`rooms/${hostId}`);
  const alicePrivate = db.store.get(`rooms/${hostId}/private/u1`);
  const bobPrivate = db.store.get(`rooms/${hostId}/private/u2`);
  assert.equal(publicRoom.locked, true);
  assert.equal(publicRoom.publicGameState.myHand.length, 0);
  assert.equal('hands' in publicRoom.publicGameState, false);
  assert.equal('deck' in publicRoom.publicGameState, false);
  assert.equal(alicePrivate.myHand.length, 7);
  assert.equal(bobPrivate.myHand.length, 7);
  assert.notDeepEqual(alicePrivate.myHand, bobPrivate.myHand);

  // 7. Host switches game to Partner Quiz -> rotates Host ID & purges old room
  const sw = await svc.switchGame({ uid: 'u1', gameType: 'quiz', ipHash: 'h1' });
  assert.notEqual(sw.hostId, hostId);
  assert.equal(db.store.has(`rooms/${hostId}`), false);
  assert.equal(db.store.get('users/u1').currentHostId, sw.hostId);
  assert.equal(db.store.get('users/u2').currentHostId, sw.hostId);

  // 8. Quiz secret answer isolated until reveal
  await svc.gameAction({ uid: 'u1', action: { type: 'pick', optionIndex: 1 } });
  const quizPublic = db.store.get(`rooms/${sw.hostId}`).publicGameState;
  const quizBob = db.store.get(`rooms/${sw.hostId}/private/u2`);
  assert.equal(quizPublic.picks.u1, 'locked');
  assert.equal(quizBob.picks.u1, 'locked');

  // 9. Partner (Bob) exits -> stops game on BOTH sides, purges room, clears currentHostId for BOTH
  await db.collection(`rooms/${sw.hostId}/chat`).add({ senderId: 'u1', senderName: 'Alice', text: 'hi', sentAt: 1 });
  await svc.leaveRoom({ uid: 'u2', ipHash: 'h2' });
  assert.equal(db.store.get('users/u1').currentHostId, null);
  assert.equal(db.store.get('users/u2').currentHostId, null);
  assert.equal(db.store.has(`rooms/${sw.hostId}`), false);
  const leftoverChat = await db.collection(`rooms/${sw.hostId}/chat`).get();
  assert.equal(leftoverChat.empty, true);

  // 10. Admin audit logs recorded blocked 3rd-user attempt & wrong passcode
  const adminLogsSnap = await db.collection('admin_logs').get();
  const events = adminLogsSnap.docs.map((d) => d.data().eventType);
  assert.equal(events.includes('room_join_blocked_full'), true);
  assert.equal(events.includes('room_wrong_passcode'), true);

  // 11. Revoke all sessions & delete account cleanly
  await svc.revokeAllSessions({ uid: 'u1', ipHash: 'h1' });
  assert.deepEqual(revokedTokensFor, ['u1']);
  await svc.deleteMyAccount({ uid: 'u1', ipHash: 'h1' });
  assert.deepEqual(deletedAuthUsers, ['u1']);
  assert.equal(db.store.has('users/u1'), false);
  assert.equal(db.store.has('usernames/alice_1'), false);
});
