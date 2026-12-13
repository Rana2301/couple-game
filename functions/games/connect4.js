const ROWS = 6;
const COLS = 7;

function checkWin(board, playerIdx) {
  const dirs = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1]
  ];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (board[r][c] !== playerIdx) continue;
      for (const [dr, dc] of dirs) {
        const line = [[r, c]];
        for (let step = 1; step < 4; step++) {
          const nr = r + dr * step;
          const nc = c + dc * step;
          if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS || board[nr][nc] !== playerIdx) break;
          line.push([nr, nc]);
        }
        if (line.length === 4) return line;
      }
    }
  }
  return null;
}

export function createInitialState(players) {
  const board = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  return {
    gameType: 'connect4',
    status: players.length === 2 ? 'playing' : 'waiting',
    players: players.map((p, idx) => ({
      userId: p.userId,
      displayName: p.displayName,
      color: idx === 0 ? 'rose' : 'amber'
    })),
    board,
    turnIndex: 0,
    winningCells: [],
    winnerId: null,
    isDraw: false,
    lastEvent:
      players.length === 2
        ? `${players[0].displayName} drops the first disc!`
        : 'Waiting for partner to join...'
  };
}

export function handleAction(state, userId, action) {
  if (state.status !== 'playing') {
    return { ok: false, error: 'Game is not active' };
  }
  const actorIndex = state.players.findIndex((p) => p.userId === userId);
  if (actorIndex !== state.turnIndex) {
    return { ok: false, error: 'Not your turn' };
  }
  if (action.type !== 'drop') {
    return { ok: false, error: 'Unknown Connect Four action' };
  }

  const col = Number(action.col);
  if (!Number.isInteger(col) || col < 0 || col >= COLS) {
    return { ok: false, error: 'Invalid column' };
  }

  let targetRow = -1;
  for (let r = ROWS - 1; r >= 0; r--) {
    if (state.board[r][col] === null) {
      targetRow = r;
      break;
    }
  }
  if (targetRow === -1) {
    return { ok: false, error: 'Column is full' };
  }

  state.board[targetRow][col] = actorIndex;
  const winLine = checkWin(state.board, actorIndex);
  if (winLine) {
    state.status = 'finished';
    state.winningCells = winLine;
    state.winnerId = state.players[actorIndex].userId;
    state.lastEvent = `${state.players[actorIndex].displayName} connected 4 and won!`;
    return {
      ok: true,
      state,
      matchEnded: true,
      winnerId: state.winnerId,
      summary: `${state.players[actorIndex].displayName} won Connect Four`
    };
  }

  const boardFull = state.board[0].every((cell) => cell !== null);
  if (boardFull) {
    state.status = 'finished';
    state.isDraw = true;
    state.lastEvent = 'Board full — it\'s a cute tie!';
    return {
      ok: true,
      state,
      matchEnded: true,
      winnerId: null,
      summary: 'Connect Four ended in a draw'
    };
  }

  state.turnIndex = 1 - state.turnIndex;
  state.lastEvent = `${state.players[state.turnIndex].displayName}'s turn to drop!`;
  return { ok: true, state };
}

export function sanitizeStateForUser(state) {
  return state;
}
