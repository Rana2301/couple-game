/**
 * Couple Bubble Chat: smart word-fix, phrase continuation, and 1-tap quick-reply suggestions
 * tailored for couples chatting continuously while playing games.
 */

const BASE_COUPLE_REPLIES = [
  'Love you ❤️',
  'Your turn babe 🎯',
  'Good move! 🔥',
  'Miss you 💕',
  'Wait thinking 🤔',
  'Haha no way 😂',
  'Muah 😘',
  'Rematch? 🔄'
];

const GAME_BONUS_REPLIES = {
  ludo: ['Lucky 6! 🎲', 'Haha caught you! 😜'],
  snakes_ladders: ['Ladder boost! 🪜', 'Oh no snake! 🐍😂'],
  uno: ['UNO time! 🃏', 'No mercy! 😈'],
  quiz: ['So true! 😍', '5★ for you! ⭐'],
  truth_dare: ['Ooh spicy! 🔥', 'Do it babe! 😜'],
  would_you_rather: ['Same pick! 💕', 'No way 😂'],
  connect4: ['Nice block! 👀', '4 in a row soon! 🔥'],
  tic_tac_toe: ['My corner! ❌', 'Heart win! ❤️'],
  memory_match: ['Found a pair! ✨', 'Good memory! 🧠']
};

export const COUPLE_WORD_FIXES = {
  luv: 'love ❤️',
  lov: 'love ❤️',
  lv: 'love ❤️',
  ily: 'I love you ❤️',
  ilysm: 'I love you so much ❤️',
  imu: 'I miss you 💕',
  mis: 'miss you 💕',
  mss: 'miss you 💕',
  bab: 'babe',
  bb: 'babe',
  bae: 'bae ❤️',
  jan: 'jaan 💖',
  jaan: 'jaan 💖',
  cuti: 'cutie 🥰',
  cutee: 'cutie 🥰',
  sry: 'sorry 🥺',
  srry: 'sorry 🥺❤️',
  thx: 'thank you 😘',
  ty: 'thank you 😘',
  tq: 'thank you 😘',
  pls: 'please 🥺',
  plz: 'please 🥺',
  okk: 'okay babe 💕',
  okie: 'okay babe 💕',
  w8: 'wait a sec 🤔',
  wt: 'wait a sec 🤔',
  trn: 'your turn 🎯',
  ur: 'your',
  u: 'you',
  hru: 'how are you? 💕',
  gm: 'good morning ☀️❤️',
  gn: 'good night 🌙❤️',
  gg: 'good game! 🔥',
  wp: 'well played! 👏',
  rem: 'rematch? 🔄',
  hug: 'big hug 🤗❤️',
  kis: 'muah 😘',
  mwah: 'muah 😘',
  privet: 'private',
  bulle: 'bubble',
  buble: 'bubble',
  repley: 'reply'
};

const COUPLE_PHRASE_COMPLETIONS = [
  { prefix: 'i love', text: 'I love you so much ❤️' },
  { prefix: 'love y', text: 'Love you forever ❤️' },
  { prefix: 'miss ', text: 'Miss you already 💕' },
  { prefix: 'your t', text: 'Your turn babe 🎯' },
  { prefix: 'good ', text: 'Good move! 😍' },
  { prefix: 'wait', text: 'Wait let me think 🤔' },
  { prefix: 'haha', text: 'Haha you are so cute 😂❤️' },
  { prefix: 'play ', text: 'Play again? 🔄' },
  { prefix: 'you ', text: 'You are the best 🥰' },
  { prefix: 'sorry', text: 'Sorry babe 🥺❤️' },
  { prefix: 'thank', text: 'Thank you my love 😘' }
];

export function getCoupleQuickReplies(gameType = '', lastPartnerMsg = null) {
  const list = [...BASE_COUPLE_REPLIES];
  const bonus = GAME_BONUS_REPLIES[gameType] || [];
  for (const item of bonus) {
    if (!list.includes(item)) list.splice(3, 0, item);
  }

  if (lastPartnerMsg && typeof lastPartnerMsg.text === 'string') {
    const lower = lastPartnerMsg.text.toLowerCase();
    if (/\b(love|luv|❤️|😘|jaan|babe)\b/.test(lower)) {
      list.unshift('Love you more ❤️😘');
    } else if (/\b(miss|💕|🥺)\b/.test(lower)) {
      list.unshift('Miss you too 💕🤗');
    } else if (/\b(rematch|again|play)\b/.test(lower)) {
      list.unshift('Yes let’s play! 🔥');
    } else if (/\b(turn|roll|move)\b/.test(lower)) {
      list.unshift('Rolling now! 🎲');
    } else if (/\?$/.test(lower.trim())) {
      list.unshift('Yes babe! 😍');
    }
  }

  return Array.from(new Set(list)).slice(0, 10);
}

/**
 * Returns up to 4 live word-fix or phrase-continuation suggestions for the current input.
 */
export function getTypingSuggestions(rawInput = '') {
  const input = String(rawInput || '');
  const trimmed = input.trimStart();
  if (!trimmed) return [];

  const suggestions = [];
  const lowerFull = trimmed.toLowerCase();

  // 1. Check trailing word for typo / shorthand fix (even if user hasn't pressed space yet)
  const wordMatch = input.match(/(?:^|\s)([a-zA-Z0-9']{1,16})$/);
  if (wordMatch) {
    const rawWord = wordMatch[1].toLowerCase();
    if (COUPLE_WORD_FIXES[rawWord]) {
      suggestions.push({
        label: `Fix: ${COUPLE_WORD_FIXES[rawWord]}`,
        value: COUPLE_WORD_FIXES[rawWord],
        kind: 'word'
      });
    } else {
      // Partial prefix matches in COUPLE_WORD_FIXES or common couple words
      const coupleWords = [
        'babe ❤️',
        'love ❤️',
        'miss you 💕',
        'cutie 🥰',
        'jaan 💖',
        'darling 💕',
        'turn 🎯',
        'rematch? 🔄',
        'sorry 🥺',
        'sweetheart ❤️'
      ];
      for (const cw of coupleWords) {
        const cleanCw = cw.replace(/[^\w\s?']/g, '').trim().toLowerCase();
        if (rawWord.length >= 2 && cleanCw.startsWith(rawWord) && cleanCw !== rawWord) {
          suggestions.push({
            label: cw,
            value: cw,
            kind: 'word'
          });
        }
      }
    }
  }

  // 2. Phrase continuations
  for (const item of COUPLE_PHRASE_COMPLETIONS) {
    if (item.prefix.startsWith(lowerFull) || lowerFull.startsWith(item.prefix)) {
      if (item.text.toLowerCase() !== lowerFull) {
        suggestions.push({
          label: item.text,
          value: item.text,
          kind: 'phrase'
        });
      }
    }
  }

  // Deduplicate by value
  const seen = new Set();
  const out = [];
  for (const s of suggestions) {
    if (seen.has(s.value)) continue;
    seen.add(s.value);
    out.push(s);
    if (out.length >= 4) break;
  }
  return out;
}

/**
 * Applies a chosen word-fix or phrase suggestion to the current input string.
 */
export function applyChatSuggestion(currentText = '', suggestion) {
  if (!suggestion || !suggestion.value) return String(currentText || '');
  if (suggestion.kind === 'phrase') {
    return `${suggestion.value} `;
  }
  const text = String(currentText || '');
  const replaced = text.replace(/([a-zA-Z0-9']{1,16})$/, suggestion.value);
  return replaced.endsWith(' ') ? replaced : `${replaced} `;
}
