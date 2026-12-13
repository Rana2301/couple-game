import crypto from 'node:crypto';

const LADDERS = { 4: 25, 13: 46, 33: 49, 42: 63, 50: 69, 62: 81, 74: 92 };
const SNAKES = { 27: 5, 40: 3, 43: 18, 54: 31, 66: 45, 89: 53, 97: 78 };

export function createInitialState(players) {
  return {
    gameType: 'snakes_ladders',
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
    lastEvent:
      players.length === 2
        ? `${players[0].displayName} rolls first! Race to tile 100.`
        : 'Waiting for partner to join...'
  };
}

export function handleAction(state, userId, action) {
  if (state.status !== 'playing') {
    return { ok: false, error: 'Game is not active' };
  }
  const actorIdx = state.players.findIndex((p) => p.userId === userId);
  if (actorIdx !== state.turnIndex) {
    return { ok: false, error: 'Not your turn' };
  }
  if (action.type !== 'roll') {
    return { ok: false, error: 'Unknown Snakes & Ladders action' };
  }

  const actor = state.players[actorIdx];
  const oppIdx = 1 - actorIdx;
  const opp = state.players[oppIdx];
  const fromPos = Number(actor.position || 0);
  const dice = crypto.randomInt(1, 7);
  state.dice = dice;

  if (dice === 6) {
    state.consecutiveSixes = (state.consecutiveSixes || 0) + 1;
    if (state.consecutiveSixes >= 3) {
      state.consecutiveSixes = 0;
      state.turnIndex = oppIdx;
      state.lastEvent = `${actor.displayName} rolled three 6s! Turn passes to ${opp.displayName}.`;
      return { ok: true, state };
    }
  } else {
    state.consecutiveSixes = 0;
  }

  if (fromPos + dice > 100) {
    state.turnIndex = oppIdx;
    state.lastEvent = `${actor.displayName} rolled ${dice} (needs exact ${100 - fromPos}). ${opp.displayName}'s turn!`;
    return { ok: true, state };
  }

  const stepPos = fromPos + dice;
  const toPos = LADDERS[stepPos] || SNAKES[stepPos] || stepPos;
  actor.position = toPos;

  if (toPos === 100) {
    state.status = 'finished';
    state.winnerId = actor.userId;
    actor.score = 100;
    opp.score = 0;
    state.lastEvent = `${actor.displayName} reached tile 100 and won Snakes & Ladders!`;
    return {
      ok: true,
      state,
      matchEnded: true,
      winnerId: actor.userId,
      summary: `${actor.displayName} won Snakes & Ladders`
    };
  }

  if (dice !== 6) state.turnIndex = oppIdx;
  state.lastEvent = `${actor.displayName} rolled ${dice} to tile ${toPos}.`;
  return { ok: true, state };
}

export function sanitizeStateForUser(state) {
  return state;
}
