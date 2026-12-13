import crypto from 'node:crypto';

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function generateHostId() {
  const bytes = crypto.randomBytes(8);
  let chars = '';
  for (let i = 0; i < 8; i++) {
    chars += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `DUO-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

export function hashSecret(secret) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

export function verifySecret(secret, storedHash) {
  if (typeof secret !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  const expected = Buffer.from(hexHash, 'hex');
  if (expected.length !== 64) return false;
  const actual = crypto.scryptSync(secret, salt, 64, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(actual, expected);
}

export function hashIp(ip) {
  if (!ip || typeof ip !== 'string') return 'unknown';
  return crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16);
}

export function validateUsername(username) {
  if (typeof username !== 'string') return null;
  const trimmed = username.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,24}$/.test(trimmed)) return null;
  return trimmed;
}

export function validateDisplayName(name) {
  if (typeof name !== 'string') return null;
  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (trimmed.length < 2 || trimmed.length > 32) return null;
  if (/[\x00-\x1f\x7f<>]/.test(trimmed)) return null;
  return trimmed;
}

export function validateHostId(hostId) {
  if (typeof hostId !== 'string') return null;
  const normalized = hostId.trim().toUpperCase();
  if (!/^DUO-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/.test(normalized)) {
    return null;
  }
  return normalized;
}
