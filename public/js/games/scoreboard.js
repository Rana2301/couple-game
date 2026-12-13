export function renderScoreStrip(state, currentUserId) {
  const wrap = document.createElement('div');
  wrap.className = 'score-strip';

  const isPartnerRated =
    state.scoringMode === 'partner_rating' ||
    state.gameType === 'quiz' ||
    state.gameType === 'truth_dare' ||
    state.gameType === 'would_you_rather';
  const modeBadge = document.createElement('span');
  modeBadge.className = isPartnerRated ? 'badge badge-lock locked' : 'badge badge-lock';
  modeBadge.textContent = isPartnerRated ? 'Partner Answer Rating (1–5★)' : 'Win / Loss Scoring (+100 / 0)';
  wrap.appendChild(modeBadge);

  const playersWrap = document.createElement('div');
  playersWrap.className = 'room-players';
  for (const p of state.players || []) {
    const pill = document.createElement('span');
    pill.className = 'player-pill';
    const youTag = p.userId === currentUserId ? ' (You)' : '';
    const pts = Number(p.score || 0);
    if (isPartnerRated) {
      const ratingPart = p.ratingCount > 0 ? ` • ${p.avgRating}★` : '';
      pill.textContent = `${p.displayName}${youTag}: ${pts} pts${ratingPart}`;
    } else {
      const resultTag =
        state.status === 'finished'
          ? state.winnerId === p.userId
            ? ' • WIN'
            : state.isDraw
            ? ' • DRAW'
            : ' • LOSS'
          : '';
      pill.textContent = `${p.displayName}${youTag}: ${pts} pts${resultTag}`;
    }
    playersWrap.appendChild(pill);
  }
  wrap.appendChild(playersWrap);
  return wrap;
}

export function renderMatchScoreboard(state, currentUserId) {
  if (!state.matchResult) return null;
  const mr = state.matchResult;
  const card = document.createElement('div');
  card.className = 'tod-card match-scoreboard mt-16';

  const entries = Object.values(mr.scores || {});
  const winnerEntry = entries.find((e) => e.userId === mr.winnerId);

  const title = document.createElement('h2');
  if (mr.isDraw) {
    title.textContent = mr.scoringMode === 'win_loss' ? "It's a Draw! (+50 pts each)" : 'Couple Tie!';
  } else if (mr.winnerId === currentUserId) {
    title.textContent = 'You Won the Game!';
  } else if (winnerEntry) {
    title.textContent = `${winnerEntry.displayName} Won the Game!`;
  } else {
    title.textContent = 'Match Complete!';
  }
  card.appendChild(title);

  const sub = document.createElement('p');
  sub.className = 'muted';
  sub.textContent =
    mr.scoringMode === 'partner_rating'
      ? 'Scored by Partner Answer Ratings & Match Performance'
      : 'Scored by Match Result (Winner +100 pts • Loser 0 pts)';
  card.appendChild(sub);

  const rows = document.createElement('div');
  rows.className = 'stack mt-12';
  const sorted = [...entries].sort((a, b) => b.points - a.points);
  for (const entry of sorted) {
    const row = document.createElement('div');
    row.className = `score-result-row${entry.outcome === 'win' ? ' winner' : ''}`;

    const nameEl = document.createElement('span');
    nameEl.textContent = `${entry.displayName}${entry.userId === currentUserId ? ' (You)' : ''}`;
    row.appendChild(nameEl);

    const rightEl = document.createElement('span');
    const badge = entry.outcome === 'win' ? 'WIN' : entry.outcome === 'loss' ? 'LOSS' : 'DRAW';
    if (mr.scoringMode === 'partner_rating') {
      const starText = entry.ratingsCount > 0 ? `${entry.avgRating}★ (${entry.ratingsCount} rated)` : 'No ratings yet';
      rightEl.textContent = `${badge} • ${entry.points} pts • ${starText}`;
    } else {
      rightEl.textContent = `${badge} • ${entry.points} pts`;
    }
    row.appendChild(rightEl);
    rows.appendChild(row);
  }
  card.appendChild(rows);
  return card;
}
