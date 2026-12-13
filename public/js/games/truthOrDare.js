import { renderScoreStrip, renderMatchScoreboard } from './scoreboard.js?v=20261205-2';
import { renderGameGuide } from './gameGuide.js?v=20261205-20';
import { playCardFlipSound, playStarRateSound } from './soundEffects.js?v=20261205-20';

let prevTodPhaseKey = null;

export function renderTruthOrDare(container, state, currentUserId, sendAction) {
  const phaseKey = `${state.round}_${state.phase}_${state.activeChoice || ''}`;
  if (state.phase === 'perform' && prevTodPhaseKey !== phaseKey) {
    playCardFlipSound();
  }
  prevTodPhaseKey = phaseKey;

  container.innerHTML = '';

  const banner = document.createElement('div');
  banner.className = 'game-banner';

  const statusText = document.createElement('div');
  statusText.textContent = state.lastEvent || '';
  banner.appendChild(statusText);

  const roundPill = document.createElement('span');
  roundPill.className = 'player-pill';
  roundPill.textContent = `Round ${state.round}/${state.maxRounds}`;
  banner.appendChild(roundPill);
  container.appendChild(banner);
  container.appendChild(renderScoreStrip(state, currentUserId));

  if (state.phase === 'finished') {
    const matchBoard = renderMatchScoreboard(state, currentUserId);
    if (matchBoard) container.appendChild(matchBoard);

    if (Array.isArray(state.history) && state.history.length > 0) {
      const histCard = document.createElement('div');
      histCard.className = 'tod-card mt-16';
      const h = document.createElement('h3');
      h.textContent = 'Round-by-Round Partner Ratings';
      histCard.appendChild(h);

      const list = document.createElement('div');
      list.className = 'stack mt-12';
      for (const item of state.history) {
        const row = document.createElement('div');
        row.className = 'recent-item';
        row.textContent = `R${item.round} (${item.playerName} • ${String(item.choice || '').toUpperCase()}): ${item.stars}★ (+${item.points} pts) — ${item.prompt}`;
        list.appendChild(row);
      }
      histCard.appendChild(list);
      container.appendChild(histCard);
    }
    return;
  }

  const card = document.createElement('div');
  card.className = state.phase === 'perform' ? 'tod-card anim-card-flip' : 'tod-card anim-pop-in';

  const activePlayer = state.players[state.turnIndex];
  const isMyTurn = activePlayer && activePlayer.userId === currentUserId;

  if (state.phase === 'choose') {
    const h = document.createElement('h2');
    h.textContent = isMyTurn ? 'Your Turn! Truth or Dare?' : `Waiting for ${(activePlayer && activePlayer.displayName) || 'Partner'} to choose...`;
    card.appendChild(h);

    const row = document.createElement('div');
    row.className = 'call-controls';
    row.style.justifyContent = 'center';

    const tBtn = document.createElement('button');
    tBtn.type = 'button';
    tBtn.className = 'btn btn-accent';
    tBtn.textContent = 'Pick TRUTH';
    tBtn.disabled = !isMyTurn;
    tBtn.addEventListener('click', () => {
      playCardFlipSound();
      sendAction({ type: 'choose', choice: 'truth' });
    });

    const dBtn = document.createElement('button');
    dBtn.type = 'button';
    dBtn.className = 'btn btn-primary';
    dBtn.textContent = 'Pick DARE';
    dBtn.disabled = !isMyTurn;
    dBtn.addEventListener('click', () => {
      playCardFlipSound();
      sendAction({ type: 'choose', choice: 'dare' });
    });

    row.appendChild(tBtn);
    row.appendChild(dBtn);
    card.appendChild(row);
  } else if (state.phase === 'perform') {
    const pill = document.createElement('span');
    pill.className = 'badge badge-lock locked';
    pill.textContent = `${String(state.activeChoice || '').toUpperCase()} for ${(activePlayer && activePlayer.displayName) || 'Partner'}`;
    card.appendChild(pill);

    const prompt = document.createElement('h2');
    prompt.className = 'mt-16';
    prompt.textContent = state.activePrompt || '';
    card.appendChild(prompt);

    if (isMyTurn) {
      const waitNote = document.createElement('p');
      waitNote.className = 'muted mt-16';
      waitNote.textContent = 'Answer or perform live for your partner — waiting for their 1–5★ rating to score & advance!';
      card.appendChild(waitNote);
    } else {
      const ratePrompt = document.createElement('p');
      ratePrompt.className = 'muted mt-16';
      ratePrompt.textContent = `Rate ${(activePlayer && activePlayer.displayName) || 'Partner'}'s answer (+20 pts per star):`;
      card.appendChild(ratePrompt);

      const rateRow = document.createElement('div');
      rateRow.className = 'rating-row';
      for (let s = 1; s <= 5; s++) {
        const rBtn = document.createElement('button');
        rBtn.type = 'button';
        rBtn.className = s >= 4 ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm';
        rBtn.textContent = `${s}★ (+${s * 20})`;
        rBtn.addEventListener('click', () => {
          playStarRateSound(s);
          sendAction({ type: 'rate', stars: s });
        });
        rateRow.appendChild(rBtn);
      }
      card.appendChild(rateRow);
    }
  }

  const rolesRow = document.createElement('div');
  rolesRow.className = 'role-positions-bar';
  state.players.forEach((p, idx) => {
    const pTurn = idx === state.turnIndex;
    const chip = document.createElement('div');
    chip.className = `role-pos-card${pTurn ? ' spotlight' : ''}`;
    const top = document.createElement('strong');
    top.textContent = `${p.displayName}${p.userId === currentUserId ? ' (You)' : ''}`;
    const sub = document.createElement('span');
    sub.className = 'muted small';
    sub.textContent = pTurn ? 'Spotlight: Performs Truth/Dare' : 'Judge: Rates 1–5★';
    chip.appendChild(top);
    chip.appendChild(sub);
    rolesRow.appendChild(chip);
  });
  container.appendChild(rolesRow);
  container.appendChild(card);

  const guide = renderGameGuide({ gameType: 'truth_dare', players: state.players, currentUserId });
  if (guide) container.appendChild(guide);
}
