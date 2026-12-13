import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyChatSuggestion,
  getCoupleQuickReplies,
  getTypingSuggestions
} from '../public/js/chatSuggestions.js';

test('Chat Suggestions: word fixes correct fast-typed couple shorthand and typos', () => {
  const luvSuggestions = getTypingSuggestions('i luv');
  assert.ok(luvSuggestions.some((s) => s.value === 'love ❤️' && s.kind === 'word'));

  const applied = applyChatSuggestion('i luv', luvSuggestions.find((s) => s.value === 'love ❤️'));
  assert.equal(applied, 'i love ❤️ ');

  const srySuggestions = getTypingSuggestions('srry');
  assert.ok(srySuggestions.some((s) => s.value === 'sorry 🥺❤️'));

  const phraseSuggestions = getTypingSuggestions('i love');
  assert.ok(phraseSuggestions.some((s) => s.value === 'I love you so much ❤️' && s.kind === 'phrase'));
  const phraseApplied = applyChatSuggestion('i love', phraseSuggestions.find((s) => s.kind === 'phrase'));
  assert.equal(phraseApplied, 'I love you so much ❤️ ');
});

test('Chat Suggestions: quick replies adapt to active game and last partner message', () => {
  const unoReplies = getCoupleQuickReplies('uno', { text: 'Love you babe ❤️' });
  assert.equal(unoReplies[0], 'Love you more ❤️😘');
  assert.ok(unoReplies.includes('UNO time! 🃏'));

  const ludoReplies = getCoupleQuickReplies('ludo', { text: 'Your turn?' });
  assert.equal(ludoReplies[0], 'Rolling now! 🎲');
  assert.ok(ludoReplies.includes('Lucky 6! 🎲'));
});
