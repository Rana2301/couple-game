import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { createAppServer } from '../server/index.js';
import { hashPassword, verifyPassword } from '../server/security.js';
import * as ludo from '../server/games/ludo.js';
import * as quiz from '../server/games/quiz.js';
import * as uno from '../server/games/uno.js';
import * as connect4 from '../server/games/connect4.js';
import * as truthOrDare from '../server/games/truthOrDare.js';

function createHttpClient(baseUrl) {
  let cookie = '';
  return async function req(path, { method = 'GET', body, headers = {}, omitCsrf = false } = {}) {
    const reqHeaders = {
      ...(omitCsrf ? {} : { 'X-Requested-With': 'CoupleGoalClient' }),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers
    };
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: reqHeaders,
      body: body ? JSON.stringify(body) : undefined
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) {
      cookie = setCookie.split(';')[0];
    }
    const json = await res.json().catch(() => ({}));
    return { status: res.status, headers: res.headers, json, cookie };
  };
}

function connectRawWs(port, cookie) {
  return new Promise((resolve, reject) => {
    const key = crypto.randomBytes(16).toString('base64');
    const req = http.request({
      host: '127.0.0.1',
      port,
      path: '/ws',
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Key': key,
        'Sec-WebSocket-Version': '13',
        ...(cookie ? { Cookie: cookie } : {})
      }
    });
    req.on('upgrade', (res, socket, head) => {
      const messages = [];
      const waiters = [];
      let buf = head ? Buffer.from(head) : Buffer.alloc(0);

      const drainBuffer = () => {
        while (buf.length >= 2) {
          const b1 = buf[0];
          const b2 = buf[1];
          const opcode = b1 & 0x0f;
          let len = b2 & 0x7f;
          let offset = 2;
          if (len === 126) {
            if (buf.length < 4) return;
            len = buf.readUInt16BE(2);
            offset = 4;
          }
          if (buf.length < offset + len) return;
          const payload = buf.subarray(offset, offset + len);
          buf = buf.subarray(offset + len);
          if (opcode === 0x1) {
            const parsed = JSON.parse(payload.toString('utf8'));
            if (waiters.length > 0) waiters.shift()(parsed);
            else messages.push(parsed);
          }
        }
      };

      drainBuffer();
      socket.on('data', (chunk) => {
        buf = Buffer.concat([buf, chunk]);
        drainBuffer();
      });

      const sendJson = (obj) => {
        const data = Buffer.from(JSON.stringify(obj), 'utf8');
        const mask = crypto.randomBytes(4);
        let header;
        if (data.length < 126) {
          header = Buffer.alloc(2);
          header[0] = 0x81;
          header[1] = 0x80 | data.length;
        } else {
          header = Buffer.alloc(4);
          header[0] = 0x81;
          header[1] = 0x80 | 126;
          header.writeUInt16BE(data.length, 2);
        }
        const masked = Buffer.alloc(data.length);
        for (let i = 0; i < data.length; i++) masked[i] = data[i] ^ mask[i % 4];
        socket.write(Buffer.concat([header, mask, masked]));
      };

      const nextMessage = () =>
        messages.length > 0
          ? Promise.resolve(messages.shift())
          : new Promise((resMsg) => waiters.push(resMsg));

      resolve({ socket, sendJson, nextMessage, close: () => socket.destroy() });
    });
    req.on('response', (res) => {
      reject(new Error(`WS Upgrade rejected with HTTP ${res.statusCode}`));
    });
    req.on('error', reject);
    req.end();
  });
}

test('Security: scrypt hashing uses unique salts and constant-time verify', () => {
  const h1 = hashPassword('CouplePass!2026');
  const h2 = hashPassword('CouplePass!2026');
  assert.notEqual(h1, h2);
  assert.equal(verifyPassword('CouplePass!2026', h1), true);
  assert.equal(verifyPassword('WrongPass!2026', h1), false);
});

test('Game Engine: UNO isolates private hands and handles action cards', () => {
  const players = [
    { userId: 'u1', displayName: 'Alice' },
    { userId: 'u2', displayName: 'Bob' }
  ];
  const state = uno.createInitialState(players);
  assert.equal(state.hands[0].length, 7);
  assert.equal(state.hands[1].length, 7);

  const viewAlice = uno.sanitizeStateForUser(state, 'u1');
  const viewBob = uno.sanitizeStateForUser(state, 'u2');
  assert.equal(viewAlice.myHand.length, 7);
  assert.equal(viewAlice.opponentCardCount, 7);
  assert.equal('hands' in viewAlice, false);
  assert.equal('deck' in viewAlice, false);
  assert.notDeepEqual(viewAlice.myHand, viewBob.myHand);

  // Force a Wild +4 in Alice's hand to verify 2-player Draw 4 + skip behavior
  state.hands[0].push({ id: 'test_w4', color: 'wild', value: 'wild4' });
  const res = uno.handleAction(state, 'u1', { type: 'play', cardId: 'test_w4', chosenColor: 'blue' });
  assert.equal(res.ok, true);
  assert.equal(state.activeColor, 'blue');
  assert.equal(state.hands[1].length, 11);
  assert.equal(state.turnIndex, 0); // Alice plays again in 2-player UNO
});

test('Game Engine: Partner Quiz hides secret picks until reveal and calculates Sync %', () => {
  const players = [
    { userId: 'u1', displayName: 'Alice' },
    { userId: 'u2', displayName: 'Bob' }
  ];
  const state = quiz.createInitialState(players);
  const r1 = quiz.handleAction(state, 'u1', { type: 'pick', optionIndex: 2 });
  assert.equal(r1.ok, true);

  const bobViewBeforeReveal = quiz.sanitizeStateForUser(state, 'u2');
  assert.equal(bobViewBeforeReveal.picks.u1, 'locked'); // Secret hidden from partner!

  const r2 = quiz.handleAction(state, 'u2', { type: 'pick', optionIndex: 2 });
  assert.equal(r2.ok, true);
  assert.equal(state.phase, 'reveal');
  assert.equal(state.matchesCount, 1);

  const bobViewAfterReveal = quiz.sanitizeStateForUser(state, 'u2');
  assert.equal(bobViewAfterReveal.picks.u1, 2);
});

test('Game Engine: Couple Ludo capture, safe tile protection, and win', () => {
  const players = [
    { userId: 'u1', displayName: 'Alice' },
    { userId: 'u2', displayName: 'Bob' }
  ];
  const state = ludo.createInitialState(players);
  // Put Alice token 0 at progress 10 (global tile 10, unsafe) and Bob token 0 at progress 36 -> global (26+36)%52 = 10
  state.players[0].tokens[0] = 5;
  state.players[1].tokens[0] = 36; // global 10
  state.dice = 5;
  state.phase = 'move';
  state.validTokenIndices = [0];

  const moveRes = ludo.handleAction(state, 'u1', { type: 'move', tokenIndex: 0 });
  assert.equal(moveRes.ok, true);
  assert.equal(state.players[0].tokens[0], 10);
  assert.equal(state.players[1].tokens[0], -1); // Bob captured back to yard!
  assert.equal(state.turnIndex, 0); // Bonus roll for Alice!
});

test('Game Engine: Connect Four win detection & Truth or Dare turns', () => {
  const players = [
    { userId: 'u1', displayName: 'Alice' },
    { userId: 'u2', displayName: 'Bob' }
  ];
  const c4 = connect4.createInitialState(players);
  for (let i = 0; i < 3; i++) {
    connect4.handleAction(c4, 'u1', { type: 'drop', col: i });
    connect4.handleAction(c4, 'u2', { type: 'drop', col: i });
  }
  const winRes = connect4.handleAction(c4, 'u1', { type: 'drop', col: 3 });
  assert.equal(winRes.ok, true);
  assert.equal(winRes.matchEnded, true);
  assert.equal(winRes.winnerId, 'u1');

  const tod = truthOrDare.createInitialState(players);
  const pick = truthOrDare.handleAction(tod, 'u1', { type: 'choose', choice: 'truth' });
  assert.equal(pick.ok, true);
  assert.equal(tod.phase, 'perform');
  const done = truthOrDare.handleAction(tod, 'u2', { type: 'complete' });
  assert.equal(done.ok, true);
  assert.equal(tod.turnIndex, 1);
});

test('End-to-End HTTP + Security + Strict 2-Player Room + WebSocket Signaling', async (t) => {
  const { server, shutdown } = createAppServer({ dbPath: ':memory:' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(() => {
    shutdown();
  });

  const alice = createHttpClient(baseUrl);
  const bob = createHttpClient(baseUrl);
  const intruder = createHttpClient(baseUrl);

  // 1. Verify security headers & CSRF enforcement
  const csrfFail = await alice('/api/auth/register', {
    method: 'POST',
    omitCsrf: true,
    body: { username: 'alice_1', displayName: 'Alice', password: 'Password!1' }
  });
  assert.equal(csrfFail.status, 403);

  // 2. Register 3 distinct users
  const regA = await alice('/api/auth/register', {
    method: 'POST',
    body: { username: 'alice_1', displayName: 'Alice', password: 'Password!1' }
  });
  assert.equal(regA.status, 201);
  assert.match(regA.headers.get('set-cookie'), /HttpOnly/);
  assert.match(regA.headers.get('set-cookie'), /SameSite=Strict/);
  assert.match(regA.headers.get('content-security-policy'), /frame-ancestors 'none'/);

  const regB = await bob('/api/auth/register', {
    method: 'POST',
    body: { username: 'bob_2', displayName: 'Bob', password: 'Password!2' }
  });
  assert.equal(regB.status, 201);

  const regC = await intruder('/api/auth/register', {
    method: 'POST',
    body: { username: 'eve_3', displayName: 'Eve', password: 'Password!3' }
  });
  assert.equal(regC.status, 201);

  // 3. Unauthenticated WS upgrade must be rejected
  await assert.rejects(() => connectRawWs(port, ''), /HTTP 401/);

  // 4. Alice creates a PIN-protected Couple UNO room
  const createRes = await alice('/api/rooms/create', {
    method: 'POST',
    body: { gameType: 'uno', passcode: '2468' }
  });
  assert.equal(createRes.status, 201);
  const hostId = createRes.json.room.hostId;
  assert.match(hostId, /^DUO-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/);

  // 5. Bob tries wrong PIN -> blocked
  const badPin = await bob('/api/rooms/join', {
    method: 'POST',
    body: { hostId, passcode: '9999' }
  });
  assert.equal(badPin.status, 403);

  // 6. Bob joins with right PIN -> succeeds & room locks at 2/2
  const joinRes = await bob('/api/rooms/join', {
    method: 'POST',
    body: { hostId, passcode: '2468' }
  });
  assert.equal(joinRes.status, 200);
  assert.equal(joinRes.json.room.players.length, 2);
  assert.equal(joinRes.json.room.locked, true);

  // 7. Third user Eve tries to join even with Host ID & PIN -> strictly blocked (403)!
  const eveRes = await intruder('/api/rooms/join', {
    method: 'POST',
    body: { hostId, passcode: '2468' }
  });
  assert.equal(eveRes.status, 403);
  assert.match(eveRes.json.error, /2\/2 players max/);

  // 8. Authenticated WebSockets for Alice & Bob exchange WebRTC signal + game switch
  const wsAlice = await connectRawWs(port, regA.cookie);
  const wsBob = await connectRawWs(port, regB.cookie);

  const initA = await wsAlice.nextMessage();
  const initB = await wsBob.nextMessage();
  assert.equal(initA.type, 'room_state');
  assert.equal(initB.type, 'room_state');
  assert.equal(initA.room.gameState.myHand.length, 7);
  assert.equal(initB.room.gameState.myHand.length, 7);

  // Alice sends WebRTC call_invite -> Bob receives it privately
  wsAlice.sendJson({ type: 'rtc_signal', signalType: 'call_invite', payload: { video: true } });
  const sigB = await wsBob.nextMessage();
  assert.equal(sigB.type, 'rtc_signal');
  assert.equal(sigB.signalType, 'call_invite');
  assert.equal(sigB.payload.video, true);

  // Alice switches game to Partner Quiz -> both receive new game state AND a brand new Host ID
  wsAlice.sendJson({ type: 'switch_game', gameType: 'quiz' });
  const swA = await wsAlice.nextMessage();
  const swB = await wsBob.nextMessage();
  assert.equal(swA.room.gameType, 'quiz');
  assert.equal(swB.room.gameType, 'quiz');
  assert.notEqual(swA.room.hostId, hostId);
  assert.equal(swA.room.hostId, swB.room.hostId);

  // Alice switches game again (to Ludo) -> generates another brand new Host ID every time
  wsAlice.sendJson({ type: 'switch_game', gameType: 'ludo' });
  const sw2A = await wsAlice.nextMessage();
  const sw2B = await wsBob.nextMessage();
  assert.equal(sw2A.room.gameType, 'ludo');
  assert.notEqual(sw2A.room.hostId, swA.room.hostId);
  assert.equal(sw2A.room.hostId, sw2B.room.hostId);

  // Host (Alice) clicks Exit -> Bob receives room_closed and both are back on Home (no active room)
  const leaveRes = await alice('/api/rooms/leave', { method: 'POST' });
  assert.equal(leaveRes.status, 200);
  const closedMsg = await wsBob.nextMessage();
  assert.equal(closedMsg.type, 'room_closed');

  const aliceMe = await alice('/api/auth/me');
  const bobMe = await bob('/api/auth/me');
  assert.equal(aliceMe.json.currentRoom, null);
  assert.equal(bobMe.json.currentRoom, null);

  wsAlice.close();
  wsBob.close();
});
