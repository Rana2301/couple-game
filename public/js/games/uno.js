import { renderScoreStrip, renderMatchScoreboard } from './scoreboard.js?v=20261205-2';
import { renderGameGuide } from './gameGuide.js?v=20261205-23';
import { playCardThrowSound, playCardDrawSound, playUnoShoutSound } from './soundEffects.js?v=20261205-20';

function getCornerSymbol(value) {
  if (value === 'skip' || value === 'wild_skip') return '⊘';
  if (value === 'reverse' || value === 'wild_reverse') return '⇄';
  if (value === 'draw1') return '+1';
  if (value === 'draw2' || value === 'wild2') return '+2';
  if (value === 'draw5') return '+5';
  if (value === 'wild') return 'W';
  if (value === 'wild4') return '+4';
  if (value === 'wild6') return '+6';
  if (value === 'wild10') return '+10';
  if (value === 'flip') return 'FLIP';
  if (value === 'discard_all') return 'ALL';
  return String(value);
}

function getCenterLabel(value) {
  if (value === 'skip') return '⊘';
  if (value === 'wild_skip') return 'W ⊘';
  if (value === 'reverse') return '⇄';
  if (value === 'wild_reverse') return 'W ⇄';
  if (value === 'draw1') return '+1';
  if (value === 'draw2' || value === 'wild2') return '+2';
  if (value === 'draw5') return '+5';
  if (value === 'wild') return 'WILD';
  if (value === 'wild4') return '+4';
  if (value === 'wild6') return '+6';
  if (value === 'wild10') return '+10';
  if (value === 'flip') return 'FLIP';
  if (value === 'discard_all') return 'ALL';
  return String(value);
}

function isPlayable(card, topCard, activeColor, unoVariant) {
  if (unoVariant === 'uno_all_wild') return true;
  if (!topCard) return false;
  if (card.color === 'wild') return true;
  return card.color === activeColor || card.value === topCard.value;
}

function appendUnoCardFace(cardEl, card) {
  const cornerText = getCornerSymbol(card.value);
  const centerText = getCenterLabel(card.value);

  const tl = document.createElement('span');
  tl.className = 'uno-corner tl';
  tl.textContent = cornerText;
  cardEl.appendChild(tl);

  const oval = document.createElement('span');
  oval.className = 'uno-card-oval';
  if (card.color === 'wild') {
    oval.classList.add('wild-emblem');
  }
  const center = document.createElement('span');
  center.className = 'uno-center-glyph';
  center.textContent = centerText;
  oval.appendChild(center);
  cardEl.appendChild(oval);

  const br = document.createElement('span');
  br.className = 'uno-corner br';
  br.textContent = cornerText;
  cardEl.appendChild(br);
}

let pendingWildCardId = null;
let prevTopCardId = null;

export function renderUno(container, state, currentUserId, sendAction) {
  const unoVariant = state.unoVariant || 'classic';
  const variantLabel = state.unoVariantName || 'Classic UNO';
  const isFlipDark = unoVariant === 'uno_flip' && state.flipSide === 'dark';

  const newTopId = state.topCard && state.topCard.id ? state.topCard.id : null;
  const topJustPlayed = Boolean(prevTopCardId && newTopId && prevTopCardId !== newTopId);
  prevTopCardId = newTopId;

  if (topJustPlayed) {
    playCardThrowSound();
  }

  container.innerHTML = '';

  const banner = document.createElement('div');
  banner.className = 'game-banner';

  const statusText = document.createElement('div');
  statusText.textContent = state.lastEvent || '';
  banner.appendChild(statusText);

  const bannerPills = document.createElement('div');
  bannerPills.className = 'room-players';

  const modePill = document.createElement('span');
  modePill.className = 'badge badge-lock locked';
  modePill.textContent = isFlipDark ? `${variantLabel} • DARK SIDE` : variantLabel;
  bannerPills.appendChild(modePill);

  if (unoVariant === 'no_mercy') {
    const koPill = document.createElement('span');
    koPill.className = 'badge badge-lock';
    koPill.textContent = '25-Card KO';
    bannerPills.appendChild(koPill);
  }

  const colorName = String(state.activeColor || 'red').toLowerCase();
  const activePill = document.createElement('span');
  activePill.className = `uno-color-pill ${colorName}`;
  activePill.textContent = `Color: ${colorName.toUpperCase()} • Deck: ${state.deckCount}`;
  bannerPills.appendChild(activePill);

  banner.appendChild(bannerPills);
  container.appendChild(banner);
  container.appendChild(renderScoreStrip(state, currentUserId));

  const table = document.createElement('div');
  table.className = `uno-table uno-table-felt${isFlipDark ? ' uno-dark-side' : ''}`;

  const isMyTurn =
    state.status === 'playing' &&
    state.players[state.turnIndex] &&
    state.players[state.turnIndex].userId === currentUserId;

  const oppPlayer = state.players.find((p) => p.userId !== currentUserId);
  const myPlayer = state.players.find((p) => p.userId === currentUserId);

  // TOP POSITION: Partner / Opponent Hidden Cards
  const oppZone = document.createElement('div');
  oppZone.className = `uno-zone uno-zone-opp${!isMyTurn && state.status === 'playing' ? ' active-zone' : ''}`;

  const oppHead = document.createElement('div');
  oppHead.className = 'uno-zone-head';
  const oppTitle = document.createElement('span');
  oppTitle.className = 'uno-zone-name';
  oppTitle.textContent = oppPlayer
    ? `${oppPlayer.displayName} • ${oppPlayer.cardCount}${unoVariant === 'no_mercy' ? '/25' : ''} Card${oppPlayer.cardCount === 1 ? '' : 's'}${oppPlayer.unoDeclared ? ' • UNO!' : ''}`
    : 'Partner Hand';
  oppHead.appendChild(oppTitle);

  const oppBadge = document.createElement('span');
  oppBadge.className = !isMyTurn && state.status === 'playing' ? 'badge badge-lock locked' : 'badge badge-lock';
  oppBadge.textContent =
    state.status === 'finished'
      ? 'Finished'
      : !isMyTurn
      ? 'Partner Turn'
      : 'Waiting';
  oppHead.appendChild(oppBadge);
  oppZone.appendChild(oppHead);

  const oppBacks = document.createElement('div');
  oppBacks.className = 'uno-hand opp-fan';
  const showCount = Math.min(state.opponentCardCount || 0, 12);
  for (let i = 0; i < showCount; i++) {
    const back = document.createElement('div');
    back.className = 'uno-card back';
    const oval = document.createElement('span');
    oval.className = 'uno-back-oval';
    oval.textContent = 'UNO';
    back.appendChild(oval);
    oppBacks.appendChild(back);
  }
  oppZone.appendChild(oppBacks);
  table.appendChild(oppZone);

  // CENTER POSITION: Draw Deck + Discard Pile + Active Color Ring + Actions
  const centerMat = document.createElement('div');
  centerMat.className = 'uno-center uno-center-mat';

  const drawSlot = document.createElement('div');
  drawSlot.className = 'uno-pile-slot';
  const drawBtn = document.createElement('button');
  drawBtn.type = 'button';
  drawBtn.className = 'uno-card back draw-pile';
  drawBtn.disabled = !isMyTurn || state.hasDrawnThisTurn;
  const drawOval = document.createElement('span');
  drawOval.className = 'uno-back-oval';
  drawOval.textContent = 'DRAW';
  drawBtn.appendChild(drawOval);
  drawBtn.addEventListener('click', () => {
    playCardDrawSound();
    sendAction({ type: 'draw' });
  });
  drawSlot.appendChild(drawBtn);
  const drawCaption = document.createElement('span');
  drawCaption.className = 'uno-pile-caption';
  drawCaption.textContent = `Draw (${state.deckCount})`;
  drawSlot.appendChild(drawCaption);
  centerMat.appendChild(drawSlot);

  if (state.topCard) {
    const discardSlot = document.createElement('div');
    discardSlot.className = 'uno-pile-slot';
    const topEl = document.createElement('div');
    const faceColor = state.topCard.color === 'wild' ? (unoVariant === 'uno_all_wild' ? 'wild' : colorName) : state.topCard.color;
    topEl.className = `uno-card ${faceColor}${topJustPlayed ? ' uno-card-land' : ''}`;
    topEl.style.cursor = 'default';
    appendUnoCardFace(topEl, state.topCard);
    discardSlot.appendChild(topEl);

    const discardCaption = document.createElement('span');
    discardCaption.className = 'uno-pile-caption';
    discardCaption.textContent = unoVariant === 'uno_all_wild' ? 'ALL WILD' : `Active: ${colorName.toUpperCase()}`;
    discardSlot.appendChild(discardCaption);
    centerMat.appendChild(discardSlot);
  }

  const controls = document.createElement('div');
  controls.className = 'stack';

  if (isMyTurn && state.hasDrawnThisTurn) {
    const passBtn = document.createElement('button');
    passBtn.type = 'button';
    passBtn.className = 'btn btn-outline btn-sm';
    passBtn.textContent = 'Pass Turn';
    passBtn.addEventListener('click', () => sendAction({ type: 'pass' }));
    controls.appendChild(passBtn);
  }

  if (state.myHand && state.myHand.length <= 2 && state.status === 'playing') {
    const unoBtn = document.createElement('button');
    unoBtn.type = 'button';
    unoBtn.className = 'btn btn-primary btn-sm';
    unoBtn.textContent = 'Shout UNO!';
    unoBtn.addEventListener('click', () => {
      playUnoShoutSound();
      sendAction({ type: 'sayUno' });
    });
    controls.appendChild(unoBtn);
  }

  if (oppPlayer && oppPlayer.cardCount === 1 && !oppPlayer.unoDeclared && state.status === 'playing') {
    const catchBtn = document.createElement('button');
    catchBtn.type = 'button';
    catchBtn.className = 'btn btn-danger btn-sm';
    catchBtn.textContent = 'Catch Partner (+2)!';
    catchBtn.addEventListener('click', () => {
      playUnoShoutSound();
      sendAction({ type: 'catchUno' });
    });
    controls.appendChild(catchBtn);
  }

  if (controls.childElementCount > 0) {
    centerMat.appendChild(controls);
  }
  table.appendChild(centerMat);

  // Wild color chooser (skipped for All Wild since any card plays directly in 1 tap!)
  const wildPicker = document.createElement('div');
  wildPicker.className = pendingWildCardId && unoVariant !== 'uno_all_wild' ? 'wild-picker' : 'wild-picker hidden';
  const wildLabel = document.createElement('span');
  wildLabel.className = 'muted';
  wildLabel.textContent = 'Pick Next Color:';
  wildPicker.appendChild(wildLabel);

  for (const col of ['red', 'yellow', 'green', 'blue']) {
    const cBtn = document.createElement('button');
    cBtn.type = 'button';
    cBtn.className = 'btn btn-sm';
    cBtn.style.background = col === 'yellow' ? '#eab308' : col === 'red' ? '#dc2626' : col === 'green' ? '#16a34a' : '#2563eb';
    cBtn.style.color = col === 'yellow' ? '#1f2328' : '#fff';
    cBtn.textContent = col.toUpperCase();
    cBtn.addEventListener('click', () => {
      const cardId = pendingWildCardId;
      pendingWildCardId = null;
      playCardThrowSound();
      sendAction({ type: 'play', cardId, chosenColor: col });
    });
    wildPicker.appendChild(cBtn);
  }
  table.appendChild(wildPicker);

  // BOTTOM POSITION: Your Private Hand Rack
  const myZone = document.createElement('div');
  myZone.className = `uno-zone uno-zone-me${isMyTurn ? ' active-zone' : ''}`;

  const myHead = document.createElement('div');
  myHead.className = 'uno-zone-head';
  const myTitle = document.createElement('span');
  myTitle.className = 'uno-zone-name';
  const myCount = (state.myHand || []).length;
  myTitle.textContent = `${myPlayer ? myPlayer.displayName : 'You'} (You) • ${myCount}${unoVariant === 'no_mercy' ? '/25' : ''} Card${myCount === 1 ? '' : 's'}`;
  myHead.appendChild(myTitle);

  const myBadge = document.createElement('span');
  myBadge.className = isMyTurn ? 'badge badge-lock locked' : 'badge badge-lock';
  myBadge.textContent =
    state.status === 'finished'
      ? 'Finished'
      : isMyTurn
      ? 'Your Turn — Play Card or Draw'
      : 'Private Hand';
  myHead.appendChild(myBadge);
  myZone.appendChild(myHead);

  const myHandEl = document.createElement('div');
  myHandEl.className = 'uno-hand';
  for (const card of state.myHand || []) {
    const cardBtn = document.createElement('button');
    cardBtn.type = 'button';
    cardBtn.className = `uno-card ${card.color}`;
    appendUnoCardFace(cardBtn, card);
    const playable = isMyTurn && isPlayable(card, state.topCard, state.activeColor, unoVariant);
    if (playable) cardBtn.classList.add('uno-playable');
    cardBtn.disabled = !playable;
    cardBtn.addEventListener('click', () => {
      if (card.color === 'wild' && unoVariant !== 'uno_all_wild') {
        pendingWildCardId = card.id;
        wildPicker.classList.remove('hidden');
      } else {
        pendingWildCardId = null;
        playCardThrowSound();
        sendAction({ type: 'play', cardId: card.id });
      }
    });
    myHandEl.appendChild(cardBtn);
  }
  myZone.appendChild(myHandEl);
  table.appendChild(myZone);

  const matchBoard = renderMatchScoreboard(state, currentUserId);
  if (matchBoard) table.appendChild(matchBoard);

  const guide = renderGameGuide({
    gameType: 'uno',
    unoVariant,
    players: state.players,
    currentUserId
  });
  if (guide) table.appendChild(guide);

  container.appendChild(table);
}
