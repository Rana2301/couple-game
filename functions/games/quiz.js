import crypto from 'node:crypto';

const QUESTION_BANK = [
  {
    id: 'q1',
    category: 'Romance',
    prompt: 'What would be {SUBJECT}\'s dream surprise date night?',
    options: ['Candlelight dinner & slow music', 'Stargazing road trip', 'Cozy movie marathon & snacks', 'Adventure amusement park']
  },
  {
    id: 'q2',
    category: 'Daily Habits',
    prompt: 'What is {SUBJECT}\'s biggest morning mood booster?',
    options: ['Fresh coffee or chai', 'Cuddles & slow wake-up', 'Upbeat music playlist', 'A quiet scroll before talking']
  },
  {
    id: 'q3',
    category: 'Love Language',
    prompt: 'Which love language makes {SUBJECT} feel most cherished?',
    options: ['Quality undivided time', 'Sweet words & reassurance', 'Warm hugs & holding hands', 'Thoughtful little surprises']
  },
  {
    id: 'q4',
    category: 'Travel',
    prompt: 'Where would {SUBJECT} book a couple getaway tomorrow?',
    options: ['Tropical beach villa', 'Snowy mountain cabin', 'Historic European city', 'Jungle eco-resort']
  },
  {
    id: 'q5',
    category: 'Fun',
    prompt: 'When {SUBJECT} gets mildly annoyed, what melts them fastest?',
    options: ['A sincere hug right away', 'Bringing their favorite snack', 'Making them laugh', 'Giving 10 minutes of calm space']
  },
  {
    id: 'q6',
    category: 'Future',
    prompt: 'What kind of pet would {SUBJECT} secretly want to adopt together?',
    options: ['Playful golden puppy', 'Cuddly indoor cat', 'Both a dog and a cat', 'No pets, just plants!']
  },
  {
    id: 'q7',
    category: 'Foodie',
    prompt: 'At midnight, what craving wins for {SUBJECT}?',
    options: ['Cheesy pizza or fries', 'Ice cream or chocolate', 'Spicy noodles', 'Nothing — fast asleep']
  },
  {
    id: 'q8',
    category: 'Memories',
    prompt: 'What tiny detail does {SUBJECT} notice first in a partner?',
    options: ['Their smile & eyes', 'Their voice & laugh', 'Their scent & style', 'How kindly they listen']
  },
  {
    id: 'q9',
    category: 'Deep',
    prompt: 'What matters most to {SUBJECT} in a lifelong relationship?',
    options: ['Unbreakable trust & honesty', 'Never losing playful humor', 'Supporting each other\'s dreams', 'Constant affection & closeness']
  },
  {
    id: 'q10',
    category: 'Weekend',
    prompt: 'What is {SUBJECT}\'s ideal lazy Sunday together?',
    options: ['Cooking brunch together', 'Gaming & teasing each other', 'Long walk & coffee shop', 'Sleeping in until noon']
  },
  {
    id: 'q11',
    category: 'Quirks',
    prompt: 'Who is {SUBJECT} most likely to be during a scary movie?',
    options: ['Hiding behind a pillow', 'Laughing at the jump scares', 'Explaining why the plot makes no sense', 'Holding the other\'s hand tight']
  },
  {
    id: 'q12',
    category: 'Gifts',
    prompt: 'Which anniversary gift would make {SUBJECT} tear up happiest?',
    options: ['Handwritten love letter', 'Photo album of our memories', 'Matching jewelry or keepsake', 'Surprise weekend trip']
  }
];

function pickQuestions(count = 6) {
  const pool = [...QUESTION_BANK];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

export function createInitialState(players) {
  const questions = pickQuestions(6);
  return {
    gameType: 'quiz',
    status: players.length === 2 ? 'playing' : 'waiting',
    players: players.map((p) => ({
      userId: p.userId,
      displayName: p.displayName,
      correctGuesses: 0
    })),
    questions,
    roundIndex: 0,
    totalRounds: questions.length,
    subjectIndex: 0, // Alternates each round
    phase: 'answering', // 'answering' | 'reveal' | 'finished'
    picks: {}, // userId -> optionIndex
    history: [],
    matchesCount: 0,
    lastEvent:
      players.length === 2
        ? `Round 1: Both pick secretly! ${players[0].displayName} answers truthfully, ${players[1].displayName} guesses.`
        : 'Waiting for partner to join...'
  };
}

export function handleAction(state, userId, action) {
  if (state.status !== 'playing') {
    return { ok: false, error: 'Quiz is not active yet' };
  }

  const playerExists = state.players.some((p) => p.userId === userId);
  if (!playerExists) return { ok: false, error: 'Not a player in this room' };

  if (action.type === 'pick') {
    if (state.phase !== 'answering') {
      return { ok: false, error: 'Round already revealed' };
    }
    const optionIndex = Number(action.optionIndex);
    const currentQ = state.questions[state.roundIndex];
    if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= currentQ.options.length) {
      return { ok: false, error: 'Invalid option' };
    }
    state.picks[userId] = optionIndex;

    const bothPicked = state.players.every((p) => Number.isInteger(state.picks[p.userId]));
    if (bothPicked) {
      const subject = state.players[state.subjectIndex];
      const guesser = state.players[1 - state.subjectIndex];
      const subjectPick = state.picks[subject.userId];
      const guesserPick = state.picks[guesser.userId];
      const matched = subjectPick === guesserPick;
      if (matched) {
        state.matchesCount += 1;
        guesser.correctGuesses += 1;
      }

      state.history.push({
        round: state.roundIndex + 1,
        question: currentQ.prompt.replace('{SUBJECT}', subject.displayName),
        options: currentQ.options,
        subjectName: subject.displayName,
        guesserName: guesser.displayName,
        subjectPick,
        guesserPick,
        matched
      });

      state.phase = 'reveal';
      state.lastEvent = matched
        ? `Perfect sync! ${guesser.displayName} knew ${subject.displayName}'s exact answer!`
        : `Plot twist! ${guesser.displayName} guessed differently — talk it out on call!`;
    } else {
      const picker = state.players.find((p) => p.userId === userId);
      state.lastEvent = `${picker.displayName} locked in their secret choice! Waiting for partner...`;
    }
    return { ok: true, state };
  }

  if (action.type === 'nextRound') {
    if (state.phase !== 'reveal') {
      return { ok: false, error: 'Finish the current round first' };
    }
    if (state.roundIndex + 1 >= state.totalRounds) {
      state.status = 'finished';
      state.phase = 'finished';
      const syncPct = Math.round((state.matchesCount / state.totalRounds) * 100);
      state.lastEvent = `Quiz complete! Couple Sync Score: ${syncPct}% (${state.matchesCount}/${state.totalRounds} matched)`;
      return {
        ok: true,
        state,
        matchEnded: true,
        winnerId: null,
        summary: `Partner Quiz Sync: ${syncPct}% (${state.matchesCount}/${state.totalRounds})`
      };
    }

    state.roundIndex += 1;
    state.subjectIndex = 1 - state.subjectIndex;
    state.phase = 'answering';
    state.picks = {};
    const subject = state.players[state.subjectIndex];
    const guesser = state.players[1 - state.subjectIndex];
    state.lastEvent = `Round ${state.roundIndex + 1}: ${subject.displayName} answers truthfully, ${guesser.displayName} guesses!`;
    return { ok: true, state };
  }

  return { ok: false, error: 'Unknown Quiz action' };
}

export function sanitizeStateForUser(state, userId) {
  const currentQ = state.questions[state.roundIndex] || null;
  const subject = state.players[state.subjectIndex];
  const revealed = state.phase === 'reveal' || state.phase === 'finished';

  const visiblePicks = {};
  for (const p of state.players) {
    if (revealed || p.userId === userId) {
      if (Number.isInteger(state.picks[p.userId])) {
        visiblePicks[p.userId] = state.picks[p.userId];
      }
    } else {
      visiblePicks[p.userId] = Number.isInteger(state.picks[p.userId]) ? 'locked' : null;
    }
  }

  return {
    gameType: 'quiz',
    status: state.status,
    players: state.players,
    roundIndex: state.roundIndex,
    totalRounds: state.totalRounds,
    subjectIndex: state.subjectIndex,
    subjectUserId: subject ? subject.userId : null,
    phase: state.phase,
    currentQuestion: currentQ
      ? {
          id: currentQ.id,
          category: currentQ.category,
          prompt: subject ? currentQ.prompt.replace('{SUBJECT}', subject.displayName) : currentQ.prompt,
          options: currentQ.options
        }
      : null,
    picks: visiblePicks,
    history: state.history,
    matchesCount: state.matchesCount,
    syncPercent: Math.round((state.matchesCount / state.totalRounds) * 100),
    lastEvent: state.lastEvent
  };
}
