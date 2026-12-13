import { SNL_LADDERS, SNL_SNAKES } from '../sparkEngine.js?v=20261205-11';
import { renderScoreStrip, renderMatchScoreboard } from './scoreboard.js?v=20261205-2';
import { create3dDiceWidget } from './dice3d.js?v=20261205-20';
import { renderGameGuide } from './gameGuide.js?v=20261205-20';
import { playPinHopSequence, playPinCaptureSound, playLadderClimbSound } from './soundEffects.js?v=20261205-20';

const SNAKE_PALETTES = [
  ['#7A9E7E', '#4D6E51'],
  ['#E07A5F', '#A84930'],
  ['#A3C4A8', '#5E8B63'],
  ['#D99B66', '#9C6234']
];

let prevSnlMoveSeq = -1;

function tileToRowCol(tile) {
  if (tile <= 0) return [9, 0];
  const clamped = Math.min(100, Math.max(1, tile));
  const zero = clamped - 1;
  const rowFromBottom = Math.floor(zero / 10);
  const row = 9 - rowFromBottom;
  const offset = zero % 10;
  const col = rowFromBottom % 2 === 0 ? offset : 9 - offset;
  return [row, col];
}

function tileCenterSvg(tile) {
  const [r, c] = tileToRowCol(tile);
  return { x: (c + 0.5) * 100, y: (r + 0.5) * 100 };
}

function createPinSvg(colorName) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 32 36');
  svg.setAttribute('class', 'ludo-pin-svg');

  const fill = colorName === 'rose' ? '#7A9E7E' : '#E07A5F';
  const dark = colorName === 'rose' ? '#4D6E51' : '#A84930';
  const light = colorName === 'rose' ? '#CFE3D1' : '#F9C6B8';

  const base = document.createElementNS(ns, 'ellipse');
  base.setAttribute('cx', '16');
  base.setAttribute('cy', '31');
  base.setAttribute('rx', '9');
  base.setAttribute('ry', '3.5');
  base.setAttribute('fill', dark);
  base.setAttribute('opacity', '0.45');
  svg.appendChild(base);

  const body = document.createElementNS(ns, 'path');
  body.setAttribute('d', 'M16 32 C16 32 5 21 5 13 A11 11 0 1 1 27 13 C27 21 16 32 16 32 Z');
  body.setAttribute('fill', fill);
  body.setAttribute('stroke', '#ffffff');
  body.setAttribute('stroke-width', '2.2');
  svg.appendChild(body);

  const ring = document.createElementNS(ns, 'circle');
  ring.setAttribute('cx', '16');
  ring.setAttribute('cy', '13');
  ring.setAttribute('r', '5.2');
  ring.setAttribute('fill', '#fffaf5');
  svg.appendChild(ring);

  const gem = document.createElementNS(ns, 'circle');
  gem.setAttribute('cx', '16');
  gem.setAttribute('cy', '13');
  gem.setAttribute('r', '2.7');
  gem.setAttribute('fill', light);
  svg.appendChild(gem);

  return svg;
}

function buildBoardOverlaySvg() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 1000 1000');
  svg.setAttribute('class', 'snl-overlay-svg');
  svg.setAttribute('aria-hidden', 'true');

  for (const [fromStr, toTile] of Object.entries(SNL_LADDERS)) {
    const a = tileCenterSvg(Number(fromStr));
    const b = tileCenterSvg(toTile);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * 14;
    const ny = (dx / len) * 14;

    const g = document.createElementNS(ns, 'g');
    g.setAttribute('opacity', '0.88');

    for (const sign of [-1, 1]) {
      const rail = document.createElementNS(ns, 'line');
      rail.setAttribute('x1', String(a.x + nx * sign));
      rail.setAttribute('y1', String(a.y + ny * sign));
      rail.setAttribute('x2', String(b.x + nx * sign));
      rail.setAttribute('y2', String(b.y + ny * sign));
      rail.setAttribute('stroke', '#9c5a2c');
      rail.setAttribute('stroke-width', '8');
      rail.setAttribute('stroke-linecap', 'round');
      g.appendChild(rail);
    }

    const rungs = Math.max(4, Math.floor(len / 46));
    for (let i = 1; i < rungs; i++) {
      const t = i / rungs;
      const cx = a.x + dx * t;
      const cy = a.y + dy * t;
      const rung = document.createElementNS(ns, 'line');
      rung.setAttribute('x1', String(cx - nx));
      rung.setAttribute('y1', String(cy - ny));
      rung.setAttribute('x2', String(cx + nx));
      rung.setAttribute('y2', String(cy + ny));
      rung.setAttribute('stroke', '#c97b3e');
      rung.setAttribute('stroke-width', '6');
      rung.setAttribute('stroke-linecap', 'round');
      g.appendChild(rung);
    }
    svg.appendChild(g);
  }

  let sIdx = 0;
  for (const [fromStr, toTile] of Object.entries(SNL_SNAKES)) {
    const head = tileCenterSvg(Number(fromStr));
    const tail = tileCenterSvg(toTile);
    const [bodyColor, strokeColor] = SNAKE_PALETTES[sIdx % SNAKE_PALETTES.length];
    sIdx += 1;

    const dx = tail.x - head.x;
    const dy = tail.y - head.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * 42;
    const ny = (dx / len) * 42;

    const c1x = head.x + dx * 0.33 + nx;
    const c1y = head.y + dy * 0.33 + ny;
    const c2x = head.x + dx * 0.66 - nx;
    const c2y = head.y + dy * 0.66 - ny;

    const g = document.createElementNS(ns, 'g');
    g.setAttribute('opacity', '0.88');

    const outline = document.createElementNS(ns, 'path');
    const d = `M ${head.x} ${head.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${tail.x} ${tail.y}`;
    outline.setAttribute('d', d);
    outline.setAttribute('fill', 'none');
    outline.setAttribute('stroke', strokeColor);
    outline.setAttribute('stroke-width', '18');
    outline.setAttribute('stroke-linecap', 'round');
    g.appendChild(outline);

    const body = document.createElementNS(ns, 'path');
    body.setAttribute('d', d);
    body.setAttribute('fill', 'none');
    body.setAttribute('stroke', bodyColor);
    body.setAttribute('stroke-width', '11');
    body.setAttribute('stroke-linecap', 'round');
    g.appendChild(body);

    const headCircle = document.createElementNS(ns, 'circle');
    headCircle.setAttribute('cx', String(head.x));
    headCircle.setAttribute('cy', String(head.y));
    headCircle.setAttribute('r', '15');
    headCircle.setAttribute('fill', bodyColor);
    headCircle.setAttribute('stroke', strokeColor);
    headCircle.setAttribute('stroke-width', '3');
    g.appendChild(headCircle);

    for (const ex of [-5, 5]) {
      const eye = document.createElementNS(ns, 'circle');
      eye.setAttribute('cx', String(head.x + ex));
      eye.setAttribute('cy', String(head.y - 3));
      eye.setAttribute('r', '2.5');
      eye.setAttribute('fill', '#ffffff');
      g.appendChild(eye);
    }

    svg.appendChild(g);
  }

  return svg;
}

function animateSnlMove(board, tokenEl, move) {
  if (!tokenEl || typeof tokenEl.animate !== 'function') return;
  const { fromPos, stepPos, toPos, transitionType } = move;
  if (fromPos === toPos && transitionType !== 'overshoot') return;

  const waypoints = [];
  const startTile = Math.max(1, fromPos);
  for (let t = startTile; t <= stepPos; t++) {
    waypoints.push(tileToRowCol(t));
  }
  if (transitionType === 'ladder' || transitionType === 'snake') {
    waypoints.push(tileToRowCol(toPos));
  }
  if (waypoints.length === 0) return;

  const startDelay = 780; // Wait for the 3D dice jump-bounce roll to finish cleanly

  // Entered board directly on tile 1 (single waypoint): reveal after dice stops rolling
  if (waypoints.length < 2) {
    tokenEl.style.opacity = '0';
    setTimeout(() => {
      if (tokenEl.isConnected) {
        tokenEl.style.opacity = '1';
        tokenEl.classList.add('pin-land');
        setTimeout(() => tokenEl.classList.remove('pin-land'), 280);
      }
    }, startDelay);
    return;
  }

  tokenEl.style.opacity = '0';
  const color = move.playerIndex === 0 ? 'rose' : 'sky';
  const ghost = document.createElement('div');
  ghost.className = 'snl-hop-ghost';
  ghost.appendChild(createPinSvg(color));

  // Anchor ghost at its starting tile (never default 0,0 / Tile 100) while dice is rolling
  const [startR, startC] = waypoints[0];
  ghost.style.left = `${(startC + 0.5) * 10}%`;
  ghost.style.top = `${(startR + 0.5) * 10}%`;
  ghost.style.transform = 'translate(-50%, -58%) scale(1)';
  ghost.style.opacity = fromPos > 0 ? '1' : '0';
  board.appendChild(ghost);

  const totalSteps = waypoints.length - 1;
  const duration = Math.min(720, Math.max(240, totalSteps * 65 + (transitionType ? 220 : 0)));
  const keyframes = [];

  for (let i = 0; i < waypoints.length; i++) {
    const [r, c] = waypoints[i];
    const x = (c + 0.5) * 10;
    const y = (r + 0.5) * 10;
    const isFinalSlide = transitionType && i === waypoints.length - 1;
    keyframes.push({
      left: `${x}%`,
      top: `${y}%`,
      transform: isFinalSlide ? 'translate(-50%, -62%) scale(1.16)' : 'translate(-50%, -58%) scale(1)',
      offset: i / totalSteps
    });
  }

  const hopSteps = Math.max(1, stepPos - Math.max(1, fromPos));
  const hopStepMs = Math.max(46, Math.floor((duration - (transitionType ? 220 : 0)) / hopSteps));
  playPinHopSequence(hopSteps, startDelay, hopStepMs);

  setTimeout(() => {
    if (!board.isConnected) {
      ghost.remove();
      return;
    }
    ghost.style.opacity = '1';
    const anim = ghost.animate(keyframes, { duration, easing: 'ease-in-out', fill: 'forwards' });
    anim.onfinish = () => {
      ghost.remove();
      if (tokenEl.isConnected) {
        tokenEl.style.opacity = '1';
        tokenEl.classList.add('pin-land');
        setTimeout(() => tokenEl.classList.remove('pin-land'), 280);
      }
      if (transitionType === 'ladder' || transitionType === 'snake') {
        const [lr, lc] = tileToRowCol(toPos);
        const burst = document.createElement('div');
        burst.className = `ludo-impact-ring ${transitionType === 'ladder' ? 'home' : 'capture'}`;
        burst.style.left = `${(lc + 0.5) * 10}%`;
        burst.style.top = `${(lr + 0.5) * 10}%`;
        board.appendChild(burst);
        setTimeout(() => burst.remove(), 520);
        if (transitionType === 'ladder') playLadderClimbSound();
        else playPinCaptureSound();
      } else if (toPos === 100) {
        playLadderClimbSound();
      }
    };
  }, startDelay);
}

function renderPlayerDock({ player, playerIndex, state, currentUserId, sendAction, animateRoll }) {
  const dock = document.createElement('div');
  const isTurn = state.status === 'playing' && state.turnIndex === playerIndex;
  const isMe = player && player.userId === currentUserId;
  const themeClass = playerIndex === 0 ? 'dock-rose' : 'dock-sky';
  dock.className = `ludo-player-dock ${themeClass}${isTurn ? ' active-turn' : ''}`;

  const pName = (player && player.displayName) || '';
  const avatar = document.createElement('div');
  avatar.className = `ludo-avatar ${themeClass}`;
  avatar.textContent = pName ? pName.slice(0, 1).toUpperCase() : '?';

  const meta = document.createElement('div');
  meta.className = 'ludo-dock-meta';

  const nameRow = document.createElement('div');
  nameRow.className = 'ludo-dock-name';
  nameRow.textContent = `${pName || 'Waiting...'}${isMe ? ' (You)' : ''}`;
  meta.appendChild(nameRow);

  const pos = Number((player && player.position) || 0);
  const subRow = document.createElement('div');
  subRow.className = 'ludo-dock-sub';
  subRow.textContent = `${pos === 0 ? 'At Start' : `Tile ${pos}/100`} • ${Number((player && player.score) || 0)} pts`;
  meta.appendChild(subRow);

  const bar = document.createElement('div');
  bar.className = 'snl-progress-track';
  const fill = document.createElement('div');
  fill.className = `snl-progress-fill ${themeClass}`;
  fill.style.width = `${pos}%`;
  bar.appendChild(fill);
  meta.appendChild(bar);

  const tray = document.createElement('div');
  tray.className = 'ludo-dice-tray';
  const canRoll = isTurn && isMe;
  const lastDice = state.lastMove && state.lastMove.dice ? state.lastMove.dice : 0;
  const showFace = animateRoll && lastDice
    ? lastDice
    : isTurn && state.dice
    ? state.dice
    : isTurn
    ? 6
    : 1;

  const diceEl = create3dDiceWidget({
    dockKey: `snl-${playerIndex}`,
    faceValue: showFace,
    canRoll,
    animateRoll: Boolean(animateRoll && lastDice),
    isBonusSix: Boolean(lastDice === 6 && isTurn),
    theme: playerIndex === 0 ? 'rose' : 'sky',
    onRoll: () => sendAction({ type: 'roll' })
  });
  tray.appendChild(diceEl);

  const hint = document.createElement('span');
  hint.className = 'ludo-tray-hint';
  if (animateRoll && lastDice) {
    hint.textContent = 'Rolling...';
    setTimeout(() => {
      if (hint.isConnected) {
        hint.textContent = canRoll ? `Rolled ${lastDice} • Tap` : `Rolled ${lastDice}`;
      }
    }, 760);
  } else {
    hint.textContent = canRoll ? 'Tap Die' : isTurn ? 'Partner Turn' : 'Wait';
  }
  tray.appendChild(hint);

  if (playerIndex === 0) {
    dock.appendChild(avatar);
    dock.appendChild(meta);
    dock.appendChild(tray);
  } else {
    dock.appendChild(tray);
    dock.appendChild(meta);
    dock.appendChild(avatar);
  }

  return dock;
}

export function renderSnakesAndLadders(container, state, currentUserId, sendAction) {
  const moveSeq = state.lastMove && state.lastMove.seq ? state.lastMove.seq : 0;
  const hasNewMove = Boolean(state.lastMove) && moveSeq !== prevSnlMoveSeq;
  prevSnlMoveSeq = moveSeq;

  container.innerHTML = '';

  const banner = document.createElement('div');
  banner.className = 'game-banner';

  const statusText = document.createElement('div');
  statusText.textContent = state.lastEvent || '';
  banner.appendChild(statusText);

  const currentPlayer = state.players[state.turnIndex];
  const isMyTurn = state.status === 'playing' && currentPlayer && currentPlayer.userId === currentUserId;
  const turnBadge = document.createElement('span');
  turnBadge.className = isMyTurn ? 'badge badge-lock locked' : 'badge badge-lock';
  turnBadge.textContent =
    state.status === 'finished'
      ? 'Match Finished'
      : isMyTurn
      ? 'Your Turn: Roll Dice'
      : `${(currentPlayer && currentPlayer.displayName) || 'Partner'}'s Turn`;
  banner.appendChild(turnBadge);
  container.appendChild(banner);
  container.appendChild(renderScoreStrip(state, currentUserId));

  const arena = document.createElement('div');
  arena.className = 'ludo-arena';

  const topRow = document.createElement('div');
  topRow.className = 'ludo-dock-row top';
  topRow.appendChild(
    renderPlayerDock({
      player: state.players[0],
      playerIndex: 0,
      state,
      currentUserId,
      sendAction,
      animateRoll: hasNewMove && state.lastMove.playerIndex === 0
    })
  );
  arena.appendChild(topRow);

  const frame = document.createElement('div');
  frame.className = 'snl-board-frame';

  const board = document.createElement('div');
  board.className = 'snl-board';

  const tileCells = new Map();
  for (let r = 0; r < 10; r++) {
    const rowFromBottom = 9 - r;
    for (let c = 0; c < 10; c++) {
      const offset = rowFromBottom % 2 === 0 ? c : 9 - c;
      const tileNum = rowFromBottom * 10 + offset + 1;

      const cell = document.createElement('div');
      cell.className = `snl-cell tile-tone-${(r + c) % 4}`;
      if (tileNum === 100) cell.classList.add('snl-goal');
      if (tileNum === 1) cell.classList.add('snl-start');
      if (SNL_LADDERS[tileNum]) cell.classList.add('snl-ladder-base');
      if (SNL_SNAKES[tileNum]) cell.classList.add('snl-snake-head');

      const numSpan = document.createElement('span');
      numSpan.className = 'snl-num';
      numSpan.textContent = tileNum === 100 ? '100' : String(tileNum);
      cell.appendChild(numSpan);

      board.appendChild(cell);
      tileCells.set(tileNum, cell);
    }
  }

  board.appendChild(buildBoardOverlaySvg());

  const tokenEls = [];
  const p0Pos = Number((state.players[0] && state.players[0].position) || 0);
  const p1Pos = Number((state.players[1] && state.players[1].position) || 0);
  const sameTile = p0Pos > 0 && p0Pos === p1Pos;

  state.players.forEach((player, pIdx) => {
    const pos = Number(player.position || 0);
    if (pos <= 0) {
      tokenEls.push(null);
      return;
    }
    const cell = tileCells.get(pos);
    if (!cell) {
      tokenEls.push(null);
      return;
    }
    const tok = document.createElement('div');
    tok.className = `snl-token${sameTile ? ` shared idx-${pIdx}` : ''}`;
    tok.title = `${player.displayName} (Tile ${pos})`;
    tok.appendChild(createPinSvg(pIdx === 0 ? 'rose' : 'sky'));
    cell.appendChild(tok);
    tokenEls.push(tok);
  });

  if (hasNewMove && state.lastMove) {
    const movedTok = tokenEls[state.lastMove.playerIndex];
    if (movedTok) {
      animateSnlMove(board, movedTok, state.lastMove);
    }
  }

  frame.appendChild(board);
  arena.appendChild(frame);

  const bottomRow = document.createElement('div');
  bottomRow.className = 'ludo-dock-row bottom';
  bottomRow.appendChild(
    renderPlayerDock({
      player: state.players[1],
      playerIndex: 1,
      state,
      currentUserId,
      sendAction,
      animateRoll: hasNewMove && state.lastMove.playerIndex === 1
    })
  );
  arena.appendChild(bottomRow);

  const matchBoard = renderMatchScoreboard(state, currentUserId);
  if (matchBoard) arena.appendChild(matchBoard);

  const guide = renderGameGuide({ gameType: 'snakes_ladders', players: state.players, currentUserId });
  if (guide) arena.appendChild(guide);

  container.appendChild(arena);
}
