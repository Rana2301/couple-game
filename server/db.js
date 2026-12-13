import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function createDatabase(dbPath = process.env.DB_PATH || path.resolve(process.cwd(), 'data', 'couplegoal.sqlite')) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true, mode: 0o700 });
  }

  const db = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      last_login_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      revoked INTEGER NOT NULL DEFAULT 0,
      user_agent TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

    CREATE TABLE IF NOT EXISTS security_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL,
      user_id TEXT,
      ip_address TEXT,
      detail TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS couple_stats (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_a TEXT NOT NULL,
      user_b TEXT NOT NULL,
      game_type TEXT NOT NULL,
      winner_id TEXT,
      summary TEXT,
      played_at INTEGER NOT NULL
    );
  `);

  const stmts = {
    createUser: db.prepare(
      'INSERT INTO users (id, username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)'
    ),
    findUserByUsername: db.prepare(
      'SELECT id, username, display_name, password_hash, created_at, last_login_at FROM users WHERE username = ?'
    ),
    findUserPublicById: db.prepare(
      'SELECT id, username, display_name, created_at, last_login_at FROM users WHERE id = ?'
    ),
    updateLastLogin: db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?'),
    createSession: db.prepare(
      'INSERT INTO sessions (id, user_id, created_at, expires_at, revoked, user_agent) VALUES (?, ?, ?, ?, 0, ?)'
    ),
    findActiveSession: db.prepare(
      'SELECT s.id, s.user_id, s.expires_at, u.username, u.display_name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.revoked = 0 AND s.expires_at > ?'
    ),
    revokeSession: db.prepare('UPDATE sessions SET revoked = 1 WHERE id = ?'),
    revokeAllUserSessions: db.prepare('UPDATE sessions SET revoked = 1 WHERE user_id = ?'),
    pruneExpiredSessions: db.prepare('DELETE FROM sessions WHERE expires_at <= ? OR revoked = 1'),
    logSecurityEvent: db.prepare(
      'INSERT INTO security_events (event_type, user_id, ip_address, detail, created_at) VALUES (?, ?, ?, ?, ?)'
    ),
    recentUserSecurityEvents: db.prepare(
      'SELECT event_type, detail, created_at FROM security_events WHERE user_id = ? ORDER BY created_at DESC LIMIT 12'
    ),
    recordMatch: db.prepare(
      'INSERT INTO couple_stats (user_a, user_b, game_type, winner_id, summary, played_at) VALUES (?, ?, ?, ?, ?, ?)'
    ),
    getUserMatches: db.prepare(
      'SELECT game_type, winner_id, summary, played_at FROM couple_stats WHERE user_a = ? OR user_b = ? ORDER BY played_at DESC LIMIT 15'
    )
  };

  return {
    db,
    createUser({ id, username, displayName, passwordHash }) {
      stmts.createUser.run(id, username, displayName, passwordHash, Date.now());
    },
    findUserByUsername(username) {
      return stmts.findUserByUsername.get(username) || null;
    },
    findUserPublicById(id) {
      return stmts.findUserPublicById.get(id) || null;
    },
    updateLastLogin(userId) {
      stmts.updateLastLogin.run(Date.now(), userId);
    },
    createSession({ id, userId, expiresAt, userAgent }) {
      stmts.createSession.run(id, userId, Date.now(), expiresAt, (userAgent || '').slice(0, 200));
    },
    findActiveSession(sessionId) {
      return stmts.findActiveSession.get(sessionId, Date.now()) || null;
    },
    revokeSession(sessionId) {
      stmts.revokeSession.run(sessionId);
    },
    revokeAllUserSessions(userId) {
      stmts.revokeAllUserSessions.run(userId);
    },
    pruneExpiredSessions() {
      stmts.pruneExpiredSessions.run(Date.now());
    },
    logSecurityEvent(eventType, userId, ipAddress, detail = '') {
      stmts.logSecurityEvent.run(eventType, userId || null, ipAddress || null, String(detail).slice(0, 250), Date.now());
    },
    getRecentUserSecurityEvents(userId) {
      return stmts.recentUserSecurityEvents.all(userId);
    },
    recordMatch({ userA, userB, gameType, winnerId, summary }) {
      stmts.recordMatch.run(userA, userB, gameType, winnerId || null, String(summary || '').slice(0, 200), Date.now());
    },
    getUserMatches(userId) {
      return stmts.getUserMatches.all(userId, userId);
    },
    close() {
      db.close();
    }
  };
}
