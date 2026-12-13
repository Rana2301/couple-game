import crypto from 'node:crypto';

export const SAFE_TILES = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
const START_TILES = [0, 26]; // Opposite corners for 2-player couple duel
const HOME_PROGRESS = 56;

export function getGlobalTile(playerIndex, progress) {
  if (progress < 0 || progress > 50) return null;
  return (START_TILES[playerIndex] + progress) % 52;
}

export function getValidMoves(tokens, dice) {
  const valid = [];
  for (let i = 0; i < tokens.length; i++) {
    const p = tokens[i];
    if (p === -1) {
      if (dice === 6) valid.push(i);
    } else if (p < HOME_PROGRESS && p + dice <= HOME_PROGRESS) {
      valid.push(i);
    }
  }
  return valid;
}

export function createInitialState(players) {
  return {
    gameType: 'ludo',
    status: players.length === 2 ? 'playing' : 'waiting',
    players: players.map((p, idx) => ({
      userId: p.userId,
      displayName: p.displayName,
      color: idx === 0 ? 'rose' : 'indigo',
      tokens: [-1, -1, -1, -1]
    })),
    turnIndex: 0,
    phase: 'roll', // 'roll' | 'move' | 'finished'
    dice: null,
    consecutiveSixes: 0,
    validTokenIndices: [],
    winnerId: null,
    lastEvent: players.length === 2 ? `${players[0].displayName} rolls first!` : 'Waiting for partner to join...'
  };
}

export function handleAction(state, userId, action) {
  if (state.status !== 'playing') {
    return { ok: false, error: 'Game is not active yet' };
  }
  const currentPlayer = state.players[state.turnIndex];
  if (!currentPlayer || currentPlayer.userId !== userId) {
    return { ok: false, error: 'Not your turn' };
  }

  if (action.type === 'roll') {
    if (state.phase !== 'roll') {
      return { ok: false, error: 'Choose a token to move first' };
    }
    const dice = crypto.randomInt(1, 7);
    state.dice = dice;

    if (dice === 6) {
      state.consecutiveSixes += 1;
      if (state.consecutiveSixes >= 3) {
        state.consecutiveSixes = 0;
        state.validTokenIndices = [];
        state.turnIndex = 1 - state.turnIndex;
        state.phase = 'roll';
        state.lastEvent = `${currentPlayer.displayName} rolled three 6s! Turn passes to ${state.players[state.turnIndex].displayName}.`;
        return { ok: true, state };
      }
    } else {
      state.consecutiveSixes = 0;
    }

    const valid = getValidMoves(currentPlayer.tokens, dice);
    if (valid.length === 0) {
      state.validTokenIndices = [];
      state.turnIndex = 1 - state.turnIndex;
      state.phase = 'roll';
      state.lastEvent = `${currentPlayer.displayName} rolled ${dice} (no moves). ${state.players[state.turnIndex].displayName}'s turn!`;
      return { ok: true, state };
    }

    state.validTokenIndices = valid;
    state.phase = 'move';
    state.lastEvent = `${currentPlayer.displayName} rolled a ${dice}! Pick a highlighted token.`;
    return { ok: true, state };
  }

  if (action.type === 'move') {
    if (state.phase !== 'move') {
      return { ok: false, error: 'Roll the dice first' };
    }
    const tokenIdx = Number(action.tokenIndex);
    if (!Number.isInteger(tokenIdx) || !state.validTokenIndices.includes(tokenIdx)) {
      return { ok: false, error: 'Invalid token move' };
    }

    const oldPos = currentPlayer.tokens[tokenIdx];
    const newPos = oldPos === -1 ? 0 : oldPos + state.dice;
    currentPlayer.tokens[tokenIdx] = newPos;

    let captured = false;
    const landedGlobal = getGlobalTile(state.turnIndex, newPos);
    if (landedGlobal !== null && !SAFE_TILES.has(landedGlobal)) {
      const opponentIdx = 1 - state.turnIndex;
      const opponent = state.players[opponentIdx];
      for (let j = 0; j < opponent.tokens.length; j++) {
        const oppGlobal = getGlobalTile(opponentIdx, opponent.tokens[j]);
        if (oppGlobal === landedGlobal) {
          opponent.tokens[j] = -1;
          captured = true;
        }
      }
    }

    const reachedHome = newPos === HOME_PROGRESS;
    const allHome = currentPlayer.tokens.every((t) => t === HOME_PROGRESS);
    if (allHome) {
      state.status = 'finished';
      state.phase = 'finished';
      state.validTokenIndices = [];
      state.winnerId = currentPlayer.userId;
      state.lastEvent = `${currentPlayer.displayName} got all 4 tokens home and won Couple Ludo!`;
      return {
        ok: true,
        state,
        matchEnded: true,
        winnerId: currentPlayer.userId,
        summary: `${currentPlayer.displayName} won Couple Ludo`
      };
    }

    const bonusTurn = state.dice === 6 || captured || reachedHome;
    state.validTokenIndices = [];
    state.phase = 'roll';

    if (bonusTurn) {
      const reason = captured ? 'captured partner token' : reachedHome ? 'reached home' : 'rolled a 6';
      state.lastEvent = `${currentPlayer.displayName} ${reason} — bonus roll!`;
    } else {
      state.turnIndex = 1 - state.turnIndex;
      state.lastEvent = `${currentPlayer.displayName} moved. ${state.players[state.turnIndex].displayName}'s turn!`;
    }

    return { ok: true, state };
  }

  return { ok: false, error: 'Unknown Ludo action' };
}

export function sanitizeStateForUser(state) {
  return state;
}
