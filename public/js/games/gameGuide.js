/**
 * Compact collapsible game rules, color positions & poster guide shown inside each game room.
 * Helps players immediately understand colors, board positions, and rules.
 */

const GAME_GUIDES = {
  ludo: {
    title: 'Couple Ludo',
    poster: '/images/games/ludo.jpg?v=20261205-20',
    p1Label: 'Rose Yard & Pins (Top-Left)',
    p2Label: 'Sky Yard & Pins (Bottom-Right)',
    p1Class: 'rose',
    p2Class: 'sky',
    rules: [
      'Tap your glowing 3D die to roll. Roll a 6 to move a pin out of your yard or earn a bonus roll.',
      'Stars (★) are safe zones. Landing on your partner’s non-safe pin sends it back to their yard!',
      'Bring all 4 pins into the center home crown first (+100 pts Win).'
    ]
  },
  snakes_ladders: {
    title: 'Snakes & Ladders',
    poster: '/images/games/snakes_ladders.jpg?v=20261205-20',
    p1Label: 'Rose Pin (Top Dock)',
    p2Label: 'Sky Pin (Bottom Dock)',
    p1Class: 'rose',
    p2Class: 'sky',
    rules: [
      'Tap your 3D die to roll. Wait for the die to land—then watch your pin hop tile by tile!',
      'Land on the bottom of a ladder to climb ahead; avoid snake heads or slide down to their tail.',
      'Rolling a 6 gives a bonus roll. Reach exact Tile 100 first to win (+100 pts)!'
    ]
  },
  uno: {
    title: 'Couple UNO',
    poster: '/images/games/uno.jpg?v=20261205-20',
    p1Label: 'Top Rack: Partner Cards (Hidden)',
    p2Label: 'Bottom Rack: Your Private Cards',
    p1Class: 'amber',
    p2Class: 'rose',
    rules: [
      'Match the center card’s Color (Red, Blue, Green, Yellow) or Symbol/Number, or drop a Wild / +4 anytime.',
      'Glowing raised cards in your hand are playable; tap Draw if you have no match (then Play or Pass).',
      'Shout "UNO!" at 1–2 cards left, or tap "Catch Partner (+2)" if they forget! Empty your hand to win (+100 pts).'
    ]
  },
  connect4: {
    title: 'Connect Four',
    poster: '/images/games/connect4.jpg?v=20261205-20',
    p1Label: 'Rose Red Discs',
    p2Label: 'Golden Amber Discs',
    p1Class: 'rose',
    p2Class: 'amber',
    rules: [
      'Take turns dropping one colored disc into any open column (1–7); discs fall to the lowest empty slot.',
      'Connect 4 discs horizontally, vertically, or diagonally to win (+100 pts Win, +50 pts Draw if board fills).'
    ]
  },
  quiz: {
    title: 'Partner Quiz',
    poster: '/images/games/quiz.jpg?v=20261205-20',
    p1Label: 'Hot Seat: Answers Truthfully',
    p2Label: 'Guesser: Predicts Partner Choice',
    p1Class: 'rose',
    p2Class: 'sky',
    rules: [
      'Both choices stay secret until both partners lock in! Exact match awards +25 bonus pts & increases Sync %.',
      'After reveal, rate each other’s answer 1–5★ (+10 pts per star) before moving to the next round.'
    ]
  },
  truth_dare: {
    title: 'Truth or Dare',
    poster: '/images/games/truth_dare.jpg?v=20261205-20',
    p1Label: 'Spotlight: Chooses & Answers Live',
    p2Label: 'Partner Judge: Rates 1–5★',
    p1Class: 'rose',
    p2Class: 'amber',
    rules: [
      'The active spotlight player picks a glowing TRUTH or DARE card and answers or performs it live.',
      'Your partner rates your performance from 1★ to 5★ (+20 pts per star) and turns alternate every round.'
    ]
  },
  tic_tac_toe: {
    title: 'Hearts & Stars (Tic-Tac-Toe)',
    poster: '/images/games/tic_tac_toe.svg?v=20261205-25',
    p1Label: '♥ Rose Hearts',
    p2Label: '★ Sky Stars',
    p1Class: 'rose',
    p2Class: 'sky',
    rules: [
      'Best of 3 rounds: take turns placing ♥ Hearts or ★ Stars on the 3×3 grid.',
      'Line up 3 in a row (across, down, or diagonal) to claim a round! First to 2 round wins takes +100 pts.'
    ]
  },
  memory_match: {
    title: 'Memory Match Duo',
    poster: '/images/games/memory_match.svg?v=20261205-25',
    p1Label: 'Rose Cards Claimed',
    p2Label: 'Sky Blue Cards Claimed',
    p1Class: 'rose',
    p2Class: 'sky',
    rules: [
      'Flip 2 face-down cards on your turn. Find a matching couple icon pair to claim it & go again!',
      'Mismatched cards flip back after a peek and pass the turn. Most pairs out of 8 wins +100 pts!'
    ]
  },
  would_you_rather: {
    title: 'Would You Rather (Couple Sync)',
    poster: '/images/games/would_you_rather.jpg?v=20261205-25',
    p1Label: 'Spotlight: Picks Option A or B',
    p2Label: 'Partner: Agrees/Differs & Rates 1–5★',
    p1Class: 'rose',
    p2Class: 'amber',
    rules: [
      'The spotlight player picks between two romantic/fun Would You Rather scenarios.',
      'Partner reacts whether they would pick the SAME option (+15 bonus pts) and rates 1–5★ (+20 pts/star).'
    ]
  }
};

const UNO_VARIANT_RULES = {
  classic: {
    title: 'Classic UNO',
    poster: '/images/games/uno.jpg?v=20261205-24',
    rules: [
      'Match the top card Color or Symbol/Number, or play a Wild / +4 anytime.',
      '+2 and Wild +4 force your partner to draw and skip; Skip & Reverse give you another turn!',
      'Shout "UNO!" at 1–2 cards left, or catch your partner (+2) if they forget!'
    ]
  },
  no_mercy: {
    title: 'UNO No Mercy (+6 / +10)',
    poster: '/images/games/uno_no_mercy.jpg?v=20261205-24',
    rules: [
      'Includes brutal Wild +6 and Wild +10 draw cards plus Discard All (sweep every card of that color!).',
      '25-Card Mercy Rule: if either player hits 25+ cards, they are knocked out immediately!',
      'Match Color/Symbol/Wild and keep your hand under 25 to survive and win!'
    ]
  },
  uno_reverse: {
    title: 'UNO Reverse Rush',
    poster: '/images/games/uno_reverse.jpg?v=20261205-24',
    rules: [
      'Deck is packed with extra ⇄ Reverse and Wild Reverse cards.',
      'Playing any Reverse card flips control straight back to you for fast back-to-back combos!',
      'Combine Reverse chains with +2 and Wild +4 to empty your hand first.'
    ]
  },
  uno_flip: {
    title: 'UNO Flip! (Light / Dark)',
    poster: '/images/games/uno_flip.jpg?v=20261205-24',
    rules: [
      'Includes double-power FLIP cards that switch the table between Light Side and Dark Side!',
      'On Light Side, Draw 1 gives +1; on Dark Side, draws jump to +3 and +5!',
      'Play FLIP strategically whenever you want to shift pressure onto your partner.'
    ]
  },
  uno_all_wild: {
    title: 'UNO All Wild',
    poster: '/images/games/uno_all_wild.jpg?v=20261205-24',
    rules: [
      'Every card in the deck is Wild — play ANY card from your hand in 1 tap with no color matching!',
      'Action Wilds include Wild Skip (W ⊘), Wild Reverse (W ⇄), +2, +4, and +6!',
      'Fastest UNO mode: chain Action Wilds to empty your hand first.'
    ]
  },
  uno_70: {
    title: 'UNO 7-0 Chaos',
    poster: '/images/games/uno_70.jpg?v=20261205-24',
    rules: [
      'Play any 7 (Lucky 7) to claim an immediate bonus turn!',
      'Play any 0 (Zero Chain) to automatically drop 1 extra card of the same color and go again!',
      'Save 7s and 0s to blitz down to UNO fast.'
    ]
  }
};

export function renderGameGuide({ gameType, unoVariant = 'classic', players = [], currentUserId = null }) {
  const baseCfg = GAME_GUIDES[gameType];
  if (!baseCfg) return null;
  const unoOverride = gameType === 'uno' ? UNO_VARIANT_RULES[unoVariant] : null;
  const cfg = unoOverride
    ? { ...baseCfg, title: unoOverride.title, poster: unoOverride.poster || baseCfg.poster, rules: unoOverride.rules }
    : baseCfg;

  const details = document.createElement('details');
  details.className = 'game-guide-drawer';

  const summary = document.createElement('summary');
  summary.className = 'game-guide-summary';

  const thumb = document.createElement('img');
  thumb.src = cfg.poster;
  thumb.alt = `${cfg.title} icon`;
  thumb.className = 'game-guide-thumb';
  summary.appendChild(thumb);

  const labelWrap = document.createElement('span');
  labelWrap.className = 'game-guide-summary-text';
  labelWrap.textContent = `${cfg.title} • Rules, Colors & Positions (Tap to view)`;
  summary.appendChild(labelWrap);

  details.appendChild(summary);

  const body = document.createElement('div');
  body.className = 'game-guide-body';

  const posGrid = document.createElement('div');
  posGrid.className = 'game-guide-positions';

  const p0 = players[0] || { displayName: 'Player 1', userId: '' };
  const p1 = players[1] || { displayName: 'Player 2', userId: '' };
  const posItems = [
    { name: p0.displayName, isMe: p0.userId === currentUserId, desc: cfg.p1Label, dotClass: cfg.p1Class },
    { name: p1.displayName, isMe: p1.userId === currentUserId, desc: cfg.p2Label, dotClass: cfg.p2Class }
  ];

  for (const item of posItems) {
    const chip = document.createElement('div');
    chip.className = 'guide-pos-chip';
    const dot = document.createElement('span');
    dot.className = `guide-dot ${item.dotClass}`;
    chip.appendChild(dot);

    const text = document.createElement('span');
    text.textContent = `${item.name}${item.isMe ? ' (You)' : ''}: ${item.desc}`;
    chip.appendChild(text);
    posGrid.appendChild(chip);
  }
  body.appendChild(posGrid);

  const ul = document.createElement('ul');
  ul.className = 'game-guide-rules';
  for (const r of cfg.rules) {
    const li = document.createElement('li');
    li.textContent = r;
    ul.appendChild(li);
  }
  body.appendChild(ul);

  details.appendChild(body);
  return details;
}
