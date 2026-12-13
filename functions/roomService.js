import { GAMES, isValidGameType } from './games/index.js';
import {
  generateHostId,
  hashSecret,
  verifySecret,
  validateUsername,
  validateDisplayName,
  validateHostId
} from './security.js';

export class ServiceError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code; // Maps to Firebase HttpsError codes: 'invalid-argument', 'permission-denied', 'not-found', 'already-exists', 'resource-exhausted'
  }
}

function buildPublicAndPrivate(gameType, gameState, players) {
  const engine = GAMES[gameType].engine;
  const publicGameState = engine.sanitizeStateForUser(gameState, '__public__');
  const privateByUid = {};
  for (const p of players) {
    privateByUid[p.userId] = engine.sanitizeStateForUser(gameState, p.userId);
  }
  return { publicGameState, privateByUid };
}

async function deleteCollectionDocs(db, colRef) {
  const snap = await colRef.get();
  if (snap.empty) return;
  const batch = db.batch();
  for (const doc of snap.docs) {
    batch.delete(doc.ref);
  }
  await batch.commit();
}

export async function purgeRoomDocument(db, hostId) {
  const roomRef = db.collection('rooms').doc(hostId);
  await Promise.all([
    deleteCollectionDocs(db, roomRef.collection('server_state')),
    deleteCollectionDocs(db, roomRef.collection('private')),
    deleteCollectionDocs(db, roomRef.collection('chat')),
    deleteCollectionDocs(db, roomRef.collection('signals')),
    deleteCollectionDocs(db, roomRef.collection('pin_check'))
  ]);
  await roomRef.delete();
}

async function writeAuditLog(db, { eventType, uid, ipHash, detail }) {
  const now = Date.now();
  await db.collection('admin_logs').add({
    eventType,
    uid: uid || null,
    ipHash: ipHash || 'unknown',
    detail: String(detail || '').slice(0, 240),
    createdAt: now
  });
  if (uid) {
    await db.collection('users').doc(uid).collection('security_events').add({
      eventType,
      detail: String(detail || '').slice(0, 240),
      createdAt: now
    });
  }
}

async function checkRateLimit(db, key, maxHits, windowMs) {
  const now = Date.now();
  const cutoff = now - windowMs;
  const ref = db.collection('rate_limits').doc(key);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const prev = snap.exists ? (snap.data().hits || []).filter((t) => t > cutoff) : [];
    if (prev.length >= maxHits) {
      throw new ServiceError('resource-exhausted', 'Too many attempts. Please wait a minute.');
    }
    prev.push(now);
    tx.set(ref, { hits: prev, updatedAt: now });
  });
}

export function createRoomService({ db, authAdmin = null }) {
  return {
    async registerProfile({ uid, usernameRaw, displayNameRaw, ipHash }) {
      await checkRateLimit(db, `reg_ip_${ipHash || 'unknown'}`, 10, 60_000);
      const username = validateUsername(usernameRaw);
      const displayName = validateDisplayName(displayNameRaw);
      if (!username) {
        throw new ServiceError(
          'invalid-argument',
          'Username must be 3-24 characters using lowercase letters, numbers, or _'
        );
      }
      if (!displayName) {
        throw new ServiceError(
          'invalid-argument',
          'Display name must be 2-32 characters without control characters'
        );
      }

      const now = Date.now();
      const userRef = db.collection('users').doc(uid);
      const unameRef = db.collection('usernames').doc(username);

      await db.runTransaction(async (tx) => {
        const [userSnap, unameSnap] = await Promise.all([tx.get(userRef), tx.get(unameRef)]);
        if (userSnap.exists) {
          throw new ServiceError('already-exists', 'Profile already exists');
        }
        if (unameSnap.exists) {
          throw new ServiceError('already-exists', 'Username is already taken');
        }
        tx.set(unameRef, { uid, createdAt: now });
        tx.set(userRef, {
          uid,
          username,
          displayName,
          currentHostId: null,
          createdAt: now,
          lastLoginAt: now
        });
      });

      await writeAuditLog(db, {
        eventType: 'account_registered',
        uid,
        ipHash,
        detail: `Profile @${username} created`
      });

      return { uid, username, displayName };
    },

    async loginAudit({ uid, ipHash }) {
      const userRef = db.collection('users').doc(uid);
      const snap = await userRef.get();
      if (!snap.exists) {
        throw new ServiceError('not-found', 'User profile not found');
      }
      await userRef.update({ lastLoginAt: Date.now() });
      await writeAuditLog(db, {
        eventType: 'login_success',
        uid,
        ipHash,
        detail: 'Authenticated via Firebase Auth'
      });
      const data = snap.data();
      return {
        uid: data.uid,
        username: data.username,
        displayName: data.displayName,
        currentHostId: data.currentHostId || null
      };
    },

    async createRoom({ uid, gameType, passcode, ipHash }) {
      await checkRateLimit(db, `create_ip_${ipHash || 'unknown'}`, 15, 60_000);
      if (!isValidGameType(gameType)) {
        throw new ServiceError('invalid-argument', 'Unsupported game type');
      }
      const passcodeClean = typeof passcode === 'string' ? passcode.trim() : '';
      if (passcodeClean && (passcodeClean.length < 4 || passcodeClean.length > 24)) {
        throw new ServiceError('invalid-argument', 'Optional partner passcode must be 4-24 characters');
      }

      const userSnap = await db.collection('users').doc(uid).get();
      if (!userSnap.exists) {
        throw new ServiceError('failed-precondition', 'Complete your profile first');
      }
      const user = userSnap.data();

      if (user.currentHostId) {
        await this.leaveRoom({ uid, ipHash });
      }

      let hostId = generateHostId();
      while ((await db.collection('rooms').doc(hostId).get()).exists) {
        hostId = generateHostId();
      }

      const now = Date.now();
      const players = [{ userId: uid, displayName: user.displayName, role: 'host', joinedAt: now }];
      const engine = GAMES[gameType].engine;
      const fullGameState = engine.createInitialState(players);
      const { publicGameState, privateByUid } = buildPublicAndPrivate(gameType, fullGameState, players);

      const roomRef = db.collection('rooms').doc(hostId);
      const batch = db.batch();
      batch.set(roomRef, {
        hostId,
        hostUserId: uid,
        gameType,
        hasPasscode: Boolean(passcodeClean),
        locked: false,
        maxPlayers: 2,
        playerIds: [uid],
        players,
        publicGameState,
        createdAt: now,
        lastActivityAt: now
      });
      batch.set(roomRef.collection('server_state').doc('raw'), {
        passcodeHash: passcodeClean ? hashSecret(passcodeClean) : null,
        gameState: fullGameState
      });
      batch.set(roomRef.collection('private').doc(uid), privateByUid[uid]);
      batch.update(db.collection('users').doc(uid), { currentHostId: hostId });
      await batch.commit();

      await writeAuditLog(db, {
        eventType: 'room_created',
        uid,
        ipHash,
        detail: `Room ${hostId} (${gameType})`
      });

      return { hostId };
    },

    async joinRoom({ uid, hostIdRaw, passcode, ipHash }) {
      const hostId = validateHostId(hostIdRaw);
      if (!hostId) {
        throw new ServiceError('invalid-argument', 'Invalid Host ID format (expected DUO-XXXX-XXXX)');
      }

      await checkRateLimit(db, `join_${uid}`, 12, 60_000);
      await checkRateLimit(db, `join_ip_${ipHash || 'unknown'}`, 20, 60_000);
      await checkRateLimit(db, `join_room_${hostId}`, 10, 60_000);

      const userSnap = await db.collection('users').doc(uid).get();
      if (!userSnap.exists) {
        throw new ServiceError('failed-precondition', 'Complete your profile first');
      }
      const user = userSnap.data();

      if (user.currentHostId && user.currentHostId !== hostId) {
        await this.leaveRoom({ uid, ipHash });
      }

      const roomRef = db.collection('rooms').doc(hostId);
      const secretRef = roomRef.collection('server_state').doc('raw');

      let outcomeEvent = null;

      await db.runTransaction(async (tx) => {
        const [roomSnap, secretSnap] = await Promise.all([tx.get(roomRef), tx.get(secretRef)]);
        if (!roomSnap.exists || !secretSnap.exists) {
          throw new ServiceError('not-found', 'Host ID not found or room closed');
        }
        const room = roomSnap.data();
        const secret = secretSnap.data();

        // Already a member -> reconnect cleanly
        if (room.playerIds.includes(uid)) {
          tx.update(db.collection('users').doc(uid), { currentHostId: hostId });
          tx.update(roomRef, { lastActivityAt: Date.now() });
          return;
        }

        // Strict 2-player couple limit
        if (room.playerIds.length >= 2 || room.locked) {
          outcomeEvent = 'room_join_blocked_full';
          throw new ServiceError(
            'permission-denied',
            'This couple room is full (2/2 players max) and locked for privacy.'
          );
        }

        if (secret.passcodeHash) {
          const provided = typeof passcode === 'string' ? passcode.trim() : '';
          if (!provided || !verifySecret(provided, secret.passcodeHash)) {
            outcomeEvent = 'room_wrong_passcode';
            throw new ServiceError('permission-denied', 'Incorrect partner passcode');
          }
        }

        const now = Date.now();
        const players = [
          ...room.players,
          { userId: uid, displayName: user.displayName, role: 'partner', joinedAt: now }
        ];
        const playerIds = players.map((p) => p.userId);
        const engine = GAMES[room.gameType].engine;
        const fullGameState = engine.createInitialState(players);
        const { publicGameState, privateByUid } = buildPublicAndPrivate(room.gameType, fullGameState, players);

        tx.update(roomRef, {
          players,
          playerIds,
          locked: true,
          publicGameState,
          lastActivityAt: now
        });
        tx.update(secretRef, { gameState: fullGameState });
        for (const p of players) {
          tx.set(roomRef.collection('private').doc(p.userId), privateByUid[p.userId]);
        }
        tx.update(db.collection('users').doc(uid), { currentHostId: hostId });
      }).catch(async (err) => {
        if (outcomeEvent) {
          await writeAuditLog(db, {
            eventType: outcomeEvent,
            uid,
            ipHash,
            detail: `Room ${hostId}`
          });
        }
        throw err;
      });

      await writeAuditLog(db, {
        eventType: 'room_partner_joined',
        uid,
        ipHash,
        detail: `Joined ${hostId}`
      });

      return { hostId };
    },

    async switchGame({ uid, gameType, ipHash }) {
      if (!isValidGameType(gameType)) {
        throw new ServiceError('invalid-argument', 'Unsupported game type');
      }

      const userSnap = await db.collection('users').doc(uid).get();
      const oldHostId = userSnap.data()?.currentHostId;
      if (!oldHostId) {
        throw new ServiceError('failed-precondition', 'No active room');
      }

      const oldRoomRef = db.collection('rooms').doc(oldHostId);
      const [oldRoomSnap, oldSecretSnap] = await Promise.all([
        oldRoomRef.get(),
        oldRoomRef.collection('server_state').doc('raw').get()
      ]);
      if (!oldRoomSnap.exists || !oldSecretSnap.exists) {
        throw new ServiceError('not-found', 'Active room not found');
      }

      const oldRoom = oldRoomSnap.data();
      if (oldRoom.hostUserId !== uid) {
        throw new ServiceError('permission-denied', 'Only the host can select a new game');
      }

      // Generate a brand-new Private Host ID every time a new game is selected
      let newHostId = generateHostId();
      while (newHostId === oldHostId || (await db.collection('rooms').doc(newHostId).get()).exists) {
        newHostId = generateHostId();
      }

      const now = Date.now();
      const engine = GAMES[gameType].engine;
      const fullGameState = engine.createInitialState(oldRoom.players);
      const { publicGameState, privateByUid } = buildPublicAndPrivate(gameType, fullGameState, oldRoom.players);

      const newRoomRef = db.collection('rooms').doc(newHostId);
      const batch = db.batch();
      batch.set(newRoomRef, {
        hostId: newHostId,
        hostUserId: oldRoom.hostUserId,
        gameType,
        hasPasscode: oldRoom.hasPasscode,
        locked: oldRoom.locked,
        maxPlayers: 2,
        playerIds: oldRoom.playerIds,
        players: oldRoom.players,
        publicGameState,
        createdAt: now,
        lastActivityAt: now
      });
      batch.set(newRoomRef.collection('server_state').doc('raw'), {
        passcodeHash: oldSecretSnap.data().passcodeHash || null,
        gameState: fullGameState
      });
      for (const p of oldRoom.players) {
        batch.set(newRoomRef.collection('private').doc(p.userId), privateByUid[p.userId]);
        batch.update(db.collection('users').doc(p.userId), { currentHostId: newHostId });
      }
      await batch.commit();

      // Remove old room & its private/chat/signals subcollections
      await purgeRoomDocument(db, oldHostId);

      await writeAuditLog(db, {
        eventType: 'game_switched_new_host_id',
        uid,
        ipHash,
        detail: `${oldHostId} -> ${newHostId} (${gameType})`
      });

      return { hostId: newHostId, gameType };
    },

    async gameAction({ uid, action }) {
      const userSnap = await db.collection('users').doc(uid).get();
      const hostId = userSnap.data()?.currentHostId;
      if (!hostId) {
        throw new ServiceError('failed-precondition', 'Not inside an active room');
      }

      const roomRef = db.collection('rooms').doc(hostId);
      const secretRef = roomRef.collection('server_state').doc('raw');
      let endedMatchInfo = null;
      let roomPlayers = [];
      let gameType = null;

      await db.runTransaction(async (tx) => {
        const [roomSnap, secretSnap] = await Promise.all([tx.get(roomRef), tx.get(secretRef)]);
        if (!roomSnap.exists || !secretSnap.exists) {
          throw new ServiceError('not-found', 'Room closed');
        }
        const room = roomSnap.data();
        if (!room.playerIds.includes(uid)) {
          throw new ServiceError('permission-denied', 'Not a member of this room');
        }

        gameType = room.gameType;
        roomPlayers = room.players;
        const engine = GAMES[room.gameType].engine;
        const fullGameState = secretSnap.data().gameState;
        const res = engine.handleAction(fullGameState, uid, action || {});
        if (!res.ok) {
          throw new ServiceError('invalid-argument', res.error);
        }

        const { publicGameState, privateByUid } = buildPublicAndPrivate(
          room.gameType,
          res.state,
          room.players
        );

        tx.update(roomRef, { publicGameState, lastActivityAt: Date.now() });
        tx.update(secretRef, { gameState: res.state });
        for (const p of room.players) {
          tx.set(roomRef.collection('private').doc(p.userId), privateByUid[p.userId]);
        }

        if (res.matchEnded && room.players.length === 2) {
          endedMatchInfo = {
            gameType: room.gameType,
            winnerId: res.winnerId || null,
            summary: res.summary || room.gameType,
            playedAt: Date.now()
          };
        }
      });

      if (endedMatchInfo) {
        await Promise.all(
          roomPlayers.map((p) => db.collection('users').doc(p.userId).collection('matches').add(endedMatchInfo))
        );
        await writeAuditLog(db, {
          eventType: 'match_completed',
          uid,
          ipHash: null,
          detail: `${gameType}: ${endedMatchInfo.summary}`
        });
      }

      return { ok: true };
    },

    async leaveRoom({ uid, ipHash }) {
      const userSnap = await db.collection('users').doc(uid).get();
      if (!userSnap.exists) return { ok: true };
      const hostId = userSnap.data().currentHostId;
      if (!hostId) return { ok: true };

      const roomRef = db.collection('rooms').doc(hostId);
      const roomSnap = await roomRef.get();
      if (roomSnap.exists) {
        const room = roomSnap.data();
        const batch = db.batch();
        for (const pId of room.playerIds || []) {
          batch.update(db.collection('users').doc(pId), { currentHostId: null });
        }
        await batch.commit();
        await purgeRoomDocument(db, hostId);
      } else {
        await db.collection('users').doc(uid).update({ currentHostId: null });
      }

      await writeAuditLog(db, {
        eventType: 'room_closed',
        uid,
        ipHash,
        detail: `Room ${hostId} exited and purged`
      });

      return { ok: true };
    },

    async revokeAllSessions({ uid, ipHash }) {
      if (authAdmin) {
        await authAdmin.revokeRefreshTokens(uid);
      }
      await writeAuditLog(db, {
        eventType: 'logout_all_sessions',
        uid,
        ipHash,
        detail: 'All refresh tokens revoked'
      });
      return { ok: true };
    },

    async deleteMyAccount({ uid, ipHash }) {
      await this.leaveRoom({ uid, ipHash });
      const userRef = db.collection('users').doc(uid);
      const snap = await userRef.get();
      if (snap.exists) {
        const { username } = snap.data();
        if (username) {
          await db.collection('usernames').doc(username).delete();
        }
        await deleteCollectionDocs(db, userRef.collection('security_events'));
        await deleteCollectionDocs(db, userRef.collection('matches'));
        await userRef.delete();
      }
      await writeAuditLog(db, {
        eventType: 'account_deleted',
        uid: null,
        ipHash,
        detail: 'User requested complete profile and personal log deletion'
      });
      if (authAdmin) {
        await authAdmin.deleteUser(uid);
      }
      return { ok: true };
    }
  };
}
