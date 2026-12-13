import { renderScoreStrip, renderMatchScoreboard } from './scoreboard.js?v=20261205-2';
import { renderGameGuide } from './gameGuide.js?v=20261205-20';
import { playQuizPickSound, playStarRateSound } from './soundEffects.js?v=20261205-20';

export function renderQuiz(container, state, currentUserId, sendAction) {
  container.innerHTML = '';

  const banner = document.createElement('div');
  banner.className = 'game-banner';

  const left = document.createElement('div');
  left.textContent = state.lastEvent || '';
  banner.appendChild(left);

  const score = document.createElement('div');
  score.className = 'player-pill';
  score.textContent = `Round ${Math.min(state.roundIndex + 1, state.totalRounds)}/${state.totalRounds} • Sync: ${state.syncPercent}%`;
  banner.appendChild(score);
  container.appendChild(banner);
  container.appendChild(renderScoreStrip(state, currentUserId));

  if (state.phase === 'finished') {
    const matchBoard = renderMatchScoreboard(state, currentUserId);
    if (matchBoard) container.appendChild(matchBoard);

    const fin = document.createElement('div');
    fin.className = 'tod-card mt-16';

    const title = document.createElement('h2');
    title.textContent = `Couple Compatibility: ${state.syncPercent}%`;
    fin.appendChild(title);

    const desc = document.createElement('p');
    desc.className = 'muted';
    desc.textContent =
      state.syncPercent >= 80
        ? 'Certified Soulmates! You read each other like an open book.'
        : state.syncPercent >= 50
        ? 'Sweet Chemistry! A few fun surprises left to learn about each other.'
        : 'Opposites Attract! Perfect excuse for a cozy Q&A date on video call.';
    fin.appendChild(desc);

    const list = document.createElement('div');
    list.className = 'stack mt-16';
    for (const item of state.history) {
      const row = document.createElement('div');
      row.className = 'recent-item';
      row.textContent = `R${item.round}: ${item.question} — ${item.subjectName}: "${item.options[item.subjectPick]}" | ${item.guesserName}: "${item.options[item.guesserPick]}" ${item.matched ? '✓ Match (+25 pts)' : '✗ Miss'}`;
      list.appendChild(row);
    }
    fin.appendChild(list);
    container.appendChild(fin);
    return;
  }

  const q = state.currentQuestion;
  if (!q) return;

  const isSubject = state.subjectUserId === currentUserId;
  const myPick = state.picks[currentUserId];
  const lockedMap = state.lockedUsers || {};

  const rolesRow = document.createElement('div');
  rolesRow.className = 'role-positions-bar';
  for (const p of state.players || []) {
    const pIsSubject = p.userId === state.subjectUserId;
    const isLocked = Boolean(lockedMap[p.userId]);
    const chip = document.createElement('div');
    chip.className = `role-pos-card${pIsSubject ? ' spotlight' : ''}`;
    const top = document.createElement('strong');
    top.textContent = `${p.displayName}${p.userId === currentUserId ? ' (You)' : ''}`;
    const sub = document.createElement('span');
    sub.className = 'muted small';
    sub.textContent = `${pIsSubject ? 'Hot Seat (Answers)' : 'Guesser (Predicts)'} • ${isLocked ? 'Locked ✓' : 'Choosing...'}`;
    chip.appendChild(top);
    chip.appendChild(sub);
    rolesRow.appendChild(chip);
  }

  const card = document.createElement('div');
  card.className = 'stack anim-pop-in';
  card.appendChild(rolesRow);

  const rolePill = document.createElement('span');
  rolePill.className = 'badge badge-lock locked';
  rolePill.style.alignSelf = 'flex-start';
  rolePill.textContent = isSubject
    ? `${q.category} • Your Hot Seat: Answer truthfully (hidden from partner)`
    : `${q.category} • Guess Your Partner's Choice! (+25 pts if matched)`;
  card.appendChild(rolePill);

  const promptEl = document.createElement('h2');
  promptEl.textContent = q.prompt;
  card.appendChild(promptEl);

  const optionsGrid = document.createElement('div');
  optionsGrid.className = 'quiz-options';

  q.options.forEach((optText, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'quiz-option';
    if (myPick === idx) btn.classList.add('selected');
    btn.textContent = optText;
    btn.disabled = state.phase !== 'answering';
    btn.addEventListener('click', () => {
      playQuizPickSound();
      sendAction({ type: 'pick', optionIndex: idx });
    });
    optionsGrid.appendChild(btn);
  });
  card.appendChild(optionsGrid);

  if (state.phase === 'reveal') {
    const latest = state.history[state.history.length - 1];
    const partner = (state.players || []).find((p) => p.userId !== currentUserId);
    const myRatingGiven = (state.roundRatings && state.roundRatings[currentUserId]) || 0;

    const revealBox = document.createElement('div');
    revealBox.className = 'tod-card mt-16 anim-pop-in';

    const h3 = document.createElement('h3');
    h3.textContent = latest.matched ? 'Exact Couple Match! (+25 pts) ♥' : 'Different Wavelengths!';
    revealBox.appendChild(h3);

    const detail = document.createElement('p');
    detail.textContent = `${latest.subjectName} answered: "${latest.options[latest.subjectPick]}" • ${latest.guesserName} guessed: "${latest.options[latest.guesserPick]}"`;
    revealBox.appendChild(detail);

    const rateLabel = document.createElement('div');
    rateLabel.className = 'muted small mt-12';
    const pName = (partner && partner.displayName) || 'partner';
    rateLabel.textContent = myRatingGiven
      ? `You rated ${pName}'s answer ${myRatingGiven}★ (+${myRatingGiven * 10} pts)`
      : `Rate ${pName}'s answer (+10 pts per star):`;
    revealBox.appendChild(rateLabel);

    const rateRow = document.createElement('div');
    rateRow.className = 'rating-row';
    for (let s = 1; s <= 5; s++) {
      const rBtn = document.createElement('button');
      rBtn.type = 'button';
      rBtn.className = `btn btn-sm ${myRatingGiven === s ? 'btn-primary' : 'btn-outline'}`;
      rBtn.textContent = `${s}★`;
      rBtn.disabled = Boolean(myRatingGiven);
      rBtn.addEventListener('click', () => {
        playStarRateSound(s);
        sendAction({ type: 'rate', stars: s });
      });
      rateRow.appendChild(rBtn);
    }
    revealBox.appendChild(rateRow);

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'btn btn-primary mt-12';
    nextBtn.textContent = state.roundIndex + 1 >= state.totalRounds ? 'See Final Score & Compatibility' : 'Next Question';
    nextBtn.addEventListener('click', () => sendAction({ type: 'nextRound' }));
    revealBox.appendChild(nextBtn);

    card.appendChild(revealBox);
  }

  container.appendChild(card);

  const guide = renderGameGuide({ gameType: 'quiz', players: state.players, currentUserId });
  if (guide) container.appendChild(guide);
}
