import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateHostId,
  computePinVerifier,
  deriveLoginLookupId,
  encryptLookupEmail,
  decryptLookupEmail,
  validateUsername,
  generateUniqueNumberTag,
  attachNumberToDisplayName,
  buildUniqueUsername,
  classifyLoginInput,
  createInitialBundle,
  applySimpleGameAction,
  applyUnoMove,
  drawPendingUnoCards,
  unflattenConnect4,
  applyQuizRating,
  finalizeQuizMatch,
  formatMatchSummaryForUser,
  applySnakesLaddersRollValue,
  SNL_LADDERS,
  SNL_SNAKES
} from '../public/js/sparkEngine.js';

test('Spark Engine: Host ID, PIN SHA-256 verifier, and username validation', async () => {
  const id1 = generateHostId();
  const id2 = generateHostId();
  assert.match(id1, /^DUO-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/);
  assert.notEqual(id1, id2);

  const v1 = await computePinVerifier(id1, '2468');
  const v2 = await computePinVerifier(id1, '9999');
  assert.equal(v1.length, 64);
  assert.notEqual(v1, v2);

  assert.equal(validateUsername('Alice_1'), 'alice_1');
  assert.equal(validateUsername('bad user!'), null);

  // Unique #number attachment & unique username builder
  const tag = generateUniqueNumberTag();
  assert.match(tag, /^\d{4}$/);
  assert.equal(attachNumberToDisplayName('Maya', '4829'), 'Maya #4829');
  assert.equal(attachNumberToDisplayName('Maya #9999', '4829'), 'Maya #4829');
  assert.equal(buildUniqueUsername('Maya Rose', '4829'), 'maya_rose_4829');

  // Login identifier classification (email or username + mandatory password)
  assert.deepEqual(classifyLoginInput('Alex@Example.com ', 'Secret123'), {
    ok: true,
    mode: 'email',
    email: 'alex@example.com'
  });
  assert.deepEqual(classifyLoginInput('@Maya_Love', 'Secret123'), {
    ok: true,
    mode: 'username',
    username: 'maya_love'
  });
  assert.equal(classifyLoginInput('maya_love', '').ok, false);
  assert.equal(classifyLoginInput('', 'Secret123').ok, false);
  assert.equal(classifyLoginInput('bad user!', 'Secret123').ok, false);
  assert.equal(classifyLoginInput('bad@email', 'Secret123').ok, false);
});

test('Spark Engine: Connect4 flatBoard unflatten & win, UNO pendingDraw isolation', () => {
  const players = [
    { userId: 'u1', displayName: 'Alice' },
    { userId: 'u2', displayName: 'Bob' }
  ];

  // Connect4
  const c4Bundle = createInitialBundle('connect4', players);
  let c4State = c4Bundle.publicState;
  for (let i = 0; i < 3; i++) {
    c4State = applySimpleGameAction('connect4', c4State, 'u1', { type: 'drop', col: i }).state;
    c4State = applySimpleGameAction('connect4', c4State, 'u2', { type: 'drop', col: i }).state;
  }
  const win = applySimpleGameAction('connect4', c4State, 'u1', { type: 'drop', col: 3 });
  assert.equal(win.matchEnded, true);
  const view = unflattenConnect4(win.state);
  assert.equal(view.board.length, 6);
  assert.equal(view.winningCells.length, 4);

  // UNO pendingDraws (ensures Partner A never reads Partner B's private hand)
  const unoBundle = createInitialBundle('uno', players);
  let uState = unoBundle.publicState;
  let aliceHand = unoBundle.privateHands.u1;
  let bobHand = unoBundle.privateHands.u2;
  aliceHand.push({ id: 'w4_test', color: 'wild', value: 'wild4' });

  const played = applyUnoMove({
    publicState: uState,
    myHand: aliceHand,
    userId: 'u1',
    action: { type: 'play', cardId: 'w4_test', chosenColor: 'red' }
  });
  assert.equal(played.state.pendingDraws.u2, 4);

  const bobDrawn = drawPendingUnoCards(played.state, bobHand, 'u2');
  assert.equal(bobDrawn.hand.length, 11);
  assert.equal(bobDrawn.state.pendingDraws.u2, 0);

  // Connect4 Win/Loss scoring
  assert.equal(win.state.matchResult.scoringMode, 'win_loss');
  assert.equal(win.state.matchResult.scores.u1.points, 100);
  assert.equal(win.state.matchResult.scores.u1.outcome, 'win');
  assert.equal(win.state.matchResult.scores.u2.points, 0);
  assert.equal(win.state.matchResult.scores.u2.outcome, 'loss');
  assert.match(formatMatchSummaryForUser('connect4', win.state, 'u1'), /WON \(\+100 pts/);
  assert.match(formatMatchSummaryForUser('connect4', win.state, 'u2'), /LOST \(0 pts/);
});

test('Spark Engine: Truth or Dare & Partner Quiz partner rating scoring, plus Ludo/UNO win-loss scoring', () => {
  const players = [
    { userId: 'u1', displayName: 'Alice' },
    { userId: 'u2', displayName: 'Bob' }
  ];

  // Truth or Dare: partner rates answer 1-5 stars
  let tod = createInitialBundle('truth_dare', players).publicState;
  assert.equal(tod.scoringMode, 'partner_rating');
  for (let r = 1; r <= 8; r++) {
    const activeUid = tod.players[tod.turnIndex].userId;
    const partnerUid = tod.players[1 - tod.turnIndex].userId;
    tod = applySimpleGameAction('truth_dare', tod, activeUid, { type: 'choose', choice: r % 2 === 0 ? 'dare' : 'truth' }).state;
    assert.throws(() => applySimpleGameAction('truth_dare', tod, activeUid, { type: 'rate', stars: 5 }), /partner/i);
    const stars = activeUid === 'u1' ? 5 : 3;
    const res = applySimpleGameAction('truth_dare', tod, partnerUid, { type: 'rate', stars });
    tod = res.state;
  }
  assert.equal(tod.status, 'finished');
  assert.equal(tod.winnerId, 'u1');
  assert.equal(tod.matchResult.scores.u1.points, 400);
  assert.equal(tod.matchResult.scores.u1.avgRating, 5);
  assert.equal(tod.matchResult.scores.u2.points, 240);
  assert.equal(tod.matchResult.scores.u2.avgRating, 3);
  assert.match(formatMatchSummaryForUser('truth_dare', tod, 'u1'), /WON \(400 pts, 5★ partner rating\)/);

  // Partner Quiz: partner rating + finalizeQuizMatch
  let quiz = createInitialBundle('quiz', players).publicState;
  quiz.phase = 'reveal';
  quiz.matchesCount = 4;
  quiz = applyQuizRating(quiz, 'u1', 5); // Bob gets +50
  quiz = applyQuizRating(quiz, 'u2', 4); // Alice gets +40
  assert.throws(() => applyQuizRating(quiz, 'u1', 3), /already rated/i);
  quiz = finalizeQuizMatch(quiz);
  assert.equal(quiz.status, 'finished');
  assert.equal(quiz.winnerId, 'u2');
  assert.equal(quiz.matchResult.scores.u2.points, 50);
  assert.equal(quiz.matchResult.scores.u1.points, 40);

  // Ludo Win/Loss scoring
  let ludo = createInitialBundle('ludo', players).publicState;
  ludo.players[0].tokens = [56, 56, 56, 55];
  ludo.dice = 1;
  ludo.phase = 'move';
  ludo.validTokenIndices = [3];
  const ludoWin = applySimpleGameAction('ludo', ludo, 'u1', { type: 'move', tokenIndex: 3 });
  assert.equal(ludoWin.matchEnded, true);
  assert.equal(ludoWin.state.matchResult.scoringMode, 'win_loss');
  assert.equal(ludoWin.state.matchResult.scores.u1.points, 100);
  assert.equal(ludoWin.state.matchResult.scores.u2.points, 0);

  // UNO Win/Loss scoring
  const uno = createInitialBundle('uno', players);
  uno.publicState.topCard = { id: 'top', color: 'red', value: '5' };
  uno.publicState.activeColor = 'red';
  const unoWin = applyUnoMove({
    publicState: uno.publicState,
    myHand: [{ id: 'last', color: 'red', value: '7' }],
    userId: 'u1',
    action: { type: 'play', cardId: 'last' }
  });
  assert.equal(unoWin.matchEnded, true);
  assert.equal(unoWin.state.matchResult.scoringMode, 'win_loss');
  assert.equal(unoWin.state.matchResult.scores.u1.points, 100);
  assert.equal(unoWin.state.matchResult.scores.u2.points, 0);
});

test('Spark Engine: Snakes & Ladders climbs ladders, slides snakes, honors 6 bonus roll, and scores Win/Loss at 100', () => {
  const players = [
    { userId: 'u1', displayName: 'Alice' },
    { userId: 'u2', displayName: 'Bob' }
  ];

  // Ensure ladder and snake endpoints never collide
  const allEndpoints = [...Object.keys(SNL_LADDERS), ...Object.values(SNL_LADDERS), ...Object.keys(SNL_SNAKES), ...Object.values(SNL_SNAKES)].map(Number);
  assert.equal(new Set(allEndpoints).size, allEndpoints.length);

  let snl = createInitialBundle('snakes_ladders', players).publicState;
  assert.equal(snl.scoringMode, 'win_loss');

  // Alice rolls 4 -> lands on ladder 4 -> climbs to 25, turn passes to Bob
  snl = applySnakesLaddersRollValue(snl, 'u1', 4).state;
  assert.equal(snl.players[0].position, 25);
  assert.equal(snl.lastMove.transitionType, 'ladder');
  assert.equal(snl.turnIndex, 1);

  // Bob rolls 6 -> tile 6 + bonus roll!
  snl = applySnakesLaddersRollValue(snl, 'u2', 6).state;
  assert.equal(snl.players[1].position, 6);
  assert.equal(snl.turnIndex, 1);

  // Bob at 24 rolls 3 -> lands on snake 27 -> slides to 5
  snl.players[1].position = 24;
  snl = applySnakesLaddersRollValue(snl, 'u2', 3).state;
  assert.equal(snl.players[1].position, 5);
  assert.equal(snl.lastMove.transitionType, 'snake');
  assert.equal(snl.turnIndex, 0);

  // Alice at 98 rolls 5 -> overshoots 100 -> stays at 98
  snl.players[0].position = 98;
  snl = applySnakesLaddersRollValue(snl, 'u1', 5).state;
  assert.equal(snl.players[0].position, 98);
  assert.equal(snl.turnIndex, 1);

  // Alice at 98 rolls exact 2 -> reaches 100 and wins (+100 pts / 0 pts)
  snl.turnIndex = 0;
  const winRes = applySnakesLaddersRollValue(snl, 'u1', 2);
  assert.equal(winRes.matchEnded, true);
  assert.equal(winRes.state.players[0].position, 100);
  assert.equal(winRes.state.matchResult.scoringMode, 'win_loss');
  assert.equal(winRes.state.matchResult.scores.u1.points, 100);
  assert.equal(winRes.state.matchResult.scores.u2.points, 0);
  assert.match(formatMatchSummaryForUser('snakes_ladders', winRes.state, 'u1'), /Snakes & Ladders • WON \(\+100 pts/);
});

test('Spark Engine: UNO variants (No Mercy +10 & KO, Flip Dark Side, All Wild 1-tap, 7-0 Chain)', () => {
  const players = [
    { userId: 'u1', displayName: 'Alice' },
    { userId: 'u2', displayName: 'Bob' }
  ];

  // 1. UNO No Mercy (+10) + 25-Card Mercy KO
  const nm = createInitialBundle('uno', players, { unoVariant: 'no_mercy' });
  assert.equal(nm.publicState.unoVariant, 'no_mercy');
  nm.publicState.players[1].cardCount = 16;
  const nmHit = applyUnoMove({
    publicState: nm.publicState,
    myHand: [{ id: 'w10', color: 'wild', value: 'wild10' }, { id: 'extra', color: 'red', value: '3' }],
    userId: 'u1',
    action: { type: 'play', cardId: 'w10', chosenColor: 'red' }
  });
  assert.equal(nmHit.state.pendingDraws.u2, 10);
  assert.equal(nmHit.state.players[1].cardCount, 26);
  assert.equal(nmHit.state.status, 'finished');
  assert.equal(nmHit.state.winnerId, 'u1');

  // 2. UNO Flip! toggles dark side and boosts Draw 1 -> +3
  const fl = createInitialBundle('uno', players, { unoVariant: 'uno_flip' });
  fl.publicState.topCard = { id: 't', color: 'blue', value: '4' };
  fl.publicState.activeColor = 'blue';
  const flipped = applyUnoMove({
    publicState: fl.publicState,
    myHand: [
      { id: 'f1', color: 'blue', value: 'flip' },
      { id: 'd1', color: 'blue', value: 'draw1' },
      { id: 'k1', color: 'green', value: '9' }
    ],
    userId: 'u1',
    action: { type: 'play', cardId: 'f1' }
  });
  assert.equal(flipped.state.flipSide, 'dark');
  assert.equal(flipped.state.turnIndex, 0);
  const darkDraw = applyUnoMove({
    publicState: flipped.state,
    myHand: flipped.hand,
    userId: 'u1',
    action: { type: 'play', cardId: 'd1' }
  });
  assert.equal(darkDraw.state.pendingDraws.u2, 3);

  // 3. UNO All Wild plays any card in 1 tap without needing chosenColor
  const aw = createInitialBundle('uno', players, { unoVariant: 'uno_all_wild' });
  assert.equal(aw.publicState.unoVariant, 'uno_all_wild');
  const awPlay = applyUnoMove({
    publicState: aw.publicState,
    myHand: [{ id: 'w6', color: 'wild', value: 'wild6' }, { id: 'w1', color: 'wild', value: 'wild' }],
    userId: 'u1',
    action: { type: 'play', cardId: 'w6' }
  });
  assert.equal(awPlay.state.pendingDraws.u2, 6);

  // 4. UNO 7-0 Chaos: playing 0 auto-chains 1 matching color card and keeps turn
  const u70 = createInitialBundle('uno', players, { unoVariant: 'uno_70' });
  u70.publicState.topCard = { id: 't70', color: 'green', value: '5' };
  u70.publicState.activeColor = 'green';
  const chainRes = applyUnoMove({
    publicState: u70.publicState,
    myHand: [
      { id: 'z1', color: 'green', value: '0' },
      { id: 'g9', color: 'green', value: '9' },
      { id: 'b2', color: 'blue', value: '2' }
    ],
    userId: 'u1',
    action: { type: 'play', cardId: 'z1' }
  });
  assert.equal(chainRes.hand.length, 1);
  assert.equal(chainRes.state.turnIndex, 0);
});

test('Spark Engine: New Couple Games (Hearts & Stars Tic-Tac-Toe, Memory Match Duo, Would You Rather)', () => {
  const players = [
    { userId: 'u1', displayName: 'Alice' },
    { userId: 'u2', displayName: 'Bob' }
  ];

  // 1. Tic-Tac-Toe best-of-3: Alice wins Round 1 and Round 2
  let ttt = createInitialBundle('tic_tac_toe', players).publicState;
  ttt = applySimpleGameAction('tic_tac_toe', ttt, 'u1', { type: 'mark', index: 0 }).state;
  ttt = applySimpleGameAction('tic_tac_toe', ttt, 'u2', { type: 'mark', index: 3 }).state;
  ttt = applySimpleGameAction('tic_tac_toe', ttt, 'u1', { type: 'mark', index: 1 }).state;
  ttt = applySimpleGameAction('tic_tac_toe', ttt, 'u2', { type: 'mark', index: 4 }).state;
  ttt = applySimpleGameAction('tic_tac_toe', ttt, 'u1', { type: 'mark', index: 2 }).state;
  assert.equal(ttt.phase, 'round_over');
  assert.equal(ttt.players[0].roundWins, 1);

  ttt = applySimpleGameAction('tic_tac_toe', ttt, 'u2', { type: 'nextRound' }).state;
  assert.equal(ttt.round, 2);
  assert.equal(ttt.turnIndex, 1); // Bob starts Round 2
  ttt = applySimpleGameAction('tic_tac_toe', ttt, 'u2', { type: 'mark', index: 6 }).state;
  ttt = applySimpleGameAction('tic_tac_toe', ttt, 'u1', { type: 'mark', index: 0 }).state;
  ttt = applySimpleGameAction('tic_tac_toe', ttt, 'u2', { type: 'mark', index: 7 }).state;
  ttt = applySimpleGameAction('tic_tac_toe', ttt, 'u1', { type: 'mark', index: 1 }).state;
  ttt = applySimpleGameAction('tic_tac_toe', ttt, 'u2', { type: 'mark', index: 5 }).state;
  const tttWin = applySimpleGameAction('tic_tac_toe', ttt, 'u1', { type: 'mark', index: 2 });
  assert.equal(tttWin.matchEnded, true);
  assert.equal(tttWin.state.winnerId, 'u1');
  assert.equal(tttWin.state.matchResult.scores.u1.points, 100);

  // 2. Memory Match Duo: deterministic match check & turn keeping
  let mem = createInitialBundle('memory_match', players).publicState;
  const pairMap = {};
  mem.cards.forEach((c, idx) => {
    pairMap[c.pair] = pairMap[c.pair] || [];
    pairMap[c.pair].push(idx);
  });
  const firstPair = Object.values(pairMap)[0];
  mem = applySimpleGameAction('memory_match', mem, 'u1', { type: 'flip', index: firstPair[0] }).state;
  mem = applySimpleGameAction('memory_match', mem, 'u1', { type: 'flip', index: firstPair[1] }).state;
  assert.equal(mem.players[0].pairs, 1);
  assert.equal(mem.turnIndex, 0);

  // Finish remaining 7 pairs for Bob -> Bob wins
  mem.turnIndex = 1;
  for (const pairIdxs of Object.values(pairMap).slice(1)) {
    mem = applySimpleGameAction('memory_match', mem, 'u2', { type: 'flip', index: pairIdxs[0] }).state;
    const res = applySimpleGameAction('memory_match', mem, 'u2', { type: 'flip', index: pairIdxs[1] });
    mem = res.state;
  }
  assert.equal(mem.status, 'finished');
  assert.equal(mem.winnerId, 'u2');
  assert.equal(mem.matchResult.scores.u2.points, 100);

  // 3. Would You Rather: 6 rounds with partner agree + rating
  let wyr = createInitialBundle('would_you_rather', players).publicState;
  assert.equal(wyr.scoringMode, 'partner_rating');
  for (let r = 1; r <= 6; r++) {
    const activeUid = wyr.players[wyr.turnIndex].userId;
    const partnerUid = wyr.players[1 - wyr.turnIndex].userId;
    wyr = applySimpleGameAction('would_you_rather', wyr, activeUid, { type: 'choose', option: 'A' }).state;
    wyr = applySimpleGameAction('would_you_rather', wyr, partnerUid, {
      type: 'rate',
      agree: activeUid === 'u1',
      stars: activeUid === 'u1' ? 5 : 3
    }).state;
  }
  assert.equal(wyr.status, 'finished');
  assert.equal(wyr.winnerId, 'u1');
  assert.equal(wyr.matchResult.scores.u1.points, 345);
  assert.equal(wyr.matchResult.scores.u2.points, 180);
});

test('Spark Engine Privacy: encrypted login_lookup v2 hides email and rejects wrong password', async () => {
  const id1 = await deriveLoginLookupId('Maya_4829', 'StrongPass!1');
  const id2 = await deriveLoginLookupId('Maya_4829', 'WrongPass!2');
  assert.match(id1, /^[0-9a-f]{64}$/);
  assert.match(id2, /^[0-9a-f]{64}$/);
  assert.notEqual(id1, id2);

  const enc = await encryptLookupEmail('Maya_4829', 'StrongPass!1', 'Maya@Example.com');
  assert.equal(enc.v, 2);
  assert.equal(enc.ct.includes('maya'), false);
  assert.equal(enc.ct.includes('example'), false);

  const decrypted = await decryptLookupEmail('maya_4829', 'StrongPass!1', enc);
  assert.equal(decrypted, 'maya@example.com');

  const wrongPw = await decryptLookupEmail('maya_4829', 'WrongPass!2', enc);
  assert.equal(wrongPw, null);
});
