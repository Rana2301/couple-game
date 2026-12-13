import { renderScoreStrip, renderMatchScoreboard } from './scoreboard.js?v=20261205-2';
import { renderGameGuide } from './gameGuide.js?v=20261205-25';
import { playCardFlipSound, playBonusSixChime } from './soundEffects.js?v=20261205-20';

const PAIR_DISPLAY = {
  heart: { glyph: '♥', label: 'Heart', color: '#E07A5F' },
  crown: { glyph: '♛', label: 'Crown', color: '#C88A36' },
  ring: { glyph: '◈', label: 'Gem', color: '#5E8B63' },
  coffee: { glyph: '☕', label: 'Coffee', color: '#7A5C43' },
  moon: { glyph: '☾', label: 'Moon', color: '#6B705C' },
  rainbow: { glyph: '✿', label: 'Bloom', color: '#4D6E51' },
  rose: { glyph: '❀', label: 'Rose', color: '#B56576' },
  sparkle: { glyph: '✦', label: 'Spark', color: '#D97742' }
};

let prevRevealSeq = -1;
let prevFirstPick = null;
let mismatchHoldTimer = null;

export function renderMemoryMatch(container, state, currentUserId, sendAction) {
  const rev = state.lastReveal;
  const revSeq = rev && rev.seq ? rev.seq : 0;
  const hasNewReveal = rev && revSeq !== prevRevealSeq;
  if (hasNewReveal) {
    prevRevealSeq = revSeq;
    if (rev.matched) {
      playBonusSixChime();
    } else {
      playCardFlipSound();
    }
  } else if (state.firstPick !== null && state.firstPick !== prevFirstPick) {
    playCardFlipSound();
  }
  prevFirstPick = state.firstPick;

  container.innerHTML = '';

  const banner = document.createElement('div');
  banner.className = 'game-banner';

  const statusText = document.createElement('div');
  statusText.textContent = state.lastEvent || '';
  banner.appendChild(statusText);

  const p0 = state.players[0];
  const p1 = state.players[1];
  const scorePill = document.createElement('span');
  scorePill.className = 'player-pill';
  scorePill.textContent = `Pairs: ${p0 ? p0.pairs : 0} – ${p1 ? p1.pairs : 0} (of 8)`;
  banner.appendChild(scorePill);
  container.appendChild(banner);
  container.appendChild(renderScoreStrip(state, currentUserId));

  const rolesBar = document.createElement('div');
  rolesBar.className = 'role-positions-bar';
  state.players.forEach((p, idx) => {
    const isTurn = state.status === 'playing' && state.turnIndex === idx;
    const chip = document.createElement('div');
    chip.className = `role-pos-card${isTurn ? ' spotlight' : ''}`;
    const top = document.createElement('strong');
    top.textContent = `${idx === 0 ? 'Rose' : 'Sky Blue'}: ${p.displayName}${p.userId === currentUserId ? ' (You)' : ''}`;
    const sub = document.createElement('span');
    sub.className = 'muted small';
    sub.textContent = `${p.pairs} pair${p.pairs === 1 ? '' : 's'} found • ${isTurn ? 'Active Turn' : 'Waiting'}`;
    chip.appendChild(top);
    chip.appendChild(sub);
    rolesBar.appendChild(chip);
  });
  container.appendChild(rolesBar);

  const isMyTurn =
    state.status === 'playing' &&
    state.players[state.turnIndex] &&
    state.players[state.turnIndex].userId === currentUserId;

  const grid = document.createElement('div');
  grid.className = 'memory-grid';

  const showMismatchIdx = new Set();
  if (hasNewReveal && !rev.matched && state.firstPick === null) {
    showMismatchIdx.add(rev.idx1);
    showMismatchIdx.add(rev.idx2);
  }

  const cardButtons = [];
  (state.cards || []).forEach((card, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    const isMatched = card.matchedBy !== null;
    const isFirst = state.firstPick === idx;
    const isTempOpen = showMismatchIdx.has(idx);
    const isOpen = isMatched || isFirst || isTempOpen;

    btn.className = 'memory-card';
    if (isMatched) {
      btn.classList.add('matched', card.matchedBy === 0 ? 'owner-rose' : 'owner-sky');
    } else if (isOpen) {
      btn.classList.add('flipped');
      if (isTempOpen) btn.classList.add('temp-open');
    }

    const meta = PAIR_DISPLAY[card.pair] || { glyph: '★', label: card.pair, color: '#e85d75' };
    if (isOpen) {
      const icon = document.createElement('span');
      icon.className = 'memory-glyph';
      icon.style.color = meta.color;
      icon.textContent = meta.glyph;
      const lbl = document.createElement('span');
      lbl.className = 'memory-label';
      lbl.textContent = meta.label;
      btn.appendChild(icon);
      btn.appendChild(lbl);
    } else {
      const qMark = document.createElement('span');
      qMark.className = 'memory-back-mark';
      qMark.textContent = '♥';
      btn.appendChild(qMark);
    }

    btn.disabled = !isMyTurn || isMatched || isFirst || isTempOpen;
    btn.addEventListener('click', () => sendAction({ type: 'flip', index: idx }));
    grid.appendChild(btn);
    cardButtons.push({ btn, idx, isTempOpen });
  });

  if (showMismatchIdx.size > 0) {
    if (mismatchHoldTimer) clearTimeout(mismatchHoldTimer);
    mismatchHoldTimer = setTimeout(() => {
      mismatchHoldTimer = null;
      for (const entry of cardButtons) {
        if (entry.isTempOpen && entry.btn.isConnected) {
          entry.btn.classList.remove('flipped', 'temp-open');
          entry.btn.innerHTML = '';
          const qMark = document.createElement('span');
          qMark.className = 'memory-back-mark';
          qMark.textContent = '♥';
          entry.btn.appendChild(qMark);
          if (isMyTurn) entry.btn.disabled = false;
        }
      }
    }, 950);
  }

  container.appendChild(grid);

  const matchBoard = renderMatchScoreboard(state, currentUserId);
  if (matchBoard) container.appendChild(matchBoard);

  const guide = renderGameGuide({ gameType: 'memory_match', players: state.players, currentUserId });
  if (guide) container.appendChild(guide);
}
