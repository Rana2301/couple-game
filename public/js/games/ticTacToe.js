import { renderScoreStrip, renderMatchScoreboard } from './scoreboard.js?v=20261205-2';
import { renderGameGuide } from './gameGuide.js?v=20261205-25';
import { playQuizPickSound, playLadderClimbSound } from './soundEffects.js?v=20261205-20';

function createSymbolSvg(symbol) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.setAttribute('class', 'ttt-symbol-svg');

  if (symbol === 'heart') {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', 'M24 41 C24 41 6 29 6 17 A10 10 0 0 1 24 12 A10 10 0 0 1 42 17 C42 29 24 41 24 41 Z');
    p.setAttribute('fill', '#7A9E7E');
    p.setAttribute('stroke', '#ffffff');
    p.setAttribute('stroke-width', '2.5');
    svg.appendChild(p);
  } else {
    const star = document.createElementNS(ns, 'polygon');
    star.setAttribute('points', '24,6 29.5,17.2 42,19 33,27.8 35.2,40.2 24,34.2 12.8,40.2 15,27.8 6,19 18.5,17.2');
    star.setAttribute('fill', '#E07A5F');
    star.setAttribute('stroke', '#ffffff');
    star.setAttribute('stroke-width', '2.2');
    star.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(star);
  }
  return svg;
}

let prevRoundKey = null;

export function renderTicTacToe(container, state, currentUserId, sendAction) {
  const rKey = `${state.round}_${state.phase}_${(state.board || []).filter((c) => c !== null).length}`;
  if (state.phase === 'round_over' && prevRoundKey !== rKey) {
    playLadderClimbSound();
  }
  prevRoundKey = rKey;

  container.innerHTML = '';

  const banner = document.createElement('div');
  banner.className = 'game-banner';

  const statusText = document.createElement('div');
  statusText.textContent = state.lastEvent || '';
  banner.appendChild(statusText);

  const roundPill = document.createElement('span');
  roundPill.className = 'player-pill';
  const p0 = state.players[0];
  const p1 = state.players[1];
  roundPill.textContent = `Round ${state.round}/${state.maxRounds} • ${p0 ? p0.roundWins : 0} – ${p1 ? p1.roundWins : 0}`;
  banner.appendChild(roundPill);
  container.appendChild(banner);
  container.appendChild(renderScoreStrip(state, currentUserId));

  const rolesBar = document.createElement('div');
  rolesBar.className = 'role-positions-bar';
  state.players.forEach((p, idx) => {
    const isTurn = state.status === 'playing' && state.phase === 'playing' && state.turnIndex === idx;
    const chip = document.createElement('div');
    chip.className = `role-pos-card${isTurn ? ' spotlight' : ''}`;
    const top = document.createElement('strong');
    top.textContent = `${idx === 0 ? '♥ Rose Heart' : '★ Sky Star'}: ${p.displayName}${p.userId === currentUserId ? ' (You)' : ''}`;
    const sub = document.createElement('span');
    sub.className = 'muted small';
    sub.textContent = `Round Wins: ${p.roundWins} • ${isTurn ? 'Your Turn!' : state.phase === 'round_over' ? 'Round Over' : 'Waiting'}`;
    chip.appendChild(top);
    chip.appendChild(sub);
    rolesBar.appendChild(chip);
  });
  container.appendChild(rolesBar);

  const isMyTurn =
    state.status === 'playing' &&
    state.phase === 'playing' &&
    state.players[state.turnIndex] &&
    state.players[state.turnIndex].userId === currentUserId;

  const winSet = new Set(state.winningLine || []);

  const grid = document.createElement('div');
  grid.className = 'ttt-board';
  for (let i = 0; i < 9; i++) {
    const val = state.board[i];
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'ttt-cell';
    if (val === 0) cell.classList.add('rose');
    if (val === 1) cell.classList.add('sky');
    if (winSet.has(i)) cell.classList.add('win');

    if (val === 0) cell.appendChild(createSymbolSvg('heart'));
    else if (val === 1) cell.appendChild(createSymbolSvg('star'));

    cell.disabled = !isMyTurn || val !== null;
    cell.setAttribute('aria-label', `Square ${i + 1}`);
    cell.addEventListener('click', () => {
      playQuizPickSound();
      sendAction({ type: 'mark', index: i });
    });
    grid.appendChild(cell);
  }
  container.appendChild(grid);

  if (state.status === 'playing' && state.phase === 'round_over') {
    const nextWrap = document.createElement('div');
    nextWrap.className = 'center-actions mt-16';
    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'btn btn-primary';
    nextBtn.textContent = `Start Round ${state.round + 1}/${state.maxRounds}`;
    nextBtn.addEventListener('click', () => sendAction({ type: 'nextRound' }));
    nextWrap.appendChild(nextBtn);
    container.appendChild(nextWrap);
  }

  const matchBoard = renderMatchScoreboard(state, currentUserId);
  if (matchBoard) container.appendChild(matchBoard);

  const guide = renderGameGuide({ gameType: 'tic_tac_toe', players: state.players, currentUserId });
  if (guide) container.appendChild(guide);
}
