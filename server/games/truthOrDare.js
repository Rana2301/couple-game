import crypto from 'node:crypto';

const TRUTHS = [
  'What was the exact moment you realized you had feelings for me?',
  'What is one cute habit of mine that you secretly adore?',
  'What is your favorite memory of just the two of us?',
  'What is something you have always wanted to try together on a date?',
  'If we had a whole weekend with zero phones, what would we do?',
  'What song instantly reminds you of me?',
  'What is one thing I do that makes you smile even on a tough day?',
  'Where do you picture us living or traveling 5 years from now?'
];

const DARES = [
  'Look into the camera and give your partner a 15-second heartfelt compliment without breaking eye contact!',
  'Sing the chorus of a romantic song to your partner right now on voice/video!',
  'Do your funniest impression of your partner\'s morning face or catchphrase!',
  'Blow three dramatic movie-style kisses into the camera!',
  'Send a sweet 2-sentence love note in the private room chat right now!',
  'Show your partner the last wholesome photo in your camera roll (or describe it)!',
  'Hold a heart sign with your hands for 10 seconds while smiling!',
  'Plan our next real-life date in 20 seconds out loud right now!'
];

export function createInitialState(players) {
  return {
    gameType: 'truth_dare',
    status: players.length === 2 ? 'playing' : 'waiting',
    players: players.map((p) => ({
      userId: p.userId,
      displayName: p.displayName,
      completed: 0
    })),
    turnIndex: 0,
    round: 1,
    maxRounds: 8,
    phase: 'choose', // 'choose' | 'perform' | 'finished'
    activeChoice: null, // 'truth' | 'dare'
    activePrompt: null,
    usedTruths: [],
    usedDares: [],
    lastEvent:
      players.length === 2
        ? `${players[0].displayName}, choose Truth or Dare!`
        : 'Waiting for partner to join...'
  };
}

function drawPrompt(pool, used) {
  const available = pool.filter((_, idx) => !used.includes(idx));
  if (available.length === 0) {
    used.length = 0;
    const idx = crypto.randomInt(0, pool.length);
    used.push(idx);
    return pool[idx];
  }
  const pick = available[crypto.randomInt(0, available.length)];
  const origIdx = pool.indexOf(pick);
  used.push(origIdx);
  return pick;
}

export function handleAction(state, userId, action) {
  if (state.status !== 'playing') {
    return { ok: false, error: 'Game is not active' };
  }
  const actorIndex = state.players.findIndex((p) => p.userId === userId);
  if (actorIndex === -1) return { ok: false, error: 'Not a player in this room' };

  if (action.type === 'choose') {
    if (actorIndex !== state.turnIndex) return { ok: false, error: 'Wait for your partner\'s turn' };
    if (state.phase !== 'choose') return { ok: false, error: 'Complete the current prompt first' };
    const choice = action.choice === 'truth' ? 'truth' : action.choice === 'dare' ? 'dare' : null;
    if (!choice) return { ok: false, error: 'Pick truth or dare' };

    state.activeChoice = choice;
    state.activePrompt =
      choice === 'truth' ? drawPrompt(TRUTHS, state.usedTruths) : drawPrompt(DARES, state.usedDares);
    state.phase = 'perform';
    state.lastEvent = `${state.players[actorIndex].displayName} picked ${choice.toUpperCase()}!`;
    return { ok: true, state };
  }

  if (action.type === 'complete') {
    if (state.phase !== 'perform') return { ok: false, error: 'No active prompt' };
    // Partner verifies completion OR active player marks done
    const performer = state.players[state.turnIndex];
    performer.completed += 1;

    if (state.round >= state.maxRounds) {
      state.status = 'finished';
      state.phase = 'finished';
      state.lastEvent = 'Couple Truth or Dare session complete!';
      return {
        ok: true,
        state,
        matchEnded: true,
        winnerId: null,
        summary: `Completed ${state.maxRounds} Truth or Dare rounds together`
      };
    }

    state.round += 1;
    state.turnIndex = 1 - state.turnIndex;
    state.phase = 'choose';
    state.activeChoice = null;
    state.activePrompt = null;
    state.lastEvent = `Awesome! Now ${state.players[state.turnIndex].displayName}, choose Truth or Dare!`;
    return { ok: true, state };
  }

  return { ok: false, error: 'Unknown Truth or Dare action' };
}

export function sanitizeStateForUser(state) {
  return state;
}
