import { renderScoreStrip, renderMatchScoreboard } from './scoreboard.js?v=20261205-2';
import { renderGameGuide } from './gameGuide.js?v=20261205-25';
import { playCardFlipSound, playStarRateSound } from './soundEffects.js?v=20261205-20';

let prevWyrKey = null;

export function renderWouldYouRather(container, state, currentUserId, sendAction) {
  const key = `${state.round}_${state.phase}_${state.chosenOption || ''}`;
  if (state.phase === 'rate' && prevWyrKey !== key) {
    playCardFlipSound();
  }
  prevWyrKey = key;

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
      h.textContent = 'Couple Choices & Agreement History';
      histCard.appendChild(h);

      const list = document.createElement('div');
      list.className = 'stack mt-12';
      for (const item of state.history) {
        const row = document.createElement('div');
        row.className = 'recent-item';
        row.textContent = `R${item.round}: ${item.playerName} picked "${item.chosenText}" • ${item.agreed ? 'Partner Agreed! ♥' : 'Different Pick'} • ${item.stars}★ (+${item.points} pts)`;
        list.appendChild(row);
      }
      histCard.appendChild(list);
      container.appendChild(histCard);
    }

    const guideFin = renderGameGuide({ gameType: 'would_you_rather', players: state.players, currentUserId });
    if (guideFin) container.appendChild(guideFin);
    return;
  }

  const rolesBar = document.createElement('div');
  rolesBar.className = 'role-positions-bar';
  state.players.forEach((p, idx) => {
    const pTurn = idx === state.turnIndex;
    const chip = document.createElement('div');
    chip.className = `role-pos-card${pTurn ? ' spotlight' : ''}`;
    const top = document.createElement('strong');
    top.textContent = `${p.displayName}${p.userId === currentUserId ? ' (You)' : ''}`;
    const sub = document.createElement('span');
    sub.className = 'muted small';
    sub.textContent = pTurn ? 'Spotlight: Picks A or B' : 'Partner: React & Rate 1–5★';
    chip.appendChild(top);
    chip.appendChild(sub);
    rolesBar.appendChild(chip);
  });
  container.appendChild(rolesBar);

  const activePlayer = state.players[state.turnIndex];
  const isMyTurn = activePlayer && activePlayer.userId === currentUserId;
  const pObj = state.prompt || { a: 'Option A', b: 'Option B' };

  const card = document.createElement('div');
  card.className = 'tod-card anim-pop-in';

  const heading = document.createElement('h2');
  heading.textContent =
    state.phase === 'choose'
      ? isMyTurn
        ? 'Would You Rather...'
        : `${(activePlayer && activePlayer.displayName) || 'Partner'} is choosing...`
      : `${(activePlayer && activePlayer.displayName) || 'Partner'} chose Option ${state.chosenOption}!`;
  card.appendChild(heading);

  const optsGrid = document.createElement('div');
  optsGrid.className = 'wyr-options-grid mt-16';

  for (const side of [
    { key: 'A', text: pObj.a, cls: 'wyr-a' },
    { key: 'B', text: pObj.b, cls: 'wyr-b' }
  ]) {
    const optBtn = document.createElement('button');
    optBtn.type = 'button';
    optBtn.className = `wyr-choice-card ${side.cls}${state.chosenOption === side.key ? ' selected' : ''}`;
    const tag = document.createElement('span');
    tag.className = 'wyr-opt-tag';
    tag.textContent = `Option ${side.key}`;
    const txt = document.createElement('span');
    txt.className = 'wyr-opt-text';
    txt.textContent = side.text;
    optBtn.appendChild(tag);
    optBtn.appendChild(txt);
    optBtn.disabled = state.phase !== 'choose' || !isMyTurn;
    optBtn.addEventListener('click', () => {
      playCardFlipSound();
      sendAction({ type: 'choose', option: side.key });
    });
    optsGrid.appendChild(optBtn);
  }
  card.appendChild(optsGrid);

  if (state.phase === 'rate') {
    if (isMyTurn) {
      const wait = document.createElement('p');
      wait.className = 'muted mt-16';
      wait.textContent = 'Waiting for your partner to react (Same or Different) & rate 1–5★!';
      card.appendChild(wait);
    } else {
      const agreeWrap = document.createElement('div');
      agreeWrap.className = 'wyr-rate-box mt-16';

      const agreeLabel = document.createElement('p');
      agreeLabel.className = 'muted small';
      agreeLabel.textContent = '1. Would you pick the SAME option? (+15 bonus pts if Same!)';
      agreeWrap.appendChild(agreeLabel);

      let partnerAgree = true;
      const agreeBtns = document.createElement('div');
      agreeBtns.className = 'call-controls';
      agreeBtns.style.justifyContent = 'center';

      const sameBtn = document.createElement('button');
      sameBtn.type = 'button';
      sameBtn.className = 'btn btn-primary btn-sm';
      sameBtn.textContent = 'Same! ♥ (+15)';
      const diffBtn = document.createElement('button');
      diffBtn.type = 'button';
      diffBtn.className = 'btn btn-outline btn-sm';
      diffBtn.textContent = 'Different! ⚡';

      sameBtn.addEventListener('click', () => {
        partnerAgree = true;
        sameBtn.className = 'btn btn-primary btn-sm';
        diffBtn.className = 'btn btn-outline btn-sm';
      });
      diffBtn.addEventListener('click', () => {
        partnerAgree = false;
        diffBtn.className = 'btn btn-accent btn-sm';
        sameBtn.className = 'btn btn-outline btn-sm';
      });
      agreeBtns.appendChild(sameBtn);
      agreeBtns.appendChild(diffBtn);
      agreeWrap.appendChild(agreeBtns);

      const rateLbl = document.createElement('p');
      rateLbl.className = 'muted small mt-12';
      rateLbl.textContent = `2. Rate ${(activePlayer && activePlayer.displayName) || 'Partner'}'s pick (1–5★):`;
      agreeWrap.appendChild(rateLbl);

      const rateRow = document.createElement('div');
      rateRow.className = 'rating-row';
      for (let s = 1; s <= 5; s++) {
        const rBtn = document.createElement('button');
        rBtn.type = 'button';
        rBtn.className = s >= 4 ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm';
        rBtn.textContent = `${s}★ (+${s * 20})`;
        rBtn.addEventListener('click', () => {
          playStarRateSound(s);
          sendAction({ type: 'rate', agree: partnerAgree, stars: s });
        });
        rateRow.appendChild(rBtn);
      }
      agreeWrap.appendChild(rateRow);
      card.appendChild(agreeWrap);
    }
  }

  container.appendChild(card);

  const guide = renderGameGuide({ gameType: 'would_you_rather', players: state.players, currentUserId });
  if (guide) container.appendChild(guide);
}
