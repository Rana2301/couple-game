const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function randomInt(maxExclusive) {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return arr[0] % maxExclusive;
}

export function generateHostId() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let chars = '';
  for (let i = 0; i < 8; i++) {
    chars += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `DUO-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

function bytesToHex(buf) {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex) {
  if (typeof hex !== 'string' || hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    return new Uint8Array(0);
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function derivePbkdf2Bits(secretText, saltText, iterations = 100000, bitLength = 256) {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(secretText),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  return crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: enc.encode(saltText),
      iterations,
      hash: 'SHA-256'
    },
    keyMaterial,
    bitLength
  );
}

export async function computePinVerifier(hostId, passcode) {
  const bits = await derivePbkdf2Bits(String(passcode || ''), `couplegoal-pin-v2:${hostId}`, 100000, 256);
  return bytesToHex(bits);
}

export async function deriveLoginLookupId(username, password) {
  const cleanUser = validateUsername(username);
  if (!cleanUser || typeof password !== 'string' || !password) return null;
  const bits = await derivePbkdf2Bits(password, `couplegoal-lookup-id-v2:${cleanUser}`, 100000, 256);
  return bytesToHex(bits);
}

async function deriveLoginLookupAesKey(username, password, usage) {
  const cleanUser = validateUsername(username);
  if (!cleanUser || typeof password !== 'string' || !password) return null;
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: enc.encode(`couplegoal-lookup-enc-v2:${cleanUser}`),
      iterations: 100000,
      hash: 'SHA-256'
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage]
  );
}

export async function encryptLookupEmail(username, password, email) {
  const key = await deriveLoginLookupAesKey(username, password, 'encrypt');
  if (!key || typeof email !== 'string' || !email.trim()) return null;
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(email.trim().toLowerCase())
  );
  return {
    v: 2,
    iv: bytesToHex(iv),
    ct: bytesToHex(ct)
  };
}

export async function decryptLookupEmail(username, password, record) {
  if (!record || record.v !== 2 || typeof record.iv !== 'string' || typeof record.ct !== 'string') {
    return null;
  }
  const key = await deriveLoginLookupAesKey(username, password, 'decrypt');
  if (!key) return null;
  try {
    const pt = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: hexToBytes(record.iv) },
      key,
      hexToBytes(record.ct)
    );
    return new TextDecoder().decode(pt);
  } catch {
    return null;
  }
}

export function validateUsername(username) {
  if (typeof username !== 'string') return null;
  const trimmed = username.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,24}$/.test(trimmed)) return null;
  return trimmed;
}

export function generateUniqueNumberTag() {
  return String(1000 + randomInt(9000));
}

export function attachNumberToDisplayName(nameRaw, tag) {
  const cleanTag = /^\d{4}$/.test(String(tag || '')) ? String(tag) : generateUniqueNumberTag();
  const base = typeof nameRaw === 'string'
    ? nameRaw.trim().replace(/\s*#\d{4}$/, '').replace(/\s+/g, ' ')
    : '';
  const validBase = validateDisplayName(base);
  if (!validBase) return null;
  const maxBaseLen = 32 - 6; // reserve space for " #XXXX"
  const clipped = validBase.slice(0, maxBaseLen).trim();
  return `${clipped} #${cleanTag}`;
}

export function buildUniqueUsername(nameOrHandle, tag) {
  const cleanTag = /^\d{4}$/.test(String(tag || '')) ? String(tag) : generateUniqueNumberTag();
  const cleaned = String(nameOrHandle || '')
    .toLowerCase()
    .replace(/#\d{4}$/, '')
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const base = cleaned.length >= 2 ? cleaned.slice(0, 19) : 'player';
  return validateUsername(`${base}_${cleanTag}`);
}

export function classifyLoginInput(identifierRaw, passwordRaw) {
  const identifier = typeof identifierRaw === 'string' ? identifierRaw.trim() : '';
  const password = typeof passwordRaw === 'string' ? passwordRaw : '';
  if (!identifier || !password) {
    return {
      ok: false,
      error: 'Email/Username and password are required. Please enter both.'
    };
  }
  if (identifier.includes('@') && !identifier.startsWith('@')) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier)) {
      return {
        ok: false,
        error: 'Email ID / Username or password is wrong. Enter the correct username or password.'
      };
    }
    return { ok: true, mode: 'email', email: identifier.toLowerCase() };
  }
  const cleanHandle = identifier.startsWith('@') ? identifier.slice(1) : identifier;
  const username = validateUsername(cleanHandle);
  if (!username) {
    return {
      ok: false,
      error: 'Email ID / Username or password is wrong. Enter the correct username or password.'
    };
  }
  return { ok: true, mode: 'username', username };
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
  let normalized = hostId.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (normalized.startsWith('DUO') && normalized.length === 11) {
    normalized = `DUO-${normalized.slice(3, 7)}-${normalized.slice(7, 11)}`;
  } else {
    normalized = hostId.trim().toUpperCase();
  }
  if (!/^DUO-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/.test(normalized)) {
    return null;
  }
  return normalized;
}

// ==================== SHARED SCORING HELPERS ====================
export const PARTNER_RATED_GAMES = new Set(['quiz', 'truth_dare']);

export function buildWinLossMatchResult(players, winnerId, isDraw = false) {
  const scores = {};
  for (const p of players) {
    if (isDraw) {
      p.score = 50;
      scores[p.userId] = { userId: p.userId, displayName: p.displayName, points: 50, outcome: 'draw' };
    } else if (p.userId === winnerId) {
      p.score = 100;
      scores[p.userId] = { userId: p.userId, displayName: p.displayName, points: 100, outcome: 'win' };
    } else {
      p.score = 0;
      scores[p.userId] = { userId: p.userId, displayName: p.displayName, points: 0, outcome: 'loss' };
    }
  }
  return {
    scoringMode: 'win_loss',
    winnerId: isDraw ? null : winnerId || null,
    isDraw: Boolean(isDraw),
    scores
  };
}

export function buildPartnerRatedMatchResult(players, extra = {}) {
  const scores = {};
  let topScore = -1;
  let winnerId = null;
  let tied = false;

  for (const p of players) {
    const pts = Number(p.score || 0);
    if (pts > topScore) {
      topScore = pts;
      winnerId = p.userId;
      tied = false;
    } else if (pts === topScore) {
      tied = true;
    }
  }

  for (const p of players) {
    const pts = Number(p.score || 0);
    const avgRating = p.ratingCount > 0 ? Number((p.ratingSum / p.ratingCount).toFixed(1)) : 0;
    const outcome = tied ? 'draw' : p.userId === winnerId ? 'win' : 'loss';
    scores[p.userId] = {
      userId: p.userId,
      displayName: p.displayName,
      points: pts,
      avgRating,
      ratingsCount: p.ratingCount || 0,
      outcome
    };
  }

  return {
    scoringMode: 'partner_rating',
    winnerId: tied ? null : winnerId,
    isDraw: tied,
    scores,
    ...extra
  };
}

export function formatMatchSummaryForUser(gameType, gameState, uid) {
  const LABELS = {
    ludo: 'Couple Ludo',
    quiz: 'Partner Quiz',
    uno: 'Couple UNO',
    connect4: 'Connect Four',
    truth_dare: 'Truth or Dare',
    snakes_ladders: 'Snakes & Ladders',
    tic_tac_toe: 'Hearts & Stars (Tic-Tac-Toe)',
    memory_match: 'Memory Match Duo',
    would_you_rather: 'Would You Rather'
  };
  const label = LABELS[gameType] || gameType;
  const mr = gameState && gameState.matchResult ? gameState.matchResult : null;
  const myEntry = mr && mr.scores ? mr.scores[uid] : null;
  const oppEntry = Object.values((mr && mr.scores) || {}).find((s) => s.userId !== uid);

  if (!mr || !myEntry) {
    return `${label} completed`;
  }

  if (mr.scoringMode === 'partner_rating') {
    const ratingStr = myEntry.ratingsCount > 0 ? `${myEntry.avgRating}★ partner rating` : 'no rating';
    const syncStr = gameType === 'quiz' ? `, ${gameState.syncPercent || 0}% sync` : '';
    const outcomeStr = myEntry.outcome === 'win' ? 'WON' : myEntry.outcome === 'loss' ? 'LOST' : 'TIE';
    return `${label} • ${outcomeStr} (${myEntry.points} pts, ${ratingStr}${syncStr})`;
  }

  if (myEntry.outcome === 'draw') {
    return `${label} • DRAW (+${myEntry.points} pts)`;
  }
  if (myEntry.outcome === 'win') {
    return `${label} • WON (+${myEntry.points} pts${oppEntry ? ` vs ${oppEntry.displayName}` : ''})`;
  }
  return `${label} • LOST (0 pts${oppEntry ? ` — ${oppEntry.displayName} won` : ''})`;
}

// ==================== 1. COUPLE LUDO ====================
const LUDO_SAFE_TILES = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
const LUDO_START_TILES = [0, 26];
const LUDO_HOME = 56;

function getLudoGlobalTile(playerIndex, progress) {
  if (progress < 0 || progress > 50) return null;
  return (LUDO_START_TILES[playerIndex] + progress) % 52;
}

function getLudoValidMoves(tokens, dice) {
  const valid = [];
  for (let i = 0; i < tokens.length; i++) {
    const p = tokens[i];
    if (p === -1) {
      if (dice === 6) valid.push(i);
    } else if (p < LUDO_HOME && p + dice <= LUDO_HOME) {
      valid.push(i);
    }
  }
  return valid;
}

function createLudoState(players) {
  return {
    gameType: 'ludo',
    scoringMode: 'win_loss',
    status: players.length === 2 ? 'playing' : 'waiting',
    players: players.map((p, idx) => ({
      userId: p.userId,
      displayName: p.displayName,
      color: idx === 0 ? 'rose' : 'indigo',
      tokens: [-1, -1, -1, -1],
      score: 0
    })),
    turnIndex: 0,
    phase: 'roll',
    dice: null,
    consecutiveSixes: 0,
    validTokenIndices: [],
    winnerId: null,
    matchResult: null,
    lastEvent: players.length === 2 ? `${players[0].displayName} rolls first!` : 'Waiting for partner to join...'
  };
}

function handleLudoAction(state, userId, action) {
  if (state.status !== 'playing') throw new Error('Game is not active yet');
  const currentPlayer = state.players[state.turnIndex];
  if (!currentPlayer || currentPlayer.userId !== userId) throw new Error('Not your turn');

  if (action.type === 'roll') {
    if (state.phase !== 'roll') throw new Error('Choose a token to move first');
    const dice = randomInt(6) + 1;
    state.dice = dice;

    if (dice === 6) {
      state.consecutiveSixes += 1;
      if (state.consecutiveSixes >= 3) {
        state.consecutiveSixes = 0;
        state.validTokenIndices = [];
        state.turnIndex = 1 - state.turnIndex;
        state.phase = 'roll';
        state.lastEvent = `${currentPlayer.displayName} rolled three 6s! Turn passes to ${state.players[state.turnIndex].displayName}.`;
        return { state };
      }
    } else {
      state.consecutiveSixes = 0;
    }

    const valid = getLudoValidMoves(currentPlayer.tokens, dice);
    if (valid.length === 0) {
      state.validTokenIndices = [];
      state.turnIndex = 1 - state.turnIndex;
      state.phase = 'roll';
      state.lastEvent = `${currentPlayer.displayName} rolled ${dice} (no moves). ${state.players[state.turnIndex].displayName}'s turn!`;
      return { state };
    }

    state.validTokenIndices = valid;
    state.phase = 'move';
    state.lastEvent = `${currentPlayer.displayName} rolled a ${dice}! Pick a highlighted token.`;
    return { state };
  }

  if (action.type === 'move') {
    if (state.phase !== 'move') throw new Error('Roll the dice first');
    const tokenIdx = Number(action.tokenIndex);
    if (!Number.isInteger(tokenIdx) || !state.validTokenIndices.includes(tokenIdx)) {
      throw new Error('Invalid token move');
    }

    const oldPos = currentPlayer.tokens[tokenIdx];
    const newPos = oldPos === -1 ? 0 : oldPos + state.dice;
    currentPlayer.tokens[tokenIdx] = newPos;

    let captured = false;
    const landedGlobal = getLudoGlobalTile(state.turnIndex, newPos);
    if (landedGlobal !== null && !LUDO_SAFE_TILES.has(landedGlobal)) {
      const oppIdx = 1 - state.turnIndex;
      const opp = state.players[oppIdx];
      for (let j = 0; j < opp.tokens.length; j++) {
        if (getLudoGlobalTile(oppIdx, opp.tokens[j]) === landedGlobal) {
          opp.tokens[j] = -1;
          captured = true;
        }
      }
    }

    const reachedHome = newPos === LUDO_HOME;
    if (currentPlayer.tokens.every((t) => t === LUDO_HOME)) {
      state.status = 'finished';
      state.phase = 'finished';
      state.validTokenIndices = [];
      state.winnerId = currentPlayer.userId;
      state.matchResult = buildWinLossMatchResult(state.players, currentPlayer.userId, false);
      state.lastEvent = `${currentPlayer.displayName} got all 4 tokens home and won Couple Ludo! (+100 pts)`;
      return { state, matchEnded: true, winnerId: currentPlayer.userId, summary: `${currentPlayer.displayName} won Couple Ludo (+100 pts)` };
    }

    const bonus = state.dice === 6 || captured || reachedHome;
    state.validTokenIndices = [];
    state.phase = 'roll';
    if (bonus) {
      const reason = captured ? 'captured partner token' : reachedHome ? 'reached home' : 'rolled a 6';
      state.lastEvent = `${currentPlayer.displayName} ${reason} — bonus roll!`;
    } else {
      state.turnIndex = 1 - state.turnIndex;
      state.lastEvent = `${currentPlayer.displayName} moved. ${state.players[state.turnIndex].displayName}'s turn!`;
    }
    return { state };
  }
  throw new Error('Unknown Ludo action');
}

// ==================== 2. PARTNER QUIZ ====================
const QUIZ_BANK = [
  { id: 'q1', category: 'Romance', prompt: "What would be {SUBJECT}'s dream surprise date night?", options: ['Candlelight dinner & slow music', 'Stargazing road trip', 'Cozy movie marathon & snacks', 'Adventure amusement park'] },
  { id: 'q2', category: 'Daily Habits', prompt: "What is {SUBJECT}'s biggest morning mood booster?", options: ['Fresh coffee or chai', 'Cuddles & slow wake-up', 'Upbeat music playlist', 'A quiet scroll before talking'] },
  { id: 'q3', category: 'Love Language', prompt: 'Which love language makes {SUBJECT} feel most cherished?', options: ['Quality undivided time', 'Sweet words & reassurance', 'Warm hugs & holding hands', 'Thoughtful little surprises'] },
  { id: 'q4', category: 'Travel', prompt: 'Where would {SUBJECT} book a couple getaway tomorrow?', options: ['Tropical beach villa', 'Snowy mountain cabin', 'Historic European city', 'Jungle eco-resort'] },
  { id: 'q5', category: 'Fun', prompt: 'When {SUBJECT} gets mildly annoyed, what melts them fastest?', options: ['A sincere hug right away', 'Bringing their favorite snack', 'Making them laugh', 'Giving 10 minutes of calm space'] },
  { id: 'q6', category: 'Future', prompt: 'What kind of pet would {SUBJECT} secretly want to adopt together?', options: ['Playful golden puppy', 'Cuddly indoor cat', 'Both a dog and a cat', 'No pets, just plants!'] },
  { id: 'q7', category: 'Foodie', prompt: 'At midnight, what craving wins for {SUBJECT}?', options: ['Cheesy pizza or fries', 'Ice cream or chocolate', 'Spicy noodles', 'Nothing — fast asleep'] },
  { id: 'q8', category: 'Deep', prompt: 'What matters most to {SUBJECT} in a lifelong relationship?', options: ['Unbreakable trust & honesty', 'Never losing playful humor', "Supporting each other's dreams", 'Constant affection & closeness'] }
];

function createQuizState(players) {
  const pool = [...QUIZ_BANK];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const questions = pool.slice(0, 6);
  const subject = players[0];
  return {
    gameType: 'quiz',
    scoringMode: 'partner_rating',
    status: players.length === 2 ? 'playing' : 'waiting',
    players: players.map((p) => ({
      userId: p.userId,
      displayName: p.displayName,
      correctGuesses: 0,
      score: 0,
      ratingSum: 0,
      ratingCount: 0,
      avgRating: 0
    })),
    questions,
    roundIndex: 0,
    totalRounds: questions.length,
    subjectIndex: 0,
    subjectUserId: subject ? subject.userId : null,
    phase: 'answering',
    lockedUsers: {},
    roundRatings: {},
    currentQuestion: questions[0]
      ? {
          ...questions[0],
          prompt: subject ? questions[0].prompt.replace('{SUBJECT}', subject.displayName) : questions[0].prompt
        }
      : null,
    history: [],
    matchesCount: 0,
    syncPercent: 0,
    winnerId: null,
    matchResult: null,
    lastEvent:
      players.length === 2
        ? `Round 1: Both pick secretly! ${players[0].displayName} answers truthfully, ${players[1].displayName} guesses.`
        : 'Waiting for partner to join...'
  };
}

export function applyQuizRating(quizState, raterUid, starsRaw) {
  const gs = JSON.parse(JSON.stringify(quizState));
  if (gs.phase !== 'reveal') throw new Error('Ratings are open during answer reveal');
  const stars = Number(starsRaw);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
    throw new Error('Partner rating must be 1 to 5 stars');
  }
  gs.roundRatings = gs.roundRatings || {};
  if (gs.roundRatings[raterUid]) {
    throw new Error('You already rated your partner this round');
  }
  const rater = gs.players.find((p) => p.userId === raterUid);
  const target = gs.players.find((p) => p.userId !== raterUid);
  if (!rater || !target) throw new Error('Player not found');

  const bonusPts = stars * 10;
  target.score = (target.score || 0) + bonusPts;
  target.ratingSum = (target.ratingSum || 0) + stars;
  target.ratingCount = (target.ratingCount || 0) + 1;
  target.avgRating = Number((target.ratingSum / target.ratingCount).toFixed(1));
  gs.roundRatings[raterUid] = stars;
  gs.lastEvent = `${rater.displayName} rated ${target.displayName}'s answer ${stars}★ (+${bonusPts} pts)!`;
  return gs;
}

export function finalizeQuizMatch(quizState) {
  const gs = JSON.parse(JSON.stringify(quizState));
  gs.status = 'finished';
  gs.phase = 'finished';
  gs.syncPercent = Math.round((gs.matchesCount / gs.totalRounds) * 100);
  gs.matchResult = buildPartnerRatedMatchResult(gs.players, { syncPercent: gs.syncPercent });
  gs.winnerId = gs.matchResult.winnerId;
  const winner = gs.players.find((p) => p.userId === gs.winnerId);
  gs.lastEvent = winner
    ? `Quiz complete! ${winner.displayName} leads with ${winner.score} pts • Couple Sync: ${gs.syncPercent}%`
    : `Quiz complete! Tied score • Couple Sync: ${gs.syncPercent}%`;
  return gs;
}

// ==================== 3. COUPLE UNO (+ VARIANTS) ====================
const UNO_COLORS = ['red', 'yellow', 'green', 'blue'];

export const UNO_VARIANTS = {
  classic: {
    id: 'classic',
    name: 'Classic UNO',
    badge: 'Classic',
    summary: 'Standard 108-card deck • +2, Skip, Reverse & Wild +4'
  },
  no_mercy: {
    id: 'no_mercy',
    name: 'UNO No Mercy (+10)',
    badge: '+6 / +10 • KO',
    summary: 'Wild +6 & Wild +10 cards, Discard All & 25-Card Mercy Knockout!'
  },
  uno_reverse: {
    id: 'uno_reverse',
    name: 'UNO Reverse Rush',
    badge: '⇄ Reverse Rush',
    summary: 'Packed with Reverse & Wild Reverse cards for fast back-to-back chains'
  },
  uno_flip: {
    id: 'uno_flip',
    name: 'UNO Flip! (Light/Dark)',
    badge: 'Light / Dark +5',
    summary: 'FLIP cards switch Light Side (+1) ↔ Dark Side (+5 brutal draws)!'
  },
  uno_all_wild: {
    id: 'uno_all_wild',
    name: 'UNO All Wild',
    badge: 'All Wild • 1-Tap',
    summary: 'Every card is Wild! Play any card anytime: Skip, Reverse, +2, +4 & +6'
  },
  uno_70: {
    id: 'uno_70',
    name: 'UNO 7-0 Chaos',
    badge: '7-0 Chain',
    summary: 'Lucky 7 steals an extra turn • Play 0 to chain-drop an extra matching card!'
  }
};

function normalizeUnoVariant(variant) {
  return UNO_VARIANTS[variant] ? variant : 'classic';
}

function buildUnoDeck(variant = 'classic') {
  const mode = normalizeUnoVariant(variant);
  const deck = [];
  let seq = 1;
  const push = (color, value) => deck.push({ id: `c${seq++}`, color, value });

  if (mode === 'uno_all_wild') {
    for (let i = 0; i < 20; i++) push('wild', 'wild');
    for (let i = 0; i < 10; i++) {
      push('wild', 'wild_skip');
      push('wild', 'wild_reverse');
      push('wild', 'wild2');
    }
    for (let i = 0; i < 6; i++) push('wild', 'wild4');
    for (let i = 0; i < 4; i++) push('wild', 'wild6');
  } else {
    for (const color of UNO_COLORS) {
      push(color, '0');
      for (let n = 1; n <= 9; n++) {
        push(color, String(n));
        if (mode !== 'uno_reverse') push(color, String(n));
      }
      if (mode === 'uno_70') {
        push(color, '7');
        push(color, '0');
      }
      if (mode === 'no_mercy') {
        for (const act of ['skip', 'reverse', 'draw2', 'discard_all']) {
          push(color, act);
          push(color, act);
        }
      } else if (mode === 'uno_reverse') {
        for (let i = 0; i < 4; i++) push(color, 'reverse');
        for (const act of ['skip', 'draw2']) {
          push(color, act);
          push(color, act);
        }
      } else if (mode === 'uno_flip') {
        for (const act of ['skip', 'reverse', 'draw1', 'draw5', 'flip']) {
          push(color, act);
          push(color, act);
        }
      } else {
        for (const act of ['skip', 'reverse', 'draw2']) {
          push(color, act);
          push(color, act);
        }
      }
    }

    if (mode === 'no_mercy') {
      for (let i = 0; i < 2; i++) push('wild', 'wild');
      for (let i = 0; i < 4; i++) {
        push('wild', 'wild4');
        push('wild', 'wild6');
      }
      for (let i = 0; i < 2; i++) push('wild', 'wild10');
    } else if (mode === 'uno_reverse') {
      for (let i = 0; i < 4; i++) {
        push('wild', 'wild_reverse');
        push('wild', 'wild');
        push('wild', 'wild4');
      }
    } else {
      for (let i = 0; i < 4; i++) {
        push('wild', 'wild');
        push('wild', 'wild4');
      }
    }
  }

  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function createUnoInitialBundle(players, unoVariant = 'classic') {
  const mode = normalizeUnoVariant(unoVariant);
  const meta = UNO_VARIANTS[mode];
  const deck = buildUnoDeck(mode);
  const hands = {};
  for (const p of players) hands[p.userId] = [];
  if (players.length === 2) {
    for (let i = 0; i < 7; i++) {
      hands[players[0].userId].push(deck.pop());
      hands[players[1].userId].push(deck.pop());
    }
  }
  let firstIdx = deck.findIndex((c) => c.color !== 'wild' && !['skip', 'reverse', 'draw1', 'draw2', 'draw5', 'flip', 'discard_all'].includes(c.value));
  if (firstIdx === -1) firstIdx = deck.length - 1;
  const [firstCard] = deck.splice(firstIdx, 1);

  const publicState = {
    gameType: 'uno',
    unoVariant: mode,
    unoVariantName: meta.name,
    flipSide: 'light',
    scoringMode: 'win_loss',
    status: players.length === 2 ? 'playing' : 'waiting',
    players: players.map((p) => ({
      userId: p.userId,
      displayName: p.displayName,
      cardCount: hands[p.userId].length,
      unoDeclared: false,
      score: 0
    })),
    deck,
    discardPile: [firstCard],
    topCard: firstCard,
    activeColor: firstCard.color === 'wild' ? UNO_COLORS[0] : firstCard.color,
    deckCount: deck.length,
    turnIndex: 0,
    hasDrawnThisTurn: false,
    pendingDraws: {},
    winnerId: null,
    matchResult: null,
    lastEvent:
      players.length === 2
        ? `${meta.name} started! ${players[0].displayName} plays first.`
        : 'Waiting for partner to join...'
  };

  return { publicState, hands };
}

function isUnoCardPlayable(card, topCard, activeColor, unoVariant = 'classic') {
  if (unoVariant === 'uno_all_wild') return true;
  if (card.color === 'wild') return true;
  return card.color === activeColor || card.value === topCard.value;
}

// ==================== 4. CONNECT FOUR ====================
function createConnect4State(players) {
  return {
    gameType: 'connect4',
    scoringMode: 'win_loss',
    status: players.length === 2 ? 'playing' : 'waiting',
    players: players.map((p, idx) => ({
      userId: p.userId,
      displayName: p.displayName,
      color: idx === 0 ? 'rose' : 'amber',
      score: 0
    })),
    // Store flattened 42 cells (6x7) for clean Firestore serialization (Firestore forbids nested arrays)
    flatBoard: Array(42).fill(null),
    rows: 6,
    cols: 7,
    turnIndex: 0,
    winningFlatCells: [],
    winnerId: null,
    isDraw: false,
    matchResult: null,
    lastEvent: players.length === 2 ? `${players[0].displayName} drops the first disc!` : 'Waiting for partner to join...'
  };
}

export function unflattenConnect4(state) {
  const rows = state.rows || 6;
  const cols = state.cols || 7;
  const board = [];
  for (let r = 0; r < rows; r++) {
    board.push(state.flatBoard.slice(r * cols, (r + 1) * cols));
  }
  const winningCells = (state.winningFlatCells || []).map((idx) => [Math.floor(idx / cols), idx % cols]);
  return { ...state, board, winningCells };
}

function handleConnect4Action(state, userId, action) {
  if (state.status !== 'playing') throw new Error('Game is not active');
  const actorIdx = state.players.findIndex((p) => p.userId === userId);
  if (actorIdx !== state.turnIndex) throw new Error('Not your turn');
  if (action.type !== 'drop') throw new Error('Invalid Connect4 action');
  const col = Number(action.col);
  const ROWS = 6;
  const COLS = 7;
  if (!Number.isInteger(col) || col < 0 || col >= COLS) throw new Error('Invalid column');

  let targetRow = -1;
  for (let r = ROWS - 1; r >= 0; r--) {
    if (state.flatBoard[r * COLS + col] === null) {
      targetRow = r;
      break;
    }
  }
  if (targetRow === -1) throw new Error('Column is full');

  state.flatBoard[targetRow * COLS + col] = actorIdx;

  // Check 4-in-a-row
  const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
  let winLine = null;
  for (let r = 0; r < ROWS && !winLine; r++) {
    for (let c = 0; c < COLS && !winLine; c++) {
      if (state.flatBoard[r * COLS + c] !== actorIdx) continue;
      for (const [dr, dc] of dirs) {
        const line = [r * COLS + c];
        for (let s = 1; s < 4; s++) {
          const nr = r + dr * s;
          const nc = c + dc * s;
          if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS || state.flatBoard[nr * COLS + nc] !== actorIdx) break;
          line.push(nr * COLS + nc);
        }
        if (line.length === 4) { winLine = line; break; }
      }
    }
  }

  if (winLine) {
    state.status = 'finished';
    state.winningFlatCells = winLine;
    state.winnerId = state.players[actorIdx].userId;
    state.matchResult = buildWinLossMatchResult(state.players, state.winnerId, false);
    state.lastEvent = `${state.players[actorIdx].displayName} connected 4 and won! (+100 pts)`;
    return { state, matchEnded: true, winnerId: state.winnerId, summary: `${state.players[actorIdx].displayName} won Connect Four (+100 pts)` };
  }

  if (state.flatBoard.slice(0, COLS).every((c) => c !== null)) {
    state.status = 'finished';
    state.isDraw = true;
    state.matchResult = buildWinLossMatchResult(state.players, null, true);
    state.lastEvent = "Board full — it's a draw! (+50 pts each)";
    return { state, matchEnded: true, winnerId: null, summary: 'Connect Four ended in a draw (+50 pts each)' };
  }

  state.turnIndex = 1 - state.turnIndex;
  state.lastEvent = `${state.players[state.turnIndex].displayName}'s turn to drop!`;
  return { state };
}

// ==================== 5. TRUTH OR DARE ====================
const TRUTHS = [
  'What was the exact moment you realized you had feelings for me?',
  'What is one cute habit of mine that you secretly adore?',
  'What is your favorite memory of just the two of us?',
  'What is something you have always wanted to try together on a date?',
  'If we had a whole weekend with zero phones, what would we do?',
  'What song instantly reminds you of me?',
  'What is one thing I do that makes you smile even on a tough day?',
  'Where do you picture us living or traveling 5 years from now?'
];

const DARES = [
  'Look into the camera and give your partner a 15-second heartfelt compliment without breaking eye contact!',
  'Sing the chorus of a romantic song to your partner right now on voice/video!',
  "Do your funniest impression of your partner's morning face or catchphrase!",
  'Blow three dramatic movie-style kisses into the camera!',
  'Send a sweet 2-sentence love note in the private room chat right now!',
  'Show your partner the last wholesome photo in your camera roll (or describe it)!',
  'Hold a heart sign with your hands for 10 seconds while smiling!',
  'Plan our next real-life date in 20 seconds out loud right now!'
];

function createTruthOrDareState(players) {
  return {
    gameType: 'truth_dare',
    scoringMode: 'partner_rating',
    status: players.length === 2 ? 'playing' : 'waiting',
    players: players.map((p) => ({
      userId: p.userId,
      displayName: p.displayName,
      completed: 0,
      score: 0,
      ratingSum: 0,
      ratingCount: 0,
      avgRating: 0
    })),
    turnIndex: 0,
    round: 1,
    maxRounds: 8,
    phase: 'choose',
    activeChoice: null,
    activePrompt: null,
    usedTruths: [],
    usedDares: [],
    history: [],
    winnerId: null,
    matchResult: null,
    lastEvent: players.length === 2 ? `${players[0].displayName}, choose Truth or Dare!` : 'Waiting for partner to join...'
  };
}

function handleTruthOrDareAction(state, userId, action) {
  if (state.status !== 'playing') throw new Error('Game is not active');
  const actorIdx = state.players.findIndex((p) => p.userId === userId);
  if (actorIdx === -1) throw new Error('Not a player');

  if (action.type === 'choose') {
    if (actorIdx !== state.turnIndex) throw new Error("Wait for your partner's turn");
    if (state.phase !== 'choose') throw new Error('Complete current prompt first');
    const choice = action.choice === 'truth' ? 'truth' : action.choice === 'dare' ? 'dare' : null;
    if (!choice) throw new Error('Pick truth or dare');
    const pool = choice === 'truth' ? TRUTHS : DARES;
    const used = choice === 'truth' ? state.usedTruths : state.usedDares;
    const avail = pool.filter((_, idx) => !used.includes(idx));
    const pick = avail.length > 0 ? avail[randomInt(avail.length)] : pool[randomInt(pool.length)];
    used.push(pool.indexOf(pick));

    state.activeChoice = choice;
    state.activePrompt = pick;
    state.phase = 'perform';
    state.lastEvent = `${state.players[actorIdx].displayName} picked ${choice.toUpperCase()}! Partner rates the answer (1–5★).`;
    return { state };
  }

  if (action.type === 'rate' || action.type === 'complete') {
    if (state.phase !== 'perform') throw new Error('No active prompt');
    if (action.type === 'rate' && actorIdx === state.turnIndex) {
      throw new Error('Wait for your partner to rate your answer!');
    }
    const stars = action.type === 'rate' ? Number(action.stars) : Number(action.stars || 5);
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
      throw new Error('Partner rating must be 1 to 5 stars');
    }

    const performer = state.players[state.turnIndex];
    const rater = state.players[1 - state.turnIndex];
    const pts = stars * 20;

    performer.completed = (performer.completed || 0) + 1;
    performer.score = (performer.score || 0) + pts;
    performer.ratingSum = (performer.ratingSum || 0) + stars;
    performer.ratingCount = (performer.ratingCount || 0) + 1;
    performer.avgRating = Number((performer.ratingSum / performer.ratingCount).toFixed(1));

    state.history = state.history || [];
    state.history.push({
      round: state.round,
      playerName: performer.displayName,
      choice: state.activeChoice,
      prompt: state.activePrompt,
      stars,
      points: pts
    });

    if (state.round >= state.maxRounds) {
      state.status = 'finished';
      state.phase = 'finished';
      state.matchResult = buildPartnerRatedMatchResult(state.players);
      state.winnerId = state.matchResult.winnerId;
      const winner = state.players.find((p) => p.userId === state.winnerId);
      state.lastEvent = winner
        ? `Session complete! ${winner.displayName} won with ${winner.score} pts (${winner.avgRating}★ avg)!`
        : 'Session complete! Couple tied on partner ratings!';
      return {
        state,
        matchEnded: true,
        winnerId: state.winnerId,
        summary: `Truth or Dare completed (${state.maxRounds} rounds rated)`
      };
    }

    state.round += 1;
    state.turnIndex = 1 - state.turnIndex;
    state.phase = 'choose';
    state.activeChoice = null;
    state.activePrompt = null;
    state.lastEvent = `${(rater && rater.displayName) || 'Partner'} rated ${performer.displayName} ${stars}★ (+${pts} pts)! Now ${state.players[state.turnIndex].displayName}'s turn!`;
    return { state };
  }
  throw new Error('Unknown action');
}

// ==================== 6. SNAKES & LADDERS ====================
export const SNL_LADDERS = {
  4: 25,
  13: 46,
  33: 49,
  42: 63,
  50: 69,
  62: 81,
  74: 92
};

export const SNL_SNAKES = {
  27: 5,
  40: 3,
  43: 18,
  54: 31,
  66: 45,
  89: 53,
  97: 78
};

function createSnakesLaddersState(players) {
  return {
    gameType: 'snakes_ladders',
    scoringMode: 'win_loss',
    status: players.length === 2 ? 'playing' : 'waiting',
    players: players.map((p, idx) => ({
      userId: p.userId,
      displayName: p.displayName,
      color: idx === 0 ? 'rose' : 'sky',
      position: 0,
      score: 0
    })),
    turnIndex: 0,
    dice: null,
    consecutiveSixes: 0,
    lastMove: null,
    winnerId: null,
    matchResult: null,
    lastEvent:
      players.length === 2
        ? `${players[0].displayName} rolls first! Race to tile 100.`
        : 'Waiting for partner to join...'
  };
}

export function applySnakesLaddersRollValue(state, userId, dice) {
  if (state.status !== 'playing') throw new Error('Game is not active');
  const actorIdx = state.players.findIndex((p) => p.userId === userId);
  if (actorIdx !== state.turnIndex) throw new Error('Not your turn');
  if (!Number.isInteger(dice) || dice < 1 || dice > 6) throw new Error('Invalid dice value');

  const actor = state.players[actorIdx];
  const oppIdx = 1 - actorIdx;
  const opp = state.players[oppIdx];
  const fromPos = Number(actor.position || 0);
  state.dice = dice;

  if (dice === 6) {
    state.consecutiveSixes = (state.consecutiveSixes || 0) + 1;
    if (state.consecutiveSixes >= 3) {
      state.consecutiveSixes = 0;
      state.lastMove = {
        playerIndex: actorIdx,
        dice,
        fromPos,
        stepPos: fromPos,
        toPos: fromPos,
        transitionType: null,
        seq: ((state.lastMove && state.lastMove.seq) || 0) + 1
      };
      state.turnIndex = oppIdx;
      state.lastEvent = `${actor.displayName} rolled three 6s! Turn passes to ${opp.displayName}.`;
      return { state };
    }
  } else {
    state.consecutiveSixes = 0;
  }

  if (fromPos + dice > 100) {
    state.lastMove = {
      playerIndex: actorIdx,
      dice,
      fromPos,
      stepPos: fromPos,
      toPos: fromPos,
      transitionType: 'overshoot',
      seq: ((state.lastMove && state.lastMove.seq) || 0) + 1
    };
    state.turnIndex = oppIdx;
    state.lastEvent = `${actor.displayName} rolled ${dice} (needs exact ${100 - fromPos}). ${opp.displayName}'s turn!`;
    return { state };
  }

  const stepPos = fromPos + dice;
  let toPos = stepPos;
  let transitionType = null;

  if (SNL_LADDERS[stepPos]) {
    toPos = SNL_LADDERS[stepPos];
    transitionType = 'ladder';
  } else if (SNL_SNAKES[stepPos]) {
    toPos = SNL_SNAKES[stepPos];
    transitionType = 'snake';
  }

  actor.position = toPos;
  state.lastMove = {
    playerIndex: actorIdx,
    dice,
    fromPos,
    stepPos,
    toPos,
    transitionType,
    seq: ((state.lastMove && state.lastMove.seq) || 0) + 1
  };

  if (toPos === 100) {
    state.status = 'finished';
    state.winnerId = actor.userId;
    state.matchResult = buildWinLossMatchResult(state.players, actor.userId, false);
    state.lastEvent = `${actor.displayName} reached tile 100 and won Snakes & Ladders! (+100 pts)`;
    return {
      state,
      matchEnded: true,
      winnerId: actor.userId,
      summary: `${actor.displayName} won Snakes & Ladders (+100 pts)`
    };
  }

  const bonus = dice === 6;
  if (!bonus) {
    state.turnIndex = oppIdx;
  }

  if (transitionType === 'ladder') {
    state.lastEvent = bonus
      ? `${actor.displayName} rolled 6, hit a ladder (${stepPos} → ${toPos}) & gets a bonus roll!`
      : `${actor.displayName} rolled ${dice} and climbed a ladder (${stepPos} → ${toPos})!`;
  } else if (transitionType === 'snake') {
    state.lastEvent = bonus
      ? `${actor.displayName} rolled 6, slid down a snake (${stepPos} → ${toPos}), bonus roll!`
      : `${actor.displayName} rolled ${dice} and slid down a snake (${stepPos} → ${toPos})!`;
  } else {
    state.lastEvent = bonus
      ? `${actor.displayName} rolled 6 to tile ${toPos} — bonus roll!`
      : `${actor.displayName} rolled ${dice} to tile ${toPos}. ${opp.displayName}'s turn!`;
  }

  return { state };
}

function handleSnakesLaddersAction(state, userId, action) {
  if (action.type !== 'roll') throw new Error('Unknown Snakes & Ladders action');
  return applySnakesLaddersRollValue(state, userId, randomInt(6) + 1);
}

// ==================== 7. HEARTS & STARS (TIC-TAC-TOE BEST OF 3) ====================
const TTT_WIN_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6]
];

function createTicTacToeState(players) {
  return {
    gameType: 'tic_tac_toe',
    scoringMode: 'win_loss',
    status: players.length === 2 ? 'playing' : 'waiting',
    round: 1,
    maxRounds: 3,
    starterIndex: 0,
    turnIndex: 0,
    phase: 'playing',
    board: Array(9).fill(null),
    winningLine: [],
    roundWinnerIndex: null,
    players: players.map((p, idx) => ({
      userId: p.userId,
      displayName: p.displayName,
      symbol: idx === 0 ? 'heart' : 'star',
      roundWins: 0,
      score: 0
    })),
    winnerId: null,
    isDraw: false,
    matchResult: null,
    lastEvent: players.length === 2 ? `Round 1/3: ${players[0].displayName} (♥) goes first!` : 'Waiting for partner to join...'
  };
}

function handleTicTacToeAction(state, userId, action) {
  if (state.status !== 'playing') throw new Error('Game is not active');
  const actorIdx = state.players.findIndex((p) => p.userId === userId);
  if (actorIdx === -1) throw new Error('Not a player');

  if (action.type === 'nextRound') {
    if (state.phase !== 'round_over') throw new Error('Current round is not finished yet');
    state.round += 1;
    state.starterIndex = 1 - state.starterIndex;
    state.turnIndex = state.starterIndex;
    state.phase = 'playing';
    state.board = Array(9).fill(null);
    state.winningLine = [];
    state.roundWinnerIndex = null;
    state.lastEvent = `Round ${state.round}/${state.maxRounds}: ${state.players[state.turnIndex].displayName}'s turn!`;
    return { state };
  }

  if (action.type !== 'mark') throw new Error('Unknown Tic-Tac-Toe action');
  if (state.phase !== 'playing') throw new Error('Tap Next Round to continue');
  if (state.turnIndex !== actorIdx) throw new Error('Not your turn');

  const index = Number(action.index);
  if (!Number.isInteger(index) || index < 0 || index > 8) throw new Error('Invalid cell');
  if (state.board[index] !== null) throw new Error('Cell already claimed');

  state.board[index] = actorIdx;
  const actor = state.players[actorIdx];

  let wonLine = null;
  for (const line of TTT_WIN_LINES) {
    if (state.board[line[0]] === actorIdx && state.board[line[1]] === actorIdx && state.board[line[2]] === actorIdx) {
      wonLine = line;
      break;
    }
  }

  const boardFull = state.board.every((cell) => cell !== null);
  if (wonLine || boardFull) {
    if (wonLine) {
      actor.roundWins += 1;
      actor.score = actor.roundWins * 30;
      state.winningLine = wonLine;
      state.roundWinnerIndex = actorIdx;
    } else {
      state.roundWinnerIndex = -1;
    }

    const p0Wins = state.players[0].roundWins;
    const p1Wins = state.players[1].roundWins;
    const matchDecided = p0Wins >= 2 || p1Wins >= 2 || state.round >= state.maxRounds;

    if (matchDecided) {
      state.status = 'finished';
      state.phase = 'finished';
      if (p0Wins === p1Wins) {
        state.isDraw = true;
        state.matchResult = buildWinLossMatchResult(state.players, null, true);
        state.lastEvent = `Match tied ${p0Wins}–${p1Wins}! (+50 pts each)`;
        return { state, matchEnded: true, winnerId: null, summary: 'Hearts & Stars ended in a draw (+50 pts each)' };
      }
      const winPlayer = p0Wins > p1Wins ? state.players[0] : state.players[1];
      state.winnerId = winPlayer.userId;
      state.matchResult = buildWinLossMatchResult(state.players, winPlayer.userId, false);
      state.lastEvent = `${winPlayer.displayName} won Hearts & Stars (${Math.max(p0Wins, p1Wins)}–${Math.min(p0Wins, p1Wins)})! (+100 pts)`;
      return { state, matchEnded: true, winnerId: winPlayer.userId, summary: `${winPlayer.displayName} won Hearts & Stars (+100 pts)` };
    }

    state.phase = 'round_over';
    state.lastEvent = wonLine
      ? `${actor.displayName} won Round ${state.round}! Start Round ${state.round + 1}.`
      : `Round ${state.round} tied! Start Round ${state.round + 1}.`;
    return { state };
  }

  state.turnIndex = 1 - actorIdx;
  state.lastEvent = `${state.players[state.turnIndex].displayName}'s turn (${state.turnIndex === 0 ? '♥' : '★'})`;
  return { state };
}

// ==================== 8. MEMORY MATCH DUO ====================
const MEMORY_PAIRS = ['heart', 'crown', 'ring', 'coffee', 'moon', 'rainbow', 'rose', 'sparkle'];

function createMemoryMatchState(players) {
  const deck = [];
  for (const pair of MEMORY_PAIRS) {
    deck.push(pair);
    deck.push(pair);
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return {
    gameType: 'memory_match',
    scoringMode: 'win_loss',
    status: players.length === 2 ? 'playing' : 'waiting',
    players: players.map((p, idx) => ({
      userId: p.userId,
      displayName: p.displayName,
      color: idx === 0 ? 'rose' : 'sky',
      pairs: 0,
      score: 0
    })),
    cards: deck.map((pair, idx) => ({ id: idx, pair, matchedBy: null })),
    turnIndex: 0,
    firstPick: null,
    lastReveal: null,
    seq: 0,
    winnerId: null,
    isDraw: false,
    matchResult: null,
    lastEvent: players.length === 2 ? `${players[0].displayName} flips the first card!` : 'Waiting for partner to join...'
  };
}

function handleMemoryMatchAction(state, userId, action) {
  if (state.status !== 'playing') throw new Error('Game is not active');
  if (action.type !== 'flip') throw new Error('Unknown Memory Match action');

  const actorIdx = state.players.findIndex((p) => p.userId === userId);
  if (actorIdx === -1 || state.turnIndex !== actorIdx) throw new Error('Not your turn');

  const index = Number(action.index);
  if (!Number.isInteger(index) || index < 0 || index >= state.cards.length) throw new Error('Invalid card');
  const card = state.cards[index];
  if (card.matchedBy !== null) throw new Error('Card already matched');
  if (state.firstPick === index) throw new Error('Pick a different second card');

  const actor = state.players[actorIdx];
  const oppIdx = 1 - actorIdx;
  const opp = state.players[oppIdx];

  if (state.firstPick === null) {
    state.firstPick = index;
    state.lastEvent = `${actor.displayName} flipped a card — pick its pair!`;
    return { state };
  }

  const firstIdx = state.firstPick;
  const firstCard = state.cards[firstIdx];
  state.firstPick = null;
  state.seq = (state.seq || 0) + 1;

  const matched = firstCard.pair === card.pair;
  state.lastReveal = {
    idx1: firstIdx,
    idx2: index,
    matched,
    byIdx: actorIdx,
    seq: state.seq
  };

  if (matched) {
    firstCard.matchedBy = actorIdx;
    card.matchedBy = actorIdx;
    actor.pairs += 1;
    actor.score = actor.pairs * 15;

    const totalMatched = state.players[0].pairs + state.players[1].pairs;
    if (totalMatched >= MEMORY_PAIRS.length) {
      state.status = 'finished';
      const p0 = state.players[0].pairs;
      const p1 = state.players[1].pairs;
      if (p0 === p1) {
        state.isDraw = true;
        state.matchResult = buildWinLossMatchResult(state.players, null, true);
        state.lastEvent = `All 8 pairs matched — 4–4 tie! (+50 pts each)`;
        return { state, matchEnded: true, winnerId: null, summary: 'Memory Match Duo ended in a 4–4 draw (+50 pts each)' };
      }
      const winPlayer = p0 > p1 ? state.players[0] : state.players[1];
      state.winnerId = winPlayer.userId;
      state.matchResult = buildWinLossMatchResult(state.players, winPlayer.userId, false);
      state.lastEvent = `${winPlayer.displayName} won Memory Match Duo (${Math.max(p0, p1)}–${Math.min(p0, p1)} pairs)! (+100 pts)`;
      return { state, matchEnded: true, winnerId: winPlayer.userId, summary: `${winPlayer.displayName} won Memory Match Duo (+100 pts)` };
    }

    state.turnIndex = actorIdx;
    state.lastEvent = `${actor.displayName} matched a ${card.pair.toUpperCase()} pair! Goes again!`;
    return { state };
  }

  state.turnIndex = oppIdx;
  state.lastEvent = `No match — ${opp.displayName}'s turn!`;
  return { state };
}

// ==================== 9. COUPLE WOULD YOU RATHER ====================
const WYR_PROMPTS = [
  { a: 'Candlelight rooftop dinner under the stars', b: 'Midnight rainy drive with cozy music & cocoa' },
  { a: 'Surprise weekend trip planned by your partner', b: 'Spend all evening planning your dream getaway together' },
  { a: 'Slow-dance together in the kitchen while cooking', b: 'Watch the sunrise wrapped in one warm blanket' },
  { a: 'Always hold hands wherever you walk', b: 'Secret forehead kisses when nobody is looking' },
  { a: 'Relive our favorite memory together once more', b: 'Jump 10 years forward for a sneak peek of our future' },
  { a: 'Lazy Sunday pillow-fort movie marathon', b: 'Dress up fancy for a spontaneous night out' }
];

function createWouldYouRatherState(players) {
  return {
    gameType: 'would_you_rather',
    scoringMode: 'partner_rating',
    status: players.length === 2 ? 'playing' : 'waiting',
    round: 1,
    maxRounds: WYR_PROMPTS.length,
    turnIndex: 0,
    phase: 'choose',
    prompt: WYR_PROMPTS[0],
    chosenOption: null,
    chosenText: '',
    history: [],
    players: players.map((p) => ({
      userId: p.userId,
      displayName: p.displayName,
      score: 0,
      ratingSum: 0,
      ratingCount: 0
    })),
    winnerId: null,
    matchResult: null,
    lastEvent: players.length === 2 ? `Round 1/${WYR_PROMPTS.length}: ${players[0].displayName} chooses!` : 'Waiting for partner to join...'
  };
}

function handleWouldYouRatherAction(state, userId, action) {
  if (state.status !== 'playing') throw new Error('Game is not active');
  const activeIdx = state.turnIndex;
  const active = state.players[activeIdx];
  const partner = state.players[1 - activeIdx];

  if (state.phase === 'choose' && action.type === 'choose') {
    if (active.userId !== userId) throw new Error('Wait for spotlight player to pick');
    const opt = action.option === 'B' ? 'B' : 'A';
    state.chosenOption = opt;
    state.chosenText = opt === 'A' ? state.prompt.a : state.prompt.b;
    state.phase = 'rate';
    state.lastEvent = `${active.displayName} picked "${state.chosenText}"! ${partner.displayName}, agree & rate 1–5★!`;
    return { state };
  }

  if (state.phase === 'rate' && action.type === 'rate') {
    if (partner.userId !== userId) throw new Error('Only partner rates your choice');
    const stars = Math.min(5, Math.max(1, Math.round(Number(action.stars) || 3)));
    const agreed = Boolean(action.agree);
    const pts = stars * 20 + (agreed ? 15 : 0);
    active.score += pts;
    active.ratingSum += stars;
    active.ratingCount += 1;
    state.history.push({
      round: state.round,
      playerName: active.displayName,
      option: state.chosenOption,
      chosenText: state.chosenText,
      agreed,
      stars,
      points: pts
    });

    if (state.round >= state.maxRounds) {
      state.status = 'finished';
      state.phase = 'finished';
      state.matchResult = buildPartnerRatedMatchResult(state.players);
      state.winnerId = state.matchResult.winnerId;
      const winner = state.players.find((p) => p.userId === state.winnerId);
      state.lastEvent = winner
        ? `Match Complete! ${winner.displayName} leads with ${winner.score} pts!`
        : 'Match Complete! Tied couple score!';
      return { state, matchEnded: true, winnerId: state.winnerId, summary: 'Would You Rather finished' };
    }

    state.round += 1;
    state.turnIndex = 1 - activeIdx;
    state.phase = 'choose';
    state.prompt = WYR_PROMPTS[state.round - 1];
    state.chosenOption = null;
    state.chosenText = '';
    const nextP = state.players[state.turnIndex];
    state.lastEvent = `${partner.displayName} rated ${stars}★${agreed ? ' (Same!)' : ''}! Round ${state.round}: ${nextP.displayName}'s pick!`;
    return { state };
  }

  throw new Error('Invalid Would You Rather action');
}

export function createInitialBundle(gameType, players, options = {}) {
  if (gameType === 'ludo') return { publicState: createLudoState(players), privateHands: null };
  if (gameType === 'quiz') return { publicState: createQuizState(players), privateHands: null };
  if (gameType === 'uno') {
    const unoVariant = (options && options.unoVariant) || 'classic';
    const { publicState, hands } = createUnoInitialBundle(players, unoVariant);
    return { publicState, privateHands: hands };
  }
  if (gameType === 'connect4') return { publicState: createConnect4State(players), privateHands: null };
  if (gameType === 'truth_dare') return { publicState: createTruthOrDareState(players), privateHands: null };
  if (gameType === 'snakes_ladders') return { publicState: createSnakesLaddersState(players), privateHands: null };
  if (gameType === 'tic_tac_toe') return { publicState: createTicTacToeState(players), privateHands: null };
  if (gameType === 'memory_match') return { publicState: createMemoryMatchState(players), privateHands: null };
  if (gameType === 'would_you_rather') return { publicState: createWouldYouRatherState(players), privateHands: null };
  throw new Error('Unsupported game type');
}

export function applySimpleGameAction(gameType, state, userId, action) {
  const clone = JSON.parse(JSON.stringify(state));
  if (gameType === 'ludo') return handleLudoAction(clone, userId, action);
  if (gameType === 'connect4') return handleConnect4Action(clone, userId, action);
  if (gameType === 'truth_dare') return handleTruthOrDareAction(clone, userId, action);
  if (gameType === 'snakes_ladders') return handleSnakesLaddersAction(clone, userId, action);
  if (gameType === 'tic_tac_toe') return handleTicTacToeAction(clone, userId, action);
  if (gameType === 'memory_match') return handleMemoryMatchAction(clone, userId, action);
  if (gameType === 'would_you_rather') return handleWouldYouRatherAction(clone, userId, action);
  throw new Error('Use specialized handler for quiz/uno');
}

export function applyUnoMove({ publicState, myHand, userId, action }) {
  const state = JSON.parse(JSON.stringify(publicState));
  const hand = JSON.parse(JSON.stringify(myHand || []));
  if (state.status !== 'playing') throw new Error('UNO is not active');
  const actorIdx = state.players.findIndex((p) => p.userId === userId);
  if (actorIdx === -1) throw new Error('Not a player');
  const actor = state.players[actorIdx];
  const oppIdx = 1 - actorIdx;
  const opp = state.players[oppIdx];

  const drawFromDeck = (count) => {
    const drawn = [];
    for (let i = 0; i < count; i++) {
      if (state.deck.length === 0 && state.discardPile.length > 1) {
        const top = state.discardPile.pop();
        const rec = state.discardPile.splice(0, state.discardPile.length);
        for (let k = rec.length - 1; k > 0; k--) {
          const j = randomInt(k + 1);
          [rec[k], rec[j]] = [rec[j], rec[k]];
        }
        state.deck = rec;
        state.discardPile = [top];
      }
      if (state.deck.length === 0) break;
      drawn.push(state.deck.pop());
    }
    state.deckCount = state.deck.length;
    return drawn;
  };

  if (action.type === 'sayUno') {
    if (hand.length <= 2) {
      actor.unoDeclared = true;
      state.lastEvent = `${actor.displayName} shouted UNO!`;
      return { state, hand };
    }
    throw new Error('Call UNO only with 1 or 2 cards');
  }

  if (action.type === 'catchUno') {
    if (opp.cardCount === 1 && !opp.unoDeclared) {
      state.pendingDraws[opp.userId] = (state.pendingDraws[opp.userId] || 0) + 2;
      opp.cardCount += 2;
      opp.unoDeclared = false;
      state.lastEvent = `${actor.displayName} caught ${opp.displayName} not saying UNO! +2 penalty cards!`;
      return { state, hand };
    }
    throw new Error('Partner cannot be caught right now');
  }

  if (state.turnIndex !== actorIdx) throw new Error('Not your turn');

  if (action.type === 'draw') {
    if (state.hasDrawnThisTurn) throw new Error('Already drew this turn — play or pass');
    const drawn = drawFromDeck(1);
    actor.unoDeclared = false;
    if (drawn.length === 0) {
      state.turnIndex = oppIdx;
      state.hasDrawnThisTurn = false;
      state.lastEvent = `Deck empty! Turn passes to ${opp.displayName}.`;
      return { state, hand };
    }
    hand.push(drawn[0]);
    actor.cardCount = hand.length;
    state.hasDrawnThisTurn = true;
    if (isUnoCardPlayable(drawn[0], state.topCard, state.activeColor, state.unoVariant)) {
      state.lastEvent = `${actor.displayName} drew a playable card! Play it or pass.`;
    } else {
      state.turnIndex = oppIdx;
      state.hasDrawnThisTurn = false;
      state.lastEvent = `${actor.displayName} drew a card. ${opp.displayName}'s turn!`;
    }
    return { state, hand };
  }

  if (action.type === 'pass') {
    if (!state.hasDrawnThisTurn) throw new Error('Draw a card first');
    state.turnIndex = oppIdx;
    state.hasDrawnThisTurn = false;
    state.lastEvent = `${actor.displayName} passed. ${opp.displayName}'s turn!`;
    return { state, hand };
  }

  if (action.type === 'play') {
    const mode = normalizeUnoVariant(state.unoVariant);
    const modeName = state.unoVariantName || 'Couple UNO';
    const idx = hand.findIndex((c) => c.id === action.cardId);
    if (idx === -1) throw new Error('Card not in your hand');
    const card = hand[idx];
    if (!isUnoCardPlayable(card, state.topCard, state.activeColor, mode)) {
      throw new Error('Card does not match active color or symbol');
    }
    let nextColor = card.color;
    if (card.color === 'wild') {
      if (mode === 'uno_all_wild') {
        nextColor = UNO_COLORS.includes(action.chosenColor) ? action.chosenColor : (state.activeColor || 'red');
      } else {
        if (!UNO_COLORS.includes(action.chosenColor)) throw new Error('Pick a valid color');
        nextColor = action.chosenColor;
      }
    }

    hand.splice(idx, 1);

    let extraDiscarded = 0;
    if (card.value === 'discard_all') {
      for (let i = hand.length - 1; i >= 0; i--) {
        if (hand[i].color === card.color) {
          const [extra] = hand.splice(i, 1);
          state.discardPile.push(extra);
          extraDiscarded += 1;
        }
      }
    } else if (mode === 'uno_70' && card.value === '0') {
      const chainIdx = hand.findIndex((c) => c.color === nextColor);
      if (chainIdx !== -1) {
        const [extra] = hand.splice(chainIdx, 1);
        state.discardPile.push(extra);
        extraDiscarded += 1;
      }
    }

    actor.cardCount = hand.length;
    state.discardPile.push(card);
    state.topCard = card;
    state.activeColor = nextColor;
    state.hasDrawnThisTurn = false;
    if (hand.length !== 1) actor.unoDeclared = false;

    if (hand.length === 0) {
      state.status = 'finished';
      state.winnerId = actor.userId;
      state.matchResult = buildWinLossMatchResult(state.players, actor.userId, false);
      state.lastEvent = `${actor.displayName} emptied their hand and won ${modeName}! (+100 pts)`;
      return { state, hand, matchEnded: true, winnerId: actor.userId, summary: `${actor.displayName} won ${modeName} (+100 pts)` };
    }

    const drawMap = {
      draw1: state.flipSide === 'dark' ? 3 : 1,
      draw2: state.flipSide === 'dark' ? 5 : 2,
      wild2: 2,
      wild4: 4,
      draw5: 5,
      wild6: 6,
      wild10: 10
    };
    const drawAmt = drawMap[card.value] || 0;

    if (drawAmt > 0) {
      state.pendingDraws[opp.userId] = (state.pendingDraws[opp.userId] || 0) + drawAmt;
      opp.cardCount += drawAmt;
      opp.unoDeclared = false;
      state.turnIndex = actorIdx;

      if (mode === 'no_mercy' && opp.cardCount >= 25) {
        state.status = 'finished';
        state.winnerId = actor.userId;
        state.matchResult = buildWinLossMatchResult(state.players, actor.userId, false);
        state.lastEvent = `NO MERCY KO! ${opp.displayName} hit ${opp.cardCount} cards — ${actor.displayName} wins! (+100 pts)`;
        return { state, hand, matchEnded: true, winnerId: actor.userId, summary: `${actor.displayName} won ${modeName} by 25-Card KO (+100 pts)` };
      }

      state.lastEvent = `${actor.displayName} played +${drawAmt}! ${opp.displayName} draws ${drawAmt} and skips!`;
    } else if (card.value === 'flip') {
      state.flipSide = state.flipSide === 'dark' ? 'light' : 'dark';
      state.turnIndex = actorIdx;
      state.lastEvent = `${actor.displayName} played FLIP! Switched to ${state.flipSide.toUpperCase()} SIDE & goes again!`;
    } else if (card.value === 'skip' || card.value === 'reverse' || card.value === 'wild_skip' || card.value === 'wild_reverse') {
      state.turnIndex = actorIdx;
      state.lastEvent = `${actor.displayName} played ${card.value.replace('wild_', 'Wild ').toUpperCase()} — goes again!`;
    } else if (card.value === 'discard_all') {
      state.turnIndex = oppIdx;
      state.lastEvent = `${actor.displayName} swept ${extraDiscarded + 1} ${card.color.toUpperCase()} cards with DISCARD ALL! ${opp.displayName}'s turn!`;
    } else if (mode === 'uno_70' && (card.value === '7' || card.value === '0')) {
      state.turnIndex = actorIdx;
      state.lastEvent = card.value === '0' && extraDiscarded > 0
        ? `${actor.displayName} played 0 Chain (dropped +1 ${nextColor.toUpperCase()} card) — goes again!`
        : `${actor.displayName} played Lucky ${card.value} — goes again!`;
    } else {
      state.turnIndex = oppIdx;
      state.lastEvent = `${actor.displayName} played ${card.color === 'wild' ? `Wild → ${nextColor.toUpperCase()}` : `${card.color} ${card.value}`}. ${opp.displayName}'s turn!`;
    }
    return { state, hand };
  }
  throw new Error('Unknown UNO action');
}

export function drawPendingUnoCards(publicState, myHand, userId) {
  const count = (publicState && publicState.pendingDraws && publicState.pendingDraws[userId]) || 0;
  if (count <= 0) return null;
  const state = JSON.parse(JSON.stringify(publicState));
  const hand = JSON.parse(JSON.stringify(myHand || []));
  for (let i = 0; i < count; i++) {
    if (state.deck.length === 0 && state.discardPile.length > 1) {
      const top = state.discardPile.pop();
      const rec = state.discardPile.splice(0, state.discardPile.length);
      for (let k = rec.length - 1; k > 0; k--) {
        const j = randomInt(k + 1);
        [rec[k], rec[j]] = [rec[j], rec[k]];
      }
      state.deck = rec;
      state.discardPile = [top];
    }
    if (state.deck.length === 0) break;
    hand.push(state.deck.pop());
  }
  state.deckCount = state.deck.length;
  state.pendingDraws[userId] = 0;
  const actor = state.players.find((p) => p.userId === userId);
  if (actor) actor.cardCount = hand.length;
  return { state, hand };
}
