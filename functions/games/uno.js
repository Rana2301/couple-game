import crypto from 'node:crypto';

const COLORS = ['red', 'yellow', 'green', 'blue'];

function buildDeck() {
  const deck = [];
  let seq = 1;
  const pushCard = (color, value) => {
    deck.push({ id: `c${seq++}`, color, value });
  };

  for (const color of COLORS) {
    pushCard(color, '0');
    for (let n = 1; n <= 9; n++) {
      pushCard(color, String(n));
      pushCard(color, String(n));
    }
    for (const action of ['skip', 'reverse', 'draw2']) {
      pushCard(color, action);
      pushCard(color, action);
    }
  }
  for (let i = 0; i < 4; i++) {
    pushCard('wild', 'wild');
    pushCard('wild', 'wild4');
  }

  for (let i = deck.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function reshuffleIfNeeded(state) {
  if (state.deck.length > 0) return;
  if (state.discardPile.length <= 1) return;
  const top = state.discardPile.pop();
  const recycled = state.discardPile.splice(0, state.discardPile.length);
  for (let i = recycled.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [recycled[i], recycled[j]] = [recycled[j], recycled[i]];
  }
  state.deck = recycled;
  state.discardPile = [top];
}

function drawCards(state, playerIndex, count) {
  const drawn = [];
  for (let i = 0; i < count; i++) {
    reshuffleIfNeeded(state);
    if (state.deck.length === 0) break;
    const card = state.deck.pop();
    state.hands[playerIndex].push(card);
    drawn.push(card);
  }
  return drawn;
}

export function isCardPlayable(card, topCard, activeColor) {
  if (card.color === 'wild') return true;
  if (card.color === activeColor) return true;
  if (card.value === topCard.value) return true;
  return false;
}

export function createInitialState(players) {
  const deck = buildDeck();
  const hands = players.map(() => []);

  if (players.length === 2) {
    for (let i = 0; i < 7; i++) {
      hands[0].push(deck.pop());
      hands[1].push(deck.pop());
    }
  }

  // Pick a non-wild starting discard
  let firstIdx = deck.findIndex((c) => c.color !== 'wild' && !['skip', 'reverse', 'draw2'].includes(c.value));
  if (firstIdx === -1) firstIdx = deck.length - 1;
  const [firstCard] = deck.splice(firstIdx, 1);

  return {
    gameType: 'uno',
    status: players.length === 2 ? 'playing' : 'waiting',
    players: players.map((p) => ({
      userId: p.userId,
      displayName: p.displayName
    })),
    deck,
    discardPile: [firstCard],
    activeColor: firstCard.color,
    hands,
    turnIndex: 0,
    hasDrawnThisTurn: false,
    unoDeclared: [false, false],
    winnerId: null,
    lastEvent:
      players.length === 2
        ? `Couple UNO started! ${players[0].displayName} plays first.`
        : 'Waiting for partner to join...'
  };
}

export function handleAction(state, userId, action) {
  if (state.status !== 'playing') {
    return { ok: false, error: 'UNO game is not active' };
  }

  const actorIndex = state.players.findIndex((p) => p.userId === userId);
  if (actorIndex === -1) return { ok: false, error: 'Not a player in this room' };
  const actor = state.players[actorIndex];
  const opponentIndex = 1 - actorIndex;
  const opponent = state.players[opponentIndex];

  if (action.type === 'sayUno') {
    if (state.hands[actorIndex].length <= 2) {
      state.unoDeclared[actorIndex] = true;
      state.lastEvent = `${actor.displayName} shouted UNO!`;
      return { ok: true, state };
    }
    return { ok: false, error: 'You can only call UNO with 1 or 2 cards' };
  }

  if (action.type === 'catchUno') {
    if (state.hands[opponentIndex].length === 1 && !state.unoDeclared[opponentIndex]) {
      drawCards(state, opponentIndex, 2);
      state.unoDeclared[opponentIndex] = false;
      state.lastEvent = `${actor.displayName} caught ${opponent.displayName} not saying UNO! +2 penalty cards!`;
      return { ok: true, state };
    }
    return { ok: false, error: 'Partner cannot be caught right now' };
  }

  if (state.turnIndex !== actorIndex) {
    return { ok: false, error: 'Not your turn' };
  }

  if (action.type === 'draw') {
    if (state.hasDrawnThisTurn) {
      return { ok: false, error: 'You already drew a card this turn — play or pass' };
    }
    const drawn = drawCards(state, actorIndex, 1);
    state.unoDeclared[actorIndex] = false;
    if (drawn.length === 0) {
      state.turnIndex = opponentIndex;
      state.hasDrawnThisTurn = false;
      state.lastEvent = `Deck empty! Turn passes to ${opponent.displayName}.`;
      return { ok: true, state };
    }
    state.hasDrawnThisTurn = true;
    const topCard = state.discardPile[state.discardPile.length - 1];
    if (isCardPlayable(drawn[0], topCard, state.activeColor)) {
      state.lastEvent = `${actor.displayName} drew a playable card! Play it or pass.`;
    } else {
      state.turnIndex = opponentIndex;
      state.hasDrawnThisTurn = false;
      state.lastEvent = `${actor.displayName} drew a card. ${opponent.displayName}'s turn!`;
    }
    return { ok: true, state };
  }

  if (action.type === 'pass') {
    if (!state.hasDrawnThisTurn) {
      return { ok: false, error: 'Draw a card before passing' };
    }
    state.turnIndex = opponentIndex;
    state.hasDrawnThisTurn = false;
    state.lastEvent = `${actor.displayName} passed. ${opponent.displayName}'s turn!`;
    return { ok: true, state };
  }

  if (action.type === 'play') {
    const hand = state.hands[actorIndex];
    const cardIdx = hand.findIndex((c) => c.id === action.cardId);
    if (cardIdx === -1) {
      return { ok: false, error: 'Card not found in your hand' };
    }
    const card = hand[cardIdx];
    const topCard = state.discardPile[state.discardPile.length - 1];
    if (!isCardPlayable(card, topCard, state.activeColor)) {
      return { ok: false, error: 'Card does not match active color or symbol' };
    }

    let nextColor = card.color;
    if (card.color === 'wild') {
      if (!COLORS.includes(action.chosenColor)) {
        return { ok: false, error: 'Choose a valid color for Wild card' };
      }
      nextColor = action.chosenColor;
    }

    hand.splice(cardIdx, 1);
    state.discardPile.push(card);
    state.activeColor = nextColor;
    state.hasDrawnThisTurn = false;

    if (hand.length !== 1) {
      state.unoDeclared[actorIndex] = false;
    }

    // Check win
    if (hand.length === 0) {
      state.status = 'finished';
      state.winnerId = actor.userId;
      state.lastEvent = `${actor.displayName} emptied their hand and won Couple UNO!`;
      return {
        ok: true,
        state,
        matchEnded: true,
        winnerId: actor.userId,
        summary: `${actor.displayName} won Couple UNO`
      };
    }

    // 2-player action card rules: Skip, Reverse, Draw2, Wild4 all skip opponent -> actor keeps turn!
    if (card.value === 'skip' || card.value === 'reverse') {
      state.turnIndex = actorIndex;
      state.lastEvent = `${actor.displayName} played ${card.color} ${card.value.toUpperCase()} — goes again!`;
    } else if (card.value === 'draw2') {
      drawCards(state, opponentIndex, 2);
      state.unoDeclared[opponentIndex] = false;
      state.turnIndex = actorIndex;
      state.lastEvent = `${actor.displayName} played +2! ${opponent.displayName} draws 2 and skips!`;
    } else if (card.value === 'wild4') {
      drawCards(state, opponentIndex, 4);
      state.unoDeclared[opponentIndex] = false;
      state.turnIndex = actorIndex;
      state.lastEvent = `${actor.displayName} played Wild +4 (${nextColor.toUpperCase()})! ${opponent.displayName} draws 4!`;
    } else {
      state.turnIndex = opponentIndex;
      state.lastEvent = `${actor.displayName} played ${card.color === 'wild' ? `Wild → ${nextColor.toUpperCase()}` : `${card.color} ${card.value}`}. ${opponent.displayName}'s turn!`;
    }

    return { ok: true, state };
  }

  return { ok: false, error: 'Unknown UNO action' };
}

export function sanitizeStateForUser(state, userId) {
  const myIndex = state.players.findIndex((p) => p.userId === userId);
  const oppIndex = myIndex === -1 ? -1 : 1 - myIndex;
  const topCard = state.discardPile[state.discardPile.length - 1] || null;

  return {
    gameType: 'uno',
    status: state.status,
    players: state.players.map((p, idx) => ({
      userId: p.userId,
      displayName: p.displayName,
      cardCount: state.hands[idx]?.length || 0,
      unoDeclared: Boolean(state.unoDeclared[idx])
    })),
    myIndex,
    myHand: myIndex >= 0 ? state.hands[myIndex] : [],
    opponentCardCount: oppIndex >= 0 ? state.hands[oppIndex]?.length || 0 : 0,
    topCard,
    activeColor: state.activeColor,
    deckCount: state.deck.length,
    turnIndex: state.turnIndex,
    hasDrawnThisTurn: state.hasDrawnThisTurn,
    winnerId: state.winnerId,
    lastEvent: state.lastEvent
  };
}
