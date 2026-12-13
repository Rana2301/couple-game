import { renderScoreStrip, renderMatchScoreboard } from './scoreboard.js?v=20261205-2';
import { create3dDiceWidget } from './dice3d.js?v=20261205-20';
import { renderGameGuide } from './gameGuide.js?v=20261205-20';
import { playPinHopSequence, playPinCaptureSound, playLadderClimbSound } from './soundEffects.js?v=20261205-20';

const OUTER_TRACK = [
  // 0..4 (Rose start at [6,1])
  [6, 1], [6, 2], [6, 3], [6, 4], [6, 5],
  // 5..10
  [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
  // 11
  [0, 7],
  // 12..17
  [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
  // 18..23
  [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14],
  // 24
  [7, 14],
  // 25..30 (Player 1 start at 26 -> [8,13])
  [8, 14], [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
  // 31..36
  [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8],
  // 37
  [14, 7],
  // 38..43
  [14, 6], [13, 6], [12, 6], [11, 6], [10, 6], [9, 6],
  // 44..49
  [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  // 50..51
  [7, 0], [6, 0]
];

const SAFE_TILES = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

const HOME_COLUMNS = [
  [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]], // Player 0 (Rose)
  [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]] // Player 1 (Sky)
];

const YARD_SLOTS = [
  [[1, 1], [1, 4], [4, 1], [4, 4]], // Player 0 yard pads
  [[10, 10], [10, 13], [13, 10], [13, 13]] // Player 1 yard pads
];

const EXTRA_YARD_PADS = [
  [1, 10], [1, 13], [4, 10], [4, 13], // Top-Right decorative yard
  [10, 1], [10, 4], [13, 1], [13, 4]  // Bottom-Left decorative yard
];

// Module-level snapshot for snappy dice-stop & tile-by-tile pin animations
let prevLudoSnap = null;

function getTokenCoord(playerIdx, tokenIdx, progress) {
  if (progress === -1) return YARD_SLOTS[playerIdx][tokenIdx];
  if (progress >= 0 && progress <= 50) {
    const start = playerIdx === 0 ? 0 : 26;
    return OUTER_TRACK[(start + progress) % 52];
  }
  if (progress >= 51 && progress <= 55) {
    return HOME_COLUMNS[playerIdx][progress - 51];
  }
  return playerIdx === 0 ? [7, 6] : [7, 8];
}

function buildHopCoords(playerIdx, tokenIdx, fromPos, toPos) {
  const coords = [];
  if (fromPos === -1) {
    coords.push(YARD_SLOTS[playerIdx][tokenIdx]);
    coords.push(getTokenCoord(playerIdx, tokenIdx, toPos));
    return coords;
  }
  for (let p = fromPos; p <= toPos; p++) {
    coords.push(getTokenCoord(playerIdx, tokenIdx, p));
  }
  return coords;
}

function createPinTokenSvg(colorName) {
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

function spawnImpactBurst(board, row, col, kind = 'home') {
  const burst = document.createElement('div');
  burst.className = `ludo-impact-ring ${kind}`;
  burst.style.left = `${((col + 0.5) / 15) * 100}%`;
  burst.style.top = `${((row + 0.5) / 15) * 100}%`;
  board.appendChild(burst);
  setTimeout(() => burst.remove(), 520);
}

function animateTokenHops(board, targetBtn, color, coords, { burstKind = null } = {}) {
  if (!coords || coords.length < 2 || typeof targetBtn.animate !== 'function') return;
  targetBtn.style.opacity = '0';

  const ghost = document.createElement('div');
  ghost.className = 'ludo-hop-ghost';
  ghost.appendChild(createPinTokenSvg(color));
  board.appendChild(ghost);

  const stepMs = Math.min(68, Math.max(44, Math.floor(340 / (coords.length - 1))));
  const totalMs = stepMs * (coords.length - 1);
  const keyframes = [];

  for (let i = 0; i < coords.length - 1; i++) {
    const [r1, c1] = coords[i];
    const [r2, c2] = coords[i + 1];
    const x1 = ((c1 + 0.5) / 15) * 100;
    const y1 = ((r1 + 0.5) / 15) * 100;
    const x2 = ((c2 + 0.5) / 15) * 100;
    const y2 = ((r2 + 0.5) / 15) * 100;
    const xm = (x1 + x2) / 2;
    const ym = (y1 + y2) / 2;

    keyframes.push({
      left: `${x1}%`,
      top: `${y1}%`,
      transform: 'translate(-50%, -56%) scale(1)',
      offset: i / (coords.length - 1)
    });
    keyframes.push({
      left: `${xm}%`,
      top: `${ym}%`,
      transform: 'translate(-50%, -88%) scale(1.22)',
      offset: (i + 0.5) / (coords.length - 1)
    });
  }

  const [lastR, lastC] = coords[coords.length - 1];
  keyframes.push({
    left: `${((lastC + 0.5) / 15) * 100}%`,
    top: `${((lastR + 0.5) / 15) * 100}%`,
    transform: 'translate(-50%, -56%) scale(1)',
    offset: 1
  });

  const anim = ghost.animate(keyframes, {
    duration: totalMs,
    easing: 'linear',
    fill: 'forwards'
  });
  playPinHopSequence(coords.length - 1, 0, stepMs);

  anim.onfinish = () => {
    ghost.remove();
    if (targetBtn.isConnected) {
      targetBtn.style.opacity = '1';
      targetBtn.classList.add('pin-land');
      setTimeout(() => targetBtn.classList.remove('pin-land'), 260);
    }
    if (burstKind && board.isConnected) {
      spawnImpactBurst(board, lastR, lastC, burstKind);
      if (burstKind === 'capture') playPinCaptureSound();
      else if (burstKind === 'home') playLadderClimbSound();
    }
  };
}

function renderPlayerDock({
  player,
  playerIndex,
  state,
  currentUserId,
  sendAction,
  animateRoll
}) {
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

  const subRow = document.createElement('div');
  subRow.className = 'ludo-dock-sub';
  const homeCount = ((player && player.tokens) || []).filter((t) => t === 56).length;
  subRow.textContent = `${homeCount}/4 Home • ${Number((player && player.score) || 0)} pts`;
  meta.appendChild(subRow);

  const pipsRow = document.createElement('div');
  pipsRow.className = 'ludo-home-dots';
  for (let i = 0; i < 4; i++) {
    const dot = document.createElement('span');
    dot.className = i < homeCount ? `ludo-home-dot filled ${themeClass}` : 'ludo-home-dot';
    pipsRow.appendChild(dot);
  }
  meta.appendChild(pipsRow);

  const tray = document.createElement('div');
  tray.className = 'ludo-dice-tray';
  const canRoll = isTurn && isMe && state.phase === 'roll';
  const showFace = (animateRoll || isTurn) && state.dice ? state.dice : isTurn ? 6 : 1;
  const diceEl = create3dDiceWidget({
    dockKey: `ludo-${playerIndex}`,
    faceValue: showFace,
    canRoll,
    animateRoll: Boolean(animateRoll && state.dice),
    isBonusSix: Boolean(isTurn && state.dice === 6),
    theme: playerIndex === 0 ? 'rose' : 'sky',
    onRoll: () => sendAction({ type: 'roll' })
  });
  tray.appendChild(diceEl);

  const trayHint = document.createElement('span');
  trayHint.className = 'ludo-tray-hint';
  if (animateRoll && state.dice) {
    trayHint.textContent = 'Rolling...';
    setTimeout(() => {
      if (trayHint.isConnected) {
        trayHint.textContent =
          state.phase === 'move' && isMe ? `Rolled ${state.dice} • Pick Pin` : `Rolled ${state.dice}`;
      }
    }, 760);
  } else {
    trayHint.textContent = canRoll
      ? 'Tap Die'
      : isTurn && state.phase === 'move'
      ? isMe
        ? `Rolled ${state.dice} • Pick Pin`
        : `Rolled ${state.dice}`
      : isTurn
      ? 'Partner Turn'
      : 'Wait';
  }
  tray.appendChild(trayHint);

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

export function renderLudo(container, state, currentUserId, sendAction) {
  const snapTokens = (state.players || []).map((p) => [...(p.tokens || [])]);
  const eventChanged = prevLudoSnap && prevLudoSnap.lastEvent !== state.lastEvent;
  const diceJustRolled =
    Boolean(state.dice) &&
    Boolean(prevLudoSnap) &&
    eventChanged &&
    (state.phase === 'move' || /no moves|three 6s/i.test(state.lastEvent || ''));

  const rollerIndex =
    state.phase === 'move'
      ? state.turnIndex
      : /no moves|three 6s/i.test(state.lastEvent || '')
      ? 1 - state.turnIndex
      : -1;

  // Detect any pin movement or capture from previous render
  const movedPins = [];
  let capturedAt = null;
  if (prevLudoSnap && prevLudoSnap.tokens.length === snapTokens.length) {
    for (let pIdx = 0; pIdx < snapTokens.length; pIdx++) {
      for (let tIdx = 0; tIdx < snapTokens[pIdx].length; tIdx++) {
        const oldPos = prevLudoSnap.tokens[pIdx][tIdx];
        const newPos = snapTokens[pIdx][tIdx];
        if (oldPos !== newPos) {
          if (newPos > oldPos) {
            movedPins.push({ pIdx, tIdx, oldPos, newPos });
          } else if (newPos === -1 && oldPos >= 0) {
            capturedAt = getTokenCoord(pIdx, tIdx, oldPos);
          }
        }
      }
    }
  }
  prevLudoSnap = { tokens: snapTokens, dice: state.dice, lastEvent: state.lastEvent };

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
      ? state.phase === 'roll'
        ? 'Your Turn: Roll Dice'
        : 'Your Turn: Move Pin'
      : `${(currentPlayer && currentPlayer.displayName) || 'Partner'}'s Turn`;
  banner.appendChild(turnBadge);
  container.appendChild(banner);
  container.appendChild(renderScoreStrip(state, currentUserId));

  const wrap = document.createElement('div');
  wrap.className = 'ludo-arena';

  const topRow = document.createElement('div');
  topRow.className = 'ludo-dock-row top';
  topRow.appendChild(
    renderPlayerDock({
      player: state.players[0],
      playerIndex: 0,
      state,
      currentUserId,
      sendAction,
      animateRoll: diceJustRolled && rollerIndex === 0
    })
  );
  wrap.appendChild(topRow);

  const boardFrame = document.createElement('div');
  boardFrame.className = 'ludo-board-frame';

  const board = document.createElement('div');
  board.className = 'ludo-board';

  const cellMap = new Map();
  const trackIndexByKey = new Map();
  OUTER_TRACK.forEach(([r, c], idx) => trackIndexByKey.set(`${r},${c}`, idx));

  const roseHomeKeys = new Set(HOME_COLUMNS[0].map(([r, c]) => `${r},${c}`));
  const skyHomeKeys = new Set(HOME_COLUMNS[1].map(([r, c]) => `${r},${c}`));
  const rosePadKeys = new Set(YARD_SLOTS[0].map(([r, c]) => `${r},${c}`));
  const skyPadKeys = new Set(YARD_SLOTS[1].map(([r, c]) => `${r},${c}`));
  const extraPadKeys = new Set(EXTRA_YARD_PADS.map(([r, c]) => `${r},${c}`));

  for (let r = 0; r < 15; r++) {
    for (let c = 0; c < 15; c++) {
      const cell = document.createElement('div');
      cell.className = 'ludo-cell';
      const key = `${r},${c}`;

      const inTopLeft = r < 6 && c < 6;
      const inTopRight = r < 6 && c > 8;
      const inBottomLeft = r > 8 && c < 6;
      const inBottomRight = r > 8 && c > 8;

      if (inTopLeft) {
        const inner = r >= 1 && r <= 4 && c >= 1 && c <= 4;
        cell.classList.add(inner ? 'yard-inner' : 'yard-rose');
        if (rosePadKeys.has(key)) cell.classList.add('yard-pad', 'pad-rose');
      } else if (inBottomRight) {
        const inner = r >= 10 && r <= 13 && c >= 10 && c <= 13;
        cell.classList.add(inner ? 'yard-inner' : 'yard-sky');
        if (skyPadKeys.has(key)) cell.classList.add('yard-pad', 'pad-sky');
      } else if (inTopRight) {
        const inner = r >= 1 && r <= 4 && c >= 10 && c <= 13;
        cell.classList.add(inner ? 'yard-inner' : 'yard-gold');
        if (extraPadKeys.has(key)) cell.classList.add('yard-pad', 'pad-gold');
      } else if (inBottomLeft) {
        const inner = r >= 10 && r <= 13 && c >= 1 && c <= 4;
        cell.classList.add(inner ? 'yard-inner' : 'yard-sage');
        if (extraPadKeys.has(key)) cell.classList.add('yard-pad', 'pad-sage');
      } else if (r >= 6 && r <= 8 && c >= 6 && c <= 8) {
        cell.classList.add('center-home', `ch-${r}-${c}`);
        if (r === 7 && c === 7) cell.textContent = '♥';
      } else if (roseHomeKeys.has(key)) {
        cell.classList.add('home-rose');
      } else if (skyHomeKeys.has(key)) {
        cell.classList.add('home-sky');
      }

      if (r === 6 && c === 1) cell.classList.add('start-rose');
      if (r === 8 && c === 13) cell.classList.add('start-sky');

      const tIdx = trackIndexByKey.get(key);
      if (tIdx !== undefined && SAFE_TILES.has(tIdx) && tIdx !== 0 && tIdx !== 26) {
        cell.classList.add('safe-star');
      }

      board.appendChild(cell);
      cellMap.set(key, cell);
    }
  }

  const tokenButtons = new Map();
  state.players.forEach((player, pIdx) => {
    player.tokens.forEach((progress, tIdx) => {
      const [r, c] = getTokenCoord(pIdx, tIdx, progress);
      const cell = cellMap.get(`${r},${c}`);
      if (!cell) return;

      const tokenBtn = document.createElement('button');
      tokenBtn.type = 'button';
      tokenBtn.className = `ludo-token ${player.color}`;
      tokenBtn.title = `${player.displayName} Pin ${tIdx + 1}`;
      tokenBtn.appendChild(createPinTokenSvg(player.color));

      const canMove =
        isMyTurn &&
        state.phase === 'move' &&
        pIdx === state.turnIndex &&
        state.validTokenIndices.includes(tIdx);

      if (canMove) {
        tokenBtn.classList.add('selectable');
        tokenBtn.addEventListener('click', () => sendAction({ type: 'move', tokenIndex: tIdx }));
      }

      cell.appendChild(tokenBtn);
      tokenButtons.set(`${pIdx}-${tIdx}`, tokenBtn);
    });
  });

  // Trigger hop animations for any newly moved pins
  for (const mv of movedPins) {
    const targetBtn = tokenButtons.get(`${mv.pIdx}-${mv.tIdx}`);
    const player = state.players[mv.pIdx];
    if (!targetBtn || !player) continue;
    const coords = buildHopCoords(mv.pIdx, mv.tIdx, mv.oldPos, mv.newPos);
    const burstKind = capturedAt ? 'capture' : mv.newPos === 56 ? 'home' : null;
    animateTokenHops(board, targetBtn, player.color, coords, { burstKind });
  }
  if (capturedAt && movedPins.length === 0) {
    spawnImpactBurst(board, capturedAt[0], capturedAt[1], 'capture');
  }

  boardFrame.appendChild(board);
  wrap.appendChild(boardFrame);

  const bottomRow = document.createElement('div');
  bottomRow.className = 'ludo-dock-row bottom';
  bottomRow.appendChild(
    renderPlayerDock({
      player: state.players[1],
      playerIndex: 1,
      state,
      currentUserId,
      sendAction,
      animateRoll: diceJustRolled && rollerIndex === 1
    })
  );
  wrap.appendChild(bottomRow);

  const matchBoard = renderMatchScoreboard(state, currentUserId);
  if (matchBoard) wrap.appendChild(matchBoard);

  const guide = renderGameGuide({ gameType: 'ludo', players: state.players, currentUserId });
  if (guide) wrap.appendChild(guide);

  container.appendChild(wrap);
}
