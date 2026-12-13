import { renderScoreStrip, renderMatchScoreboard } from './scoreboard.js?v=20261205-2';
import { renderGameGuide } from './gameGuide.js?v=20261205-20';
import { playChipDropSound } from './soundEffects.js?v=20261205-20';

let prevC4Board = null;

export function renderConnect4(container, state, currentUserId, sendAction) {
  const prevFlat = prevC4Board;
  const curFlat = Array.isArray(state.flatBoard) ? [...state.flatBoard] : null;
  let droppedKey = null;
  if (prevFlat && curFlat && prevFlat.length === curFlat.length) {
    const cols = state.cols || 7;
    for (let i = 0; i < curFlat.length; i++) {
      if (prevFlat[i] === null && curFlat[i] !== null) {
        droppedKey = `${Math.floor(i / cols)},${i % cols}`;
        break;
      }
    }
  }
  prevC4Board = curFlat;

  if (droppedKey) {
    playChipDropSound();
  }

  container.innerHTML = '';

  const banner = document.createElement('div');
  banner.className = 'game-banner';

  const statusText = document.createElement('div');
  statusText.textContent = state.lastEvent || '';
  banner.appendChild(statusText);

  const playersRow = document.createElement('div');
  playersRow.className = 'room-players';
  state.players.forEach((p, idx) => {
    const isActive = state.status === 'playing' && state.turnIndex === idx;
    const pill = document.createElement('span');
    pill.className = `player-pill${isActive ? ' active-turn-pill' : ''}`;
    const dot = document.createElement('span');
    dot.className = `guide-dot ${idx === 0 ? 'rose' : 'amber'}`;
    pill.appendChild(dot);
    const label = document.createTextNode(` ${p.displayName}${p.userId === currentUserId ? ' (You)' : ''}`);
    pill.appendChild(label);
    playersRow.appendChild(pill);
  });
  banner.appendChild(playersRow);
  container.appendChild(banner);
  container.appendChild(renderScoreStrip(state, currentUserId));

  const isMyTurn =
    state.status === 'playing' &&
    state.players[state.turnIndex] &&
    state.players[state.turnIndex].userId === currentUserId;

  const winSet = new Set((state.winningCells || []).map(([r, c]) => `${r},${c}`));

  const stage = document.createElement('div');
  stage.className = 'c4-stage';

  const colHints = document.createElement('div');
  colHints.className = 'c4-col-nums';
  for (let c = 0; c < (state.cols || 7); c++) {
    const numBtn = document.createElement('button');
    numBtn.type = 'button';
    numBtn.className = `c4-col-btn${isMyTurn && state.board[0][c] === null ? ' ready' : ''}`;
    numBtn.textContent = `${c + 1} ▼`;
    numBtn.disabled = !isMyTurn || state.board[0][c] !== null;
    numBtn.addEventListener('click', () => sendAction({ type: 'drop', col: c }));
    colHints.appendChild(numBtn);
  }
  stage.appendChild(colHints);

  const board = document.createElement('div');
  board.className = 'c4-board';

  for (let r = 0; r < state.board.length; r++) {
    for (let c = 0; c < state.board[r].length; c++) {
      const val = state.board[r][c];
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'c4-cell';
      if (val === 0) cell.classList.add('rose');
      if (val === 1) cell.classList.add('amber');
      if (winSet.has(`${r},${c}`)) cell.classList.add('win');
      if (droppedKey === `${r},${c}`) {
        cell.classList.add('just-dropped');
        cell.style.setProperty('--drop-rows', String(r + 1));
      }

      cell.disabled = !isMyTurn || state.board[0][c] !== null;
      cell.title = `Drop in column ${c + 1}`;
      cell.addEventListener('click', () => sendAction({ type: 'drop', col: c }));
      board.appendChild(cell);
    }
  }

  stage.appendChild(board);
  container.appendChild(stage);

  const matchBoard = renderMatchScoreboard(state, currentUserId);
  if (matchBoard) container.appendChild(matchBoard);

  const guide = renderGameGuide({ gameType: 'connect4', players: state.players, currentUserId });
  if (guide) container.appendChild(guide);
}
