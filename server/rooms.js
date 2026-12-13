import { GAMES, isValidGameType } from './games/index.js';
import {
  generateHostId,
  hashPassword,
  verifyPassword,
  sanitizeChatText,
  SlidingWindowRateLimiter
} from './security.js';

const MAX_COUPLE_PLAYERS = 2;
const ROOM_IDLE_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

export class RoomManager {
  constructor(db) {
    this.db = db;
    this.rooms = new Map(); // hostId -> room
    this.userToRoom = new Map(); // userId -> hostId
    this.socketsByUser = new Map(); // userId -> Set<WebSocketConnection>
    this.wsLimiter = new SlidingWindowRateLimiter(60, 10_000); // 60 WS messages per 10s
    this.cleanupTimer = setInterval(() => this.pruneIdleRooms(), 5 * 60 * 1000);
    this.cleanupTimer.unref();
  }

  createRoom({ hostUser, gameType, passcode }) {
    if (!isValidGameType(gameType)) {
      return { ok: false, status: 400, error: 'Unsupported game type' };
    }

    // Leave any previous room this user was in
    const prevRoomId = this.userToRoom.get(hostUser.id);
    if (prevRoomId) {
      this.leaveRoom(hostUser.id);
    }

    let hostId = generateHostId();
    while (this.rooms.has(hostId)) {
      hostId = generateHostId();
    }

    const passcodeClean = typeof passcode === 'string' ? passcode.trim() : '';
    if (passcodeClean && (passcodeClean.length < 4 || passcodeClean.length > 24)) {
      return { ok: false, status: 400, error: 'Optional partner passcode must be 4-24 characters' };
    }

    const players = [
      {
        userId: hostUser.id,
        displayName: hostUser.displayName,
        role: 'host',
        joinedAt: Date.now()
      }
    ];

    const engine = GAMES[gameType].engine;
    const room = {
      hostId,
      hostUserId: hostUser.id,
      gameType,
      passcodeHash: passcodeClean ? hashPassword(passcodeClean) : null,
      hasPasscode: Boolean(passcodeClean),
      locked: false,
      players,
      gameState: engine.createInitialState(players),
      chat: [], // Ephemeral in-memory only
      createdAt: Date.now(),
      lastActivityAt: Date.now()
    };

    this.rooms.set(hostId, room);
    this.userToRoom.set(hostUser.id, hostId);
    this.db.logSecurityEvent('room_created', hostUser.id, null, `Room ${hostId} (${gameType})`);

    return { ok: true, room: this.serializeRoomSummary(room, hostUser.id) };
  }

  joinRoom({ partnerUser, hostId, passcode }) {
    const room = this.rooms.get(hostId);
    if (!room) {
      return { ok: false, status: 404, error: 'Host ID not found or room closed' };
    }

    // Allow reconnect if user is already one of the 2 couple members
    const existing = room.players.find((p) => p.userId === partnerUser.id);
    if (existing) {
      this.userToRoom.set(partnerUser.id, hostId);
      room.lastActivityAt = Date.now();
      return { ok: true, room: this.serializeRoomSummary(room, partnerUser.id) };
    }

    // Enforce strict 2-player couple limit
    if (room.players.length >= MAX_COUPLE_PLAYERS || room.locked) {
      this.db.logSecurityEvent(
        'room_join_blocked_full',
        partnerUser.id,
        null,
        `Blocked 3rd user from room ${hostId}`
      );
      return {
        ok: false,
        status: 403,
        error: 'This couple room is full (2/2 players max) and locked for privacy.'
      };
    }

    if (room.passcodeHash) {
      const provided = typeof passcode === 'string' ? passcode.trim() : '';
      if (!provided || !verifyPassword(provided, room.passcodeHash)) {
        this.db.logSecurityEvent('room_wrong_passcode', partnerUser.id, null, `Room ${hostId}`);
        return { ok: false, status: 403, error: 'Incorrect partner passcode' };
      }
    }

    // Leave any previous room
    const prevRoomId = this.userToRoom.get(partnerUser.id);
    if (prevRoomId && prevRoomId !== hostId) {
      this.leaveRoom(partnerUser.id);
    }

    room.players.push({
      userId: partnerUser.id,
      displayName: partnerUser.displayName,
      role: 'partner',
      joinedAt: Date.now()
    });
    room.locked = true; // Auto-lock once both couple partners are in
    room.lastActivityAt = Date.now();

    // Initialize live 2-player game state now that both partners are present
    const engine = GAMES[room.gameType].engine;
    room.gameState = engine.createInitialState(room.players);

    this.userToRoom.set(partnerUser.id, hostId);
    this.db.logSecurityEvent('room_partner_joined', partnerUser.id, null, `Joined ${hostId}`);

    this.broadcastRoomState(room, {
      type: 'partner_joined',
      partnerName: partnerUser.displayName
    });

    return { ok: true, room: this.serializeRoomSummary(room, partnerUser.id) };
  }

  getRoomForUser(userId) {
    const hostId = this.userToRoom.get(userId);
    if (!hostId) return null;
    return this.rooms.get(hostId) || null;
  }

  rotateHostId(room) {
    const oldHostId = room.hostId;
    let newHostId = generateHostId();
    while (newHostId === oldHostId || this.rooms.has(newHostId)) {
      newHostId = generateHostId();
    }
    this.rooms.delete(oldHostId);
    room.hostId = newHostId;
    this.rooms.set(newHostId, room);
    for (const p of room.players) {
      this.userToRoom.set(p.userId, newHostId);
    }
    return newHostId;
  }

  leaveRoom(userId) {
    const hostId = this.userToRoom.get(userId);
    if (!hostId) return;
    const room = this.rooms.get(hostId);
    this.userToRoom.delete(userId);
    if (!room) return;

    const leavingPlayer = room.players.find((p) => p.userId === userId);
    const remainingPlayers = room.players.filter((p) => p.userId !== userId);

    // When either Host or Partner exits, stop the game on both sides and return both to Home
    for (const p of remainingPlayers) {
      this.userToRoom.delete(p.userId);
      this.sendToUser(p.userId, {
        type: 'room_closed',
        reason: `${leavingPlayer?.displayName || 'Partner'} exited the game. Returned to Home page.`
      });
    }

    room.players = [];
    room.chat = [];
    this.rooms.delete(hostId);
    this.db.logSecurityEvent('room_closed', userId, null, `Room ${hostId} exited and purged`);
  }

  attachSocket(userId, ws) {
    let set = this.socketsByUser.get(userId);
    if (!set) {
      set = new Set();
      this.socketsByUser.set(userId, set);
    }
    set.add(ws);

    const room = this.getRoomForUser(userId);
    if (room) {
      ws.sendJson({
        type: 'room_state',
        room: this.serializeRoomSummary(room, userId)
      });
    }

    ws.on('message', (raw) => this.handleSocketMessage(userId, ws, raw));
    ws.on('close', () => {
      const userSockets = this.socketsByUser.get(userId);
      if (userSockets) {
        userSockets.delete(ws);
        if (userSockets.size === 0) {
          this.socketsByUser.delete(userId);
        }
      }
    });
  }

  handleSocketMessage(userId, ws, raw) {
    const rate = this.wsLimiter.check(userId);
    if (!rate.allowed) {
      ws.sendJson({ type: 'error', error: 'Rate limit exceeded. Slow down slightly.' });
      return;
    }

    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      ws.sendJson({ type: 'error', error: 'Malformed message' });
      return;
    }
    if (!msg || typeof msg.type !== 'string') return;

    const room = this.getRoomForUser(userId);
    if (!room) {
      ws.sendJson({ type: 'error', error: 'You are not inside an active couple room' });
      return;
    }
    room.lastActivityAt = Date.now();

    switch (msg.type) {
      case 'sync_room': {
        ws.sendJson({
          type: 'room_state',
          room: this.serializeRoomSummary(room, userId)
        });
        break;
      }

      case 'game_action': {
        const engine = GAMES[room.gameType]?.engine;
        if (!engine) return;
        const action = msg.action && typeof msg.action === 'object' ? msg.action : {};
        const result = engine.handleAction(room.gameState, userId, action);
        if (!result.ok) {
          ws.sendJson({ type: 'error', error: result.error });
          return;
        }
        if (result.matchEnded && room.players.length === 2) {
          this.db.recordMatch({
            userA: room.players[0].userId,
            userB: room.players[1].userId,
            gameType: room.gameType,
            winnerId: result.winnerId,
            summary: result.summary
          });
        }
        this.broadcastRoomState(room);
        break;
      }

      case 'leave_room': {
        this.leaveRoom(userId);
        ws.sendJson({ type: 'room_closed', reason: 'Exited game. Returned to Dashboard.' });
        break;
      }

      case 'switch_game': {
        if (userId !== room.hostUserId) {
          ws.sendJson({ type: 'error', error: 'Only the host can switch games' });
          return;
        }
        if (!isValidGameType(msg.gameType)) {
          ws.sendJson({ type: 'error', error: 'Invalid game selected' });
          return;
        }
        const newHostId = this.rotateHostId(room);
        room.gameType = msg.gameType;
        const engine = GAMES[room.gameType].engine;
        room.gameState = engine.createInitialState(room.players);
        this.broadcastRoomState(room, {
          type: 'game_switched',
          gameType: room.gameType,
          hostId: newHostId
        });
        break;
      }

      case 'chat_message': {
        const text = sanitizeChatText(msg.text);
        if (!text) {
          ws.sendJson({ type: 'error', error: 'Message empty or too long (max 400 chars)' });
          return;
        }
        const sender = room.players.find((p) => p.userId === userId);
        const entry = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          senderId: userId,
          senderName: sender ? sender.displayName : 'Partner',
          text,
          sentAt: Date.now()
        };
        room.chat.push(entry);
        if (room.chat.length > 50) room.chat.shift();
        for (const p of room.players) {
          this.sendToUser(p.userId, { type: 'chat_message', message: entry });
        }
        break;
      }

      // Strictly private 1-to-1 WebRTC signaling relay between the 2 verified partners
      case 'rtc_signal': {
        const partner = room.players.find((p) => p.userId !== userId);
        if (!partner) {
          ws.sendJson({ type: 'error', error: 'Waiting for your partner to join before starting call' });
          return;
        }
        const allowedSignals = new Set([
          'call_invite',
          'call_accept',
          'call_reject',
          'call_end',
          'offer',
          'answer',
          'ice',
          'media_state'
        ]);
        if (!allowedSignals.has(msg.signalType)) return;
        this.sendToUser(partner.userId, {
          type: 'rtc_signal',
          fromUserId: userId,
          signalType: msg.signalType,
          payload: msg.payload ?? null
        });
        break;
      }

      default:
        ws.sendJson({ type: 'error', error: 'Unknown event type' });
    }
  }

  sendToUser(userId, data) {
    const sockets = this.socketsByUser.get(userId);
    if (!sockets) return;
    for (const ws of sockets) {
      ws.sendJson(data);
    }
  }

  broadcastRoomState(room, extraEvent = null) {
    for (const p of room.players) {
      this.sendToUser(p.userId, {
        type: 'room_state',
        room: this.serializeRoomSummary(room, p.userId),
        event: extraEvent
      });
    }
  }

  serializeRoomSummary(room, viewerUserId) {
    const engine = GAMES[room.gameType].engine;
    return {
      hostId: room.hostId,
      hostUserId: room.hostUserId,
      gameType: room.gameType,
      hasPasscode: room.hasPasscode,
      locked: room.locked,
      maxPlayers: MAX_COUPLE_PLAYERS,
      players: room.players.map((p) => ({
        userId: p.userId,
        displayName: p.displayName,
        role: p.role,
        online: this.socketsByUser.has(p.userId)
      })),
      gameState: engine.sanitizeStateForUser(room.gameState, viewerUserId),
      chat: room.chat
    };
  }

  pruneIdleRooms() {
    const now = Date.now();
    for (const [hostId, room] of this.rooms.entries()) {
      if (now - room.lastActivityAt > ROOM_IDLE_TTL_MS) {
        for (const p of room.players) {
          this.userToRoom.delete(p.userId);
          this.sendToUser(p.userId, {
            type: 'room_closed',
            reason: 'Room expired after 2 hours of inactivity for your privacy.'
          });
        }
        room.chat = [];
        this.rooms.delete(hostId);
      }
    }
  }
}
