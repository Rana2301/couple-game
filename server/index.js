import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './db.js';
import { GAMES } from './games/index.js';
import { RoomManager } from './rooms.js';
import { upgradeToWebSocket } from './ws.js';
import {
  applySecurityHeaders,
  generateId,
  getClientIp,
  hashIpForAudit,
  hashPassword,
  LoginLockoutTracker,
  parseCookies,
  readJsonBody,
  signSessionToken,
  SlidingWindowRateLimiter,
  validateDisplayName,
  validateHostId,
  validatePassword,
  validateUsername,
  verifyCsrfOrigin,
  verifyPassword,
  verifySessionToken
} from './security.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');
const SESSION_COOKIE = 'couplegoal_sid';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function sendJson(res, statusCode, body) {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload)
  });
  res.end(payload);
}

function setSessionCookie(res, token, maxAgeSec, isHttps) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAgeSec}`
  ];
  if (isHttps) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res, isHttps) {
  const parts = [
    `${SESSION_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    'Max-Age=0'
  ];
  if (isHttps) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function createAppServer({ dbPath } = {}) {
  const db = createDatabase(dbPath);
  const rooms = new RoomManager(db);

  const authLimiter = new SlidingWindowRateLimiter(15, 60_000); // 15 auth attempts / min / IP
  const roomJoinLimiter = new SlidingWindowRateLimiter(12, 60_000); // 12 room join attempts / min / IP
  const apiLimiter = new SlidingWindowRateLimiter(120, 60_000); // 120 API calls / min / IP
  const lockout = new LoginLockoutTracker(5, 10 * 60 * 1000);

  // Dummy hash for constant-time delay when username doesn't exist (prevents user enumeration)
  const DUMMY_HASH = hashPassword('DummyConstantTimeCheck!99');

  function authenticateRequest(req) {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE];
    if (!token) return null;
    const parsed = verifySessionToken(token);
    if (!parsed) return null;
    const session = db.findActiveSession(parsed.sid);
    if (!session) return null;
    return {
      sessionId: session.id,
      user: {
        id: session.user_id,
        username: session.username,
        displayName: session.display_name
      }
    };
  }

  const server = http.createServer(async (req, res) => {
    const isHttps =
      req.socket.encrypted ||
      (process.env.TRUST_PROXY === '1' && req.headers['x-forwarded-proto'] === 'https');
    applySecurityHeaders(res, isHttps);

    const ip = getClientIp(req);
    const ipHash = hashIpForAudit(ip);
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = urlObj.pathname;
    const method = (req.method || 'GET').toUpperCase();

    if (pathname.startsWith('/api/')) {
      const apiRate = apiLimiter.check(ip);
      if (!apiRate.allowed) {
        res.setHeader('Retry-After', String(apiRate.retryAfterSec));
        return sendJson(res, 429, { error: 'Too many requests. Please wait a moment.' });
      }

      if (!verifyCsrfOrigin(req)) {
        return sendJson(res, 403, { error: 'Security check failed (CSRF/Origin mismatch)' });
      }

      try {
        if (method === 'GET' && pathname === '/api/health') {
          return sendJson(res, 200, { ok: true, service: 'Couple Goal Arcade' });
        }

        if (method === 'GET' && pathname === '/api/games') {
          const list = Object.values(GAMES).map(({ id, name, subtitle }) => ({ id, name, subtitle }));
          return sendJson(res, 200, { games: list });
        }

        if (method === 'POST' && pathname === '/api/auth/register') {
          const rate = authLimiter.check(`reg:${ip}`);
          if (!rate.allowed) {
            res.setHeader('Retry-After', String(rate.retryAfterSec));
            return sendJson(res, 429, { error: 'Too many registration attempts. Try again shortly.' });
          }
          const body = await readJsonBody(req);
          const username = validateUsername(body.username);
          const displayName = validateDisplayName(body.displayName);
          const pwCheck = validatePassword(body.password);

          if (!username) {
            return sendJson(res, 400, {
              error: 'Username must be 3-24 characters using lowercase letters, numbers, or _'
            });
          }
          if (!displayName) {
            return sendJson(res, 400, {
              error: 'Display name must be 2-32 characters without special control characters'
            });
          }
          if (!pwCheck.valid) {
            return sendJson(res, 400, { error: pwCheck.reason });
          }

          const existing = db.findUserByUsername(username);
          if (existing) {
            return sendJson(res, 409, { error: 'Username is already taken' });
          }

          const userId = generateId(16);
          const passwordHash = hashPassword(body.password);
          db.createUser({ id: userId, username, displayName, passwordHash });

          const sessionId = generateId(24);
          const expiresAt = Date.now() + SESSION_TTL_MS;
          db.createSession({
            id: sessionId,
            userId,
            expiresAt,
            userAgent: req.headers['user-agent']
          });
          db.logSecurityEvent('account_registered', userId, ipHash, 'Account created with scrypt');

          const token = signSessionToken(sessionId, expiresAt);
          setSessionCookie(res, token, Math.floor(SESSION_TTL_MS / 1000), isHttps);

          return sendJson(res, 201, {
            user: { id: userId, username, displayName }
          });
        }

        if (method === 'POST' && pathname === '/api/auth/login') {
          const rate = authLimiter.check(`login:${ip}`);
          if (!rate.allowed) {
            res.setHeader('Retry-After', String(rate.retryAfterSec));
            return sendJson(res, 429, { error: 'Too many login attempts. Please wait a minute.' });
          }
          const body = await readJsonBody(req);
          const username = validateUsername(body.username);
          const password = typeof body.password === 'string' ? body.password : '';
          if (!username || !password) {
            return sendJson(res, 400, { error: 'Username and password are required' });
          }

          const lockKey = `${username}:${ip}`;
          const lockState = lockout.isLocked(lockKey);
          if (lockState.locked) {
            res.setHeader('Retry-After', String(lockState.retryAfterSec));
            return sendJson(res, 429, {
              error: `Account temporarily locked after repeated failures. Try again in ${lockState.retryAfterSec}s.`
            });
          }

          const user = db.findUserByUsername(username);
          const hashToCheck = user ? user.password_hash : DUMMY_HASH;
          const valid = verifyPassword(password, hashToCheck);

          if (!user || !valid) {
            lockout.recordFailure(lockKey);
            if (user) {
              db.logSecurityEvent('login_failed', user.id, ipHash, 'Incorrect password');
            }
            return sendJson(res, 401, { error: 'Invalid username or password' });
          }

          lockout.clear(lockKey);
          db.updateLastLogin(user.id);

          const sessionId = generateId(24);
          const expiresAt = Date.now() + SESSION_TTL_MS;
          db.createSession({
            id: sessionId,
            userId: user.id,
            expiresAt,
            userAgent: req.headers['user-agent']
          });
          db.logSecurityEvent('login_success', user.id, ipHash, 'Authenticated session started');

          const token = signSessionToken(sessionId, expiresAt);
          setSessionCookie(res, token, Math.floor(SESSION_TTL_MS / 1000), isHttps);

          return sendJson(res, 200, {
            user: {
              id: user.id,
              username: user.username,
              displayName: user.display_name
            }
          });
        }

        if (method === 'POST' && pathname === '/api/auth/logout') {
          const auth = authenticateRequest(req);
          if (auth) {
            db.revokeSession(auth.sessionId);
            db.logSecurityEvent('logout', auth.user.id, ipHash, 'Session revoked');
          }
          clearSessionCookie(res, isHttps);
          return sendJson(res, 200, { ok: true });
        }

        if (method === 'POST' && pathname === '/api/auth/logout-all') {
          const auth = authenticateRequest(req);
          if (!auth) return sendJson(res, 401, { error: 'Authentication required' });
          db.revokeAllUserSessions(auth.user.id);
          db.logSecurityEvent('logout_all_sessions', auth.user.id, ipHash, 'All sessions revoked');
          clearSessionCookie(res, isHttps);
          return sendJson(res, 200, { ok: true });
        }

        if (method === 'GET' && pathname === '/api/auth/me') {
          const auth = authenticateRequest(req);
          if (!auth) return sendJson(res, 401, { error: 'Not logged in' });
          const currentRoom = rooms.getRoomForUser(auth.user.id);
          return sendJson(res, 200, {
            user: auth.user,
            currentRoom: currentRoom ? rooms.serializeRoomSummary(currentRoom, auth.user.id) : null,
            recentMatches: db.getUserMatches(auth.user.id),
            securityEvents: db.getRecentUserSecurityEvents(auth.user.id)
          });
        }

        if (method === 'GET' && pathname === '/api/security/status') {
          const auth = authenticateRequest(req);
          return sendJson(res, 200, {
            protections: [
              'scrypt password hashing (random 16-byte salt + timing-safe comparison)',
              'HMAC-SHA256 signed HttpOnly + SameSite=Strict session cookies with server-side revocation',
              'CSRF Origin/Header verification on all mutating endpoints',
              'Strict Content-Security-Policy (no inline scripts, frame-ancestors none)',
              'Sliding-window rate limiting + brute-force login lockout',
              'Cryptographic 40-bit Host IDs + strict 2-player couple room lock + optional partner PIN',
              'Server-authoritative game state with per-user secret isolation (UNO hands & Quiz picks)',
              'Peer-to-peer WebRTC DTLS-SRTP encrypted voice & video (never recorded on server)',
              'Ephemeral in-memory couple chat (purged when room closes)'
            ],
            recentEvents: auth ? db.getRecentUserSecurityEvents(auth.user.id) : []
          });
        }

        // All room routes require an authenticated session
        const auth = authenticateRequest(req);
        if (!auth) {
          return sendJson(res, 401, { error: 'Please log in first' });
        }

        if (method === 'POST' && pathname === '/api/rooms/create') {
          const body = await readJsonBody(req);
          const result = rooms.createRoom({
            hostUser: auth.user,
            gameType: body.gameType,
            passcode: body.passcode
          });
          if (!result.ok) {
            return sendJson(res, result.status, { error: result.error });
          }
          return sendJson(res, 201, { room: result.room });
        }

        if (method === 'POST' && pathname === '/api/rooms/join') {
          const rate = roomJoinLimiter.check(`join:${ip}:${auth.user.id}`);
          if (!rate.allowed) {
            res.setHeader('Retry-After', String(rate.retryAfterSec));
            return sendJson(res, 429, { error: 'Too many room join attempts. Wait a minute.' });
          }
          const body = await readJsonBody(req);
          const hostId = validateHostId(body.hostId);
          if (!hostId) {
            return sendJson(res, 400, { error: 'Invalid Host ID format (expected DUO-XXXX-XXXX)' });
          }
          const result = rooms.joinRoom({
            partnerUser: auth.user,
            hostId,
            passcode: body.passcode
          });
          if (!result.ok) {
            return sendJson(res, result.status, { error: result.error });
          }
          return sendJson(res, 200, { room: result.room });
        }

        if (method === 'POST' && pathname === '/api/rooms/leave') {
          rooms.leaveRoom(auth.user.id);
          return sendJson(res, 200, { ok: true });
        }

        if (method === 'GET' && pathname === '/api/rooms/current') {
          const room = rooms.getRoomForUser(auth.user.id);
          return sendJson(res, 200, {
            room: room ? rooms.serializeRoomSummary(room, auth.user.id) : null
          });
        }

        return sendJson(res, 404, { error: 'API endpoint not found' });
      } catch (err) {
        const status = err.statusCode || 500;
        const message = status >= 500 ? 'Internal server error' : err.message;
        return sendJson(res, status, { error: message });
      }
    }

    // Serve static files from PUBLIC_DIR with strict path-traversal protection
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405);
      return res.end('Method Not Allowed');
    }

    const reqPath = pathname === '/' ? '/index.html' : pathname;
    const resolvedPath = path.resolve(PUBLIC_DIR, '.' + reqPath);
    if (!resolvedPath.startsWith(PUBLIC_DIR + path.sep) && resolvedPath !== path.join(PUBLIC_DIR, 'index.html')) {
      res.writeHead(403);
      return res.end('Forbidden');
    }

    fs.readFile(resolvedPath, (err, content) => {
      if (err) {
        if (err.code === 'ENOENT') {
          // SPA fallback to index.html for clean client routes
          fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (idxErr, idxContent) => {
            if (idxErr) {
              res.writeHead(404);
              return res.end('Not Found');
            }
            res.writeHead(200, { 'Content-Type': MIME_TYPES['.html'] });
            res.end(method === 'HEAD' ? undefined : idxContent);
          });
          return;
        }
        res.writeHead(500);
        return res.end('Server Error');
      }
      const ext = path.extname(resolvedPath);
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      res.end(method === 'HEAD' ? undefined : content);
    });
  });

  // WebSocket Upgrade Handler with Origin + Session Cookie Authentication
  server.on('upgrade', (req, socket, head) => {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (urlObj.pathname !== '/ws') {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }

    const origin = req.headers.origin;
    if (origin) {
      try {
        if (new URL(origin).host !== req.headers.host) {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }
      } catch {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
    }

    const auth = authenticateRequest(req);
    if (!auth) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    const ws = upgradeToWebSocket(req, socket, head, { userId: auth.user.id });
    if (ws) {
      rooms.attachSocket(auth.user.id, ws);
    }
  });

  const pruneTimer = setInterval(() => db.pruneExpiredSessions(), 30 * 60 * 1000);
  pruneTimer.unref();

  const wsHeartbeatTimer = setInterval(() => {
    for (const sockets of rooms.socketsByUser.values()) {
      for (const ws of sockets) {
        if (!ws.isAlive) {
          ws.close(1001, 'Connection timed out');
          continue;
        }
        ws.isAlive = false;
        ws.ping();
      }
    }
  }, 30_000);
  wsHeartbeatTimer.unref();

  const shutdown = () => {
    clearInterval(pruneTimer);
    clearInterval(wsHeartbeatTimer);
    clearInterval(rooms.cleanupTimer);
    for (const sockets of rooms.socketsByUser.values()) {
      for (const ws of sockets) {
        ws.socket.destroy();
      }
    }
    server.closeAllConnections();
    server.close();
    db.close();
  };

  return { server, db, rooms, shutdown };
}

// Start server directly when run as entry point
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const PORT = Number(process.env.PORT) || 3000;
  const HOST = process.env.HOST || '0.0.0.0';
  const { server } = createAppServer();
  server.listen(PORT, HOST, () => {
    console.log(`Couple Goal Arcade running on http://localhost:${PORT}`);
  });
}
