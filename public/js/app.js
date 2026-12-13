import {
  getFirebaseServices,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  doc,
  collection,
  query,
  orderBy,
  limit,
  onSnapshot,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  addDoc,
  deleteDoc,
  runTransaction,
  writeBatch
} from './firebase-client.js?v=20261205-21';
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
  validateDisplayName,
  validateHostId,
  createInitialBundle,
  UNO_VARIANTS,
  applySimpleGameAction,
  applyUnoMove,
  drawPendingUnoCards,
  unflattenConnect4,
  applyQuizRating,
  finalizeQuizMatch,
  formatMatchSummaryForUser
} from './sparkEngine.js?v=20261205-27';
import {
  PartnerCallManager,
  loadSavedTurnConfig,
  saveTurnConfig,
  clearTurnConfig,
  runNetworkRelaySelfTest
} from './webrtc.js?v=20261205-32';
import { renderLudo } from './games/ludo.js?v=20261206-2';
import { renderQuiz } from './games/quiz.js?v=20261205-25';
import { renderUno } from './games/uno.js?v=20261205-25';
import { renderConnect4 } from './games/connect4.js?v=20261205-25';
import { renderTruthOrDare } from './games/truthOrDare.js?v=20261205-25';
import { renderSnakesAndLadders } from './games/snakesAndLadders.js?v=20261206-2';
import { renderTicTacToe } from './games/ticTacToe.js?v=20261206-2';
import { renderMemoryMatch } from './games/memoryMatch.js?v=20261206-2';
import { renderWouldYouRather } from './games/wouldYouRather.js?v=20261205-25';
import {
  isSoundEnabled,
  toggleSound,
  unlockAudio,
  playWinFanfareSound,
  playIncomingRingPulse,
  playCallConnectedChime
} from './games/soundEffects.js?v=20261205-32';
import {
  getCoupleQuickReplies,
  getTypingSuggestions,
  applyChatSuggestion
} from './chatSuggestions.js?v=20261205-34';

const GAME_LIST = [
  {
    id: 'ludo',
    name: 'Couple Ludo',
    subtitle: 'Win/Loss scored (+100 win) • 2-player head-to-head race',
    poster: '/images/games/ludo.jpg?v=20261205-18'
  },
  {
    id: 'snakes_ladders',
    name: 'Snakes & Ladders',
    subtitle: 'Win/Loss scored (+100 win) • Climb ladders & dodge snakes to 100',
    poster: '/images/games/snakes_ladders.jpg?v=20261205-18'
  },
  {
    id: 'uno',
    name: 'Couple UNO',
    subtitle: 'Classic, +10 No Mercy, Reverse Rush, Flip!, All Wild & 7-0 • Win/Loss (+100)',
    poster: '/images/games/uno.jpg?v=20261205-18'
  },
  {
    id: 'tic_tac_toe',
    name: 'Hearts & Stars',
    subtitle: 'Best-of-3 Tic-Tac-Toe • Win/Loss scored (+100 win, +50 draw)',
    poster: '/images/games/tic_tac_toe.svg?v=20261205-25'
  },
  {
    id: 'memory_match',
    name: 'Memory Match Duo',
    subtitle: 'Flip 8 couple icon pairs • Streak turns & Win/Loss (+100 win)',
    poster: '/images/games/memory_match.svg?v=20261205-25'
  },
  {
    id: 'would_you_rather',
    name: 'Would You Rather',
    subtitle: '6 romantic couple choices • Partner Agree bonus & 1–5★ rating',
    poster: '/images/games/would_you_rather.jpg?v=20261205-25'
  },
  {
    id: 'quiz',
    name: 'Partner Quiz',
    subtitle: 'Partner-rated answers & sync % • Rate each round 1–5★',
    poster: '/images/games/quiz.jpg?v=20261205-18'
  },
  {
    id: 'connect4',
    name: 'Connect Four',
    subtitle: 'Win/Loss scored (+100 win, +50 draw) • 4-in-a-row',
    poster: '/images/games/connect4.jpg?v=20261205-18'
  },
  {
    id: 'truth_dare',
    name: 'Truth or Dare',
    subtitle: 'Partner-rated answers • Partner scores your turn 1–5★',
    poster: '/images/games/truth_dare.jpg?v=20261205-18'
  }
];

const UNO_VARIANT_POSTERS = {
  classic: '/images/games/uno.jpg?v=20261205-24',
  no_mercy: '/images/games/uno_no_mercy.jpg?v=20261205-24',
  uno_reverse: '/images/games/uno_reverse.jpg?v=20261205-24',
  uno_flip: '/images/games/uno_flip.jpg?v=20261205-24',
  uno_all_wild: '/images/games/uno_all_wild.jpg?v=20261205-24',
  uno_70: '/images/games/uno_70.jpg?v=20261205-24'
};

const GAME_RENDERERS = {
  ludo: renderLudo,
  snakes_ladders: renderSnakesAndLadders,
  quiz: renderQuiz,
  uno: renderUno,
  connect4: renderConnect4,
  truth_dare: renderTruthOrDare,
  tic_tac_toe: renderTicTacToe,
  memory_match: renderMemoryMatch,
  would_you_rather: renderWouldYouRather
};

const { auth, db, configured, initError } = getFirebaseServices();

const state = {
  authUser: null,
  profile: null,
  subscribedUid: null,
  selectedGameType: 'ludo',
  selectedUnoVariant: 'classic',
  activeHostId: null,
  room: null,
  myPrivateData: null,
  chatMessages: [],
  recentMatches: [],
  unsubUser: null,
  unsubMatches: null,
  unsubRoom: null,
  unsubPrivate: null,
  unsubChat: null,
  unsubSignals: null,
  handledSignals: new Set(),
  recordedMatchKeys: new Set(),
  celebratedMatchKeys: new Set(),
  winCelebrationTimer: null,
  migratingToHostId: null,
  drawingPendingUno: false,
  actionWriteQueue: Promise.resolve(),
  pendingWritesCount: 0,
  isRegistering: false,
  pendingJoinHostId: null,
  regUniqueTag: generateUniqueNumberTag(),
  replyTarget: null,
  signalSeq: 0,
  callUiMode: 'docked',
  callTimerSec: 0,
  callTimerInterval: null,
  activeCallPartnerUid: null,
  migrationWaiters: [],
  ringtoneInterval: null,
  micMonitorStop: null,
  chatOpen: false,
  chatUnreadCount: 0,
  seenChatIds: new Set(),
  chatPeekTimer: null
};

const el = (id) => document.getElementById(id);

function showToast(msg, isOk = false) {
  const banner = el('toastBanner');
  banner.textContent = msg;
  banner.className = isOk ? 'toast ok' : 'toast';
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => banner.classList.add('hidden'), 5000);
}

function setView(viewName) {
  el('authView').classList.toggle('hidden', viewName !== 'auth');
  el('lobbyView').classList.toggle('hidden', viewName !== 'lobby');
  el('roomView').classList.toggle('hidden', viewName !== 'room');
  const heartsBg = el('bgHearts');
  if (heartsBg) {
    heartsBg.classList.toggle('hidden', viewName === 'room');
  }
}

function initBgHearts() {
  const container = el('bgHearts');
  if (!container || container.childElementCount > 0) return;
  const presets = [
    { left: 4, size: 18, floatSec: 11.5, blinkSec: 1.5, delay: -2.0, color: '#7A9E7E' },
    { left: 9, size: 26, floatSec: 14.2, blinkSec: 2.1, delay: -8.4, color: '#E07A5F' },
    { left: 15, size: 15, floatSec: 9.8, blinkSec: 1.3, delay: -4.2, color: '#A3C4A8' },
    { left: 21, size: 30, floatSec: 15.5, blinkSec: 2.4, delay: -11.0, color: '#F2B5A4' },
    { left: 27, size: 20, floatSec: 12.0, blinkSec: 1.7, delay: -6.1, color: '#7A9E7E' },
    { left: 33, size: 16, floatSec: 10.4, blinkSec: 1.4, delay: -1.5, color: '#E07A5F' },
    { left: 39, size: 28, floatSec: 13.8, blinkSec: 2.2, delay: -9.7, color: '#A3C4A8' },
    { left: 45, size: 14, floatSec: 9.5, blinkSec: 1.25, delay: -5.3, color: '#5E8B63' },
    { left: 51, size: 24, floatSec: 12.8, blinkSec: 1.9, delay: -3.6, color: '#E07A5F' },
    { left: 57, size: 32, floatSec: 16.0, blinkSec: 2.5, delay: -12.4, color: '#7A9E7E' },
    { left: 63, size: 17, floatSec: 10.9, blinkSec: 1.45, delay: -7.2, color: '#F2B5A4' },
    { left: 69, size: 25, floatSec: 13.4, blinkSec: 2.0, delay: -2.8, color: '#A3C4A8' },
    { left: 75, size: 19, floatSec: 11.2, blinkSec: 1.6, delay: -9.1, color: '#E07A5F' },
    { left: 81, size: 29, floatSec: 14.8, blinkSec: 2.3, delay: -5.9, color: '#7A9E7E' },
    { left: 87, size: 16, floatSec: 10.1, blinkSec: 1.35, delay: -4.0, color: '#D99B66' },
    { left: 92, size: 23, floatSec: 12.5, blinkSec: 1.8, delay: -10.5, color: '#A3C4A8' },
    { left: 12, size: 22, floatSec: 13.0, blinkSec: 1.75, delay: -12.1, color: '#E07A5F' },
    { left: 48, size: 21, floatSec: 11.8, blinkSec: 1.55, delay: -8.0, color: '#7A9E7E' },
    { left: 72, size: 27, floatSec: 15.0, blinkSec: 2.15, delay: -1.1, color: '#F2B5A4' },
    { left: 95, size: 15, floatSec: 10.6, blinkSec: 1.4, delay: -6.7, color: '#5E8B63' }
  ];
  const heartSvg =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>';
  const frag = document.createDocumentFragment();
  for (let i = 0; i < presets.length; i += 1) {
    const p = presets[i];
    const outer = document.createElement('span');
    outer.className = 'floating-heart';
    outer.style.left = `${p.left}%`;
    outer.style.width = `${p.size}px`;
    outer.style.height = `${p.size}px`;
    outer.style.animationDuration = `${p.floatSec}s`;
    outer.style.animationDelay = `${p.delay}s`;

    const inner = document.createElement('span');
    inner.className = 'floating-heart-inner';
    inner.style.color = p.color;
    inner.style.animationDuration = `${p.blinkSec}s`;
    inner.style.animationDelay = `${(p.delay / 3).toFixed(2)}s`;
    inner.innerHTML = heartSvg;

    outer.appendChild(inner);
    frag.appendChild(outer);
  }
  container.appendChild(frag);
}

function updateTopbar() {
  const chip = el('userChip');
  if (state.profile) {
    chip.classList.remove('hidden');
    el('userDisplayName').textContent = `${state.profile.displayName} (@${state.profile.username})`;
  } else if (state.authUser) {
    chip.classList.remove('hidden');
    el('userDisplayName').textContent = state.authUser.email || 'Setting up profile...';
  } else {
    chip.classList.add('hidden');
  }
}

async function logSecurityEvent(uid, eventType, detail = '') {
  if (!db || !uid) return;
  try {
    await addDoc(collection(db, 'users', uid, 'security_events'), {
      eventType,
      detail: String(detail).slice(0, 240),
      createdAt: Date.now()
    });
  } catch (_err) {
    // Best-effort audit logging
  }
}

async function recordMatchIfFinished(hostId, roomData) {
  const uid = state.authUser ? state.authUser.uid : null;
  if (!db || !uid || !hostId || !roomData || !roomData.gameState) return;
  if (roomData.gameState.status !== 'finished') return;
  const matchKey = `${hostId}_${roomData.gameType}`;
  if (state.recordedMatchKeys.has(matchKey)) return;
  state.recordedMatchKeys.add(matchKey);

  try {
    const matchRef = doc(db, 'users', uid, 'matches', matchKey);
    const existing = await getDoc(matchRef);
    if (existing.exists()) return;
    await setDoc(matchRef, {
      gameType: roomData.gameType,
      winnerId: roomData.gameState.winnerId || null,
      summary: formatMatchSummaryForUser(roomData.gameType, roomData.gameState, uid).slice(0, 200),
      playedAt: Date.now()
    });
  } catch (_err) {
    // Ignore duplicate / best-effort history error
  }
}

async function deleteSubcollection(parentRef, subName) {
  const snap = await getDocs(collection(parentRef, subName));
  if (snap.empty) return;
  const batch = writeBatch(db);
  snap.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
}

async function cleanupRoomDocs(hostId) {
  const roomRef = doc(db, 'rooms', hostId);
  await Promise.all([
    deleteSubcollection(roomRef, 'chat').catch(() => {}),
    deleteSubcollection(roomRef, 'signals').catch(() => {}),
    deleteSubcollection(roomRef, 'private').catch(() => {}),
    deleteSubcollection(roomRef, 'pin_check').catch(() => {})
  ]);
  await deleteDoc(roomRef).catch(() => {});
}

function renderGamePicker() {
  const grid = el('gamePickerGrid');
  const prevScrollLeft = grid.scrollLeft || 0;
  grid.innerHTML = '';
  const select = el('switchGameSelect');
  select.innerHTML = '';

  for (const g of GAME_LIST) {
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = `game-tile${state.selectedGameType === g.id ? ' selected' : ''}`;

    if (g.poster) {
      const posterWrap = document.createElement('div');
      posterWrap.className = 'game-tile-poster';
      const img = document.createElement('img');
      img.src = g.poster;
      img.alt = `${g.name} poster`;
      img.loading = 'lazy';
      img.decoding = 'async';
      posterWrap.appendChild(img);
      tile.appendChild(posterWrap);
    }

    const body = document.createElement('div');
    body.className = 'game-tile-body';

    const title = document.createElement('span');
    title.className = 'game-tile-title';
    title.textContent = g.name;
    body.appendChild(title);

    const sub = document.createElement('span');
    sub.className = 'game-tile-sub';
    sub.textContent = g.subtitle;
    body.appendChild(sub);

    tile.appendChild(body);

    tile.addEventListener('click', () => {
      state.selectedGameType = g.id;
      renderGamePicker();
    });
    grid.appendChild(tile);

    const opt = document.createElement('option');
    opt.value = g.id;
    opt.textContent = g.name;
    select.appendChild(opt);
  }
  grid.scrollLeft = prevScrollLeft;

  renderUnoVariantPicker();
}

function renderUnoVariantPicker() {
  const section = el('unoVariantSection');
  const grid = el('unoVariantGrid');
  const submitBtn = el('createRoomSubmitBtn');
  const roomUnoSelect = el('switchUnoVariantSelect');

  if (roomUnoSelect && roomUnoSelect.options.length === 0) {
    for (const v of Object.values(UNO_VARIANTS)) {
      const opt = document.createElement('option');
      opt.value = v.id;
      opt.textContent = v.name;
      roomUnoSelect.appendChild(opt);
    }
  }

  const isUno = state.selectedGameType === 'uno';
  if (section) {
    section.classList.toggle('hidden', !isUno);
  }

  if (grid) {
    const prevScroll = grid.scrollLeft || 0;
    grid.innerHTML = '';
    for (const v of Object.values(UNO_VARIANTS)) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `uno-variant-card${state.selectedUnoVariant === v.id ? ' selected' : ''}`;

      const posterUrl = UNO_VARIANT_POSTERS[v.id] || '/images/games/uno.jpg?v=20261205-24';
      const posterWrap = document.createElement('div');
      posterWrap.className = 'uno-variant-poster';
      const img = document.createElement('img');
      img.src = posterUrl;
      img.alt = `${v.name} thumbnail`;
      img.loading = 'lazy';
      img.decoding = 'async';
      posterWrap.appendChild(img);
      card.appendChild(posterWrap);

      const body = document.createElement('div');
      body.className = 'uno-variant-body';

      const top = document.createElement('div');
      top.className = 'uno-variant-top';
      const title = document.createElement('span');
      title.className = 'uno-variant-name';
      title.textContent = v.name;
      const badge = document.createElement('span');
      badge.className = 'uno-variant-badge';
      badge.textContent = v.badge;
      top.appendChild(title);
      top.appendChild(badge);
      body.appendChild(top);

      const desc = document.createElement('span');
      desc.className = 'uno-variant-sub';
      desc.textContent = v.summary;
      body.appendChild(desc);

      card.appendChild(body);

      card.addEventListener('click', () => {
        state.selectedUnoVariant = v.id;
        renderUnoVariantPicker();
      });
      grid.appendChild(card);
    }
    grid.scrollLeft = prevScroll;
  }

  if (submitBtn) {
    if (isUno) {
      const chosen = UNO_VARIANTS[state.selectedUnoVariant] || UNO_VARIANTS.classic;
      submitBtn.textContent = `Start ${chosen.name}`;
    } else {
      const gInfo = GAME_LIST.find((g) => g.id === state.selectedGameType);
      submitBtn.textContent = gInfo ? `Start ${gInfo.name}` : 'Start Game';
    }
  }
}

function renderRecentMatches(matches) {
  const box = el('recentMatchesList');
  box.innerHTML = '';
  if (!matches || matches.length === 0) {
    box.textContent = 'No couple matches played yet.';
    return;
  }

  let wins = 0;
  let losses = 0;
  let draws = 0;
  let totalPts = 0;
  for (const m of matches) {
    const s = String(m.summary || '');
    if (/\bWON\b/.test(s)) wins += 1;
    else if (/\bLOST\b/.test(s)) losses += 1;
    else if (/\bDRAW\b|\bTIE\b/.test(s)) draws += 1;
    const ptsMatch = s.match(/([+-]?\d+)\s*pts/);
    if (ptsMatch) totalPts += Number(ptsMatch[1]);
  }

  const summaryBar = document.createElement('div');
  summaryBar.className = 'player-pill recent-summary-pill';
  summaryBar.textContent = `Total Score: ${totalPts} pts • ${wins}W / ${losses}L${draws ? ` / ${draws}D` : ''}`;
  box.appendChild(summaryBar);

  const scrollBox = document.createElement('div');
  scrollBox.className = 'recent-scroll-box';

  for (const m of matches) {
    const rawSummary = String(m.summary || m.gameType || 'Match completed');
    const isWin = /\bWON\b/.test(rawSummary);
    const isLoss = /\bLOST\b/.test(rawSummary);
    const isDraw = /\bDRAW\b|\bTIE\b/.test(rawSummary);

    const item = document.createElement('div');
    item.className = `recent-item${isWin ? ' is-win' : isLoss ? ' is-loss' : isDraw ? ' is-draw' : ''}`;

    const topRow = document.createElement('div');
    topRow.className = 'recent-item-top';

    if (isWin || isLoss || isDraw) {
      const badge = document.createElement('span');
      badge.className = `recent-outcome-badge ${isWin ? 'win' : isLoss ? 'loss' : 'draw'}`;
      badge.textContent = isWin ? 'WON' : isLoss ? 'LOST' : 'DRAW';
      topRow.appendChild(badge);
    }

    const titleEl = document.createElement('span');
    titleEl.className = 'recent-item-title';
    titleEl.textContent = rawSummary;
    topRow.appendChild(titleEl);
    item.appendChild(topRow);

    const dateEl = document.createElement('div');
    dateEl.className = 'recent-item-date';
    dateEl.textContent = m.playedAt ? new Date(m.playedAt).toLocaleString() : '';
    item.appendChild(dateEl);

    scrollBox.appendChild(item);
  }
  box.appendChild(scrollBox);
}

function syncRemoteVideoUi(stream) {
  const remoteVideo = el('remoteVideo');
  const activeStream = stream || remoteVideo.srcObject;
  if (!activeStream) return;
  const peerCamOff = Boolean(callManager && callManager.peerMediaState && callManager.peerMediaState.camMuted);
  const liveVideoTracks = activeStream.getVideoTracks().filter((t) => t.readyState === 'live');
  const hasActiveVideo = !peerCamOff && (liveVideoTracks.some((t) => !t.muted) || remoteVideo.videoWidth > 0);
  el('remotePlaceholder').classList.toggle('hidden', hasActiveVideo);
  if (!hasActiveVideo) {
    if (peerCamOff) {
      el('remotePlaceholderLabel').textContent = 'Partner camera off • Voice live';
    } else {
      el('remotePlaceholderLabel').textContent =
        liveVideoTracks.length > 0 ? 'Connecting partner video...' : 'Partner on encrypted voice call';
    }
  }
}

function primeMediaPlaybackForCall() {
  primeAudioContextForAutoplay();
  unlockAudio();
  const remoteVideo = el('remoteVideo');
  if (remoteVideo && remoteVideo.paused && !remoteVideo.srcObject) {
    try {
      const p = remoteVideo.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_err) {
      // Ignore
    }
  }
}

function stopIncomingRingtone() {
  if (state.ringtoneInterval) {
    clearInterval(state.ringtoneInterval);
    state.ringtoneInterval = null;
  }
}

function startIncomingRingtone() {
  stopIncomingRingtone();
  playIncomingRingPulse();
  state.ringtoneInterval = setInterval(() => {
    if (!callManager.callActive && !el('incomingCallBar').classList.contains('hidden')) {
      playIncomingRingPulse();
    } else {
      stopIncomingRingtone();
    }
  }, 2400);
}

function stopMicLevelMonitor() {
  if (typeof state.micMonitorStop === 'function') {
    state.micMonitorStop();
    state.micMonitorStop = null;
  }
  document.querySelectorAll('.call-mic-btn').forEach((btn) => btn.classList.remove('mic-speaking'));
  const strip = el('miniCallStrip');
  if (strip) strip.classList.remove('is-speaking');
}

function startMicLevelMonitor(stream) {
  stopMicLevelMonitor();
  if (!stream || typeof stream.getAudioTracks !== 'function' || stream.getAudioTracks().length === 0) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.65;
    // Read-only monitor: never connect analyser to ctx.destination so there is zero local echo
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);
    let stopped = false;

    const timer = setInterval(() => {
      if (stopped || !callManager.callActive) return;
      const muted = Boolean(callManager.micMuted);
      let speaking = false;
      if (!muted) {
        analyser.getByteFrequencyData(data);
        let peak = 0;
        for (let i = 0; i < data.length; i += 1) {
          if (data[i] > peak) peak = data[i];
        }
        speaking = peak > 18;
      }
      document.querySelectorAll('.call-mic-btn').forEach((btn) => {
        btn.classList.toggle('mic-speaking', speaking);
      });
      const strip = el('miniCallStrip');
      if (strip) strip.classList.toggle('is-speaking', speaking);
    }, 140);

    state.micMonitorStop = () => {
      stopped = true;
      clearInterval(timer);
      try { source.disconnect(); } catch (_e) { /* ignore */ }
      try { analyser.disconnect(); } catch (_e) { /* ignore */ }
      try { ctx.close(); } catch (_e) { /* ignore */ }
    };
  } catch (_err) {
    // Ignore unsupported AnalyserNode environments
  }
}

function syncE2eeModalUi(info) {
  const data = info || (typeof callManager.getEncryptionInfo === 'function' ? callManager.getEncryptionInfo() : null);
  if (!data) return;
  const statusEl = el('e2eeStatusText');
  const cipherEl = el('e2eeCipherText');
  const codeEl = el('e2eeSafetyCodeText');
  const pillEl = el('e2eeInfoBtn');
  if (statusEl) {
    statusEl.textContent = data.ecdhVerified
      ? 'Verified End-to-End Encrypted (Live)'
      : data.active
      ? 'End-to-End Encrypted (DTLS-SRTP)'
      : 'Ready (DTLS-SRTP + ECDH P-256)';
  }
  if (cipherEl) cipherEl.textContent = data.cipher || 'DTLS-SRTP + ECDH P-256';
  if (codeEl) {
    codeEl.textContent = data.safetyCode || (data.active ? 'Deriving verification code...' : 'Start or join a call to generate');
  }
  if (pillEl) {
    pillEl.title = data.safetyCode
      ? `E2EE Verified • Code: ${data.safetyCode} (tap to inspect)`
      : 'End-to-End Encrypted (DTLS-SRTP + ECDH P-256) — tap to verify';
  }
}

function primeAudioContextForAutoplay() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      const ctx = primeAudioContextForAutoplay._ctx || new AudioCtx();
      primeAudioContextForAutoplay._ctx = ctx;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
    }
  } catch (_err) {
    // Ignore
  }
}

function resolvePartnerMigrationWaiters() {
  if (!state.room || !Array.isArray(state.room.players) || state.room.players.length < 2) return;
  while (state.migrationWaiters.length > 0) {
    const fn = state.migrationWaiters.shift();
    try { fn(); } catch (_e) { /* ignore */ }
  }
}

function waitForPartnerInActiveRoom(timeoutMs = 8000) {
  const uid = state.authUser ? state.authUser.uid : null;
  const partner = (state.room && state.room.players) ? state.room.players.find((p) => p.userId !== uid) : null;
  if (partner) return Promise.resolve(partner);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Waiting for partner to sync into new game room.'));
    }, timeoutMs);
    state.migrationWaiters.push(() => {
      clearTimeout(timer);
      const p = (state.room && state.room.players) ? state.room.players.find((x) => x.userId !== uid) : null;
      if (p) resolve(p);
      else reject(new Error('Partner not in room'));
    });
  });
}

function ensurePartnerPresentForCall() {
  const uid = state.authUser ? state.authUser.uid : null;
  const partner = (state.room && state.room.players) ? state.room.players.find((p) => p.userId !== uid) : null;
  if (!partner) {
    throw new Error('Wait for your partner to join before starting a call.');
  }
  state.activeCallPartnerUid = partner.userId;
  return partner;
}

// WebRTC Partner Call Manager (signaling over Firestore /rooms/{hostId}/signals)
const callManager = new PartnerCallManager({
  sendSignal: async (signalType, payload) => {
    if (!db || !state.authUser) {
      throw new Error('Room connection not ready');
    }
    let partner = null;
    try {
      partner = ensurePartnerPresentForCall();
    } catch (err) {
      if (state.activeCallPartnerUid && (callManager.callActive || signalType === 'call_end')) {
        partner = await waitForPartnerInActiveRoom(8000);
      } else {
        throw err;
      }
    }
    if (!state.activeHostId) {
      throw new Error('Room connection not ready');
    }
    state.signalSeq = (state.signalSeq + 1) % 1000;
    await addDoc(collection(db, 'rooms', state.activeHostId, 'signals'), {
      fromUid: state.authUser.uid,
      toUid: partner.userId,
      signalType,
      payload: payload ? JSON.parse(JSON.stringify(payload)) : null,
      createdAt: Date.now() * 1000 + state.signalSeq
    });
  },
  getIsPolitePeer: () => {
    const uid = state.authUser ? state.authUser.uid : null;
    const partner = (state.room && state.room.players) ? state.room.players.find((p) => p.userId !== uid) : null;
    const partnerUid = (partner && partner.userId) || state.activeCallPartnerUid;
    return Boolean(uid && partnerUid && uid < partnerUid);
  },
  onStatusChange: (text) => {
    el('rtcStatusText').textContent = text;
    if (String(text || '').indexOf('Connected') === 0) {
      const wasStarting = !state.callTimerInterval;
      startCallTimer();
      stopIncomingRingtone();
      if (wasStarting) playCallConnectedChime();
    }
    syncMiniCallLabel();
  },
  onEncryptionReady: (info) => {
    syncE2eeModalUi(info);
  },
  onPeerMediaState: (mediaState) => {
    const micBadge = el('remoteMicMutedBadge');
    if (micBadge) {
      micBadge.classList.toggle('hidden', !mediaState.micMuted);
    }
    syncRemoteVideoUi();
  },
  onConnectionIssue: ({ failed, noRelay }) => {
    el('retryCallBtn').classList.toggle('hidden', !failed);
    const relayBtn = el('openTurnModalBtn');
    relayBtn.classList.toggle('btn-danger', Boolean(failed && noRelay));
    relayBtn.classList.toggle('btn-ghost', !(failed && noRelay));
    if (failed && noRelay && !state.notifiedRelayWarning) {
      state.notifiedRelayWarning = true;
      showToast('Cross-network TURN relay unavailable. Tap "Relay" to add a free Metered TURN API URL.');
    }
    if (!failed) {
      state.notifiedRelayWarning = false;
    }
  },
  onLocalStream: (stream, hasVideo) => {
    const localVideo = el('localVideo');
    localVideo.srcObject = stream;
    localVideo.muted = true;
    localVideo.classList.toggle('hidden', !hasVideo);
    if (hasVideo) {
      localVideo.play().catch(() => {});
    }
    startMicLevelMonitor(stream);
    updateCallButtons(true, hasVideo);
  },
  onRemoteStream: (stream) => {
    const remoteVideo = el('remoteVideo');
    const curTracks = (remoteVideo.srcObject && typeof remoteVideo.srcObject.getTracks === 'function')
      ? remoteVideo.srcObject.getTracks()
      : [];
    const curIds = curTracks.map((t) => t.id).sort().join(',');
    const nextIds = stream.getTracks().map((t) => t.id).sort().join(',');
    if (!remoteVideo.srcObject || curIds !== nextIds) {
      remoteVideo.srcObject = stream;
    }
    remoteVideo.muted = false;
    remoteVideo.volume = 1;
    syncRemoteVideoUi(stream);
    remoteVideo.play().then(() => {
      el('enableMediaBtn').classList.add('hidden');
      const miniPlay = el('miniEnableMediaBtn');
      if (miniPlay) miniPlay.classList.add('hidden');
    }).catch(() => {
      el('enableMediaBtn').classList.remove('hidden');
      const miniPlay = el('miniEnableMediaBtn');
      if (miniPlay) miniPlay.classList.remove('hidden');
    });
  },
  onIncomingCall: ({ video }) => {
    const uid = state.authUser ? state.authUser.uid : null;
    const partner = (state.room && state.room.players) ? state.room.players.find((p) => p.userId !== uid) : null;
    if (partner) state.activeCallPartnerUid = partner.userId;
    el('incomingCallText').textContent = video
      ? `${(partner && partner.displayName) || 'Partner'} — Video Call`
      : `${(partner && partner.displayName) || 'Partner'} — Voice Call`;
    el('incomingCallBar').classList.remove('hidden');
    const card = el('callCard');
    if (card && !callManager.callActive) {
      card.classList.add('call-ringing-float');
    }
    startIncomingRingtone();
  },
  onCallEnded: () => {
    stopCallTimer();
    stopIncomingRingtone();
    stopMicLevelMonitor();
    state.activeCallPartnerUid = null;
    setCallUiMode('docked');
    const card = el('callCard');
    if (card) card.classList.remove('call-ringing-float');
    el('remoteVideo').srcObject = null;
    el('localVideo').srcObject = null;
    el('localVideo').classList.add('hidden');
    el('enableMediaBtn').classList.add('hidden');
    const miniPlay = el('miniEnableMediaBtn');
    if (miniPlay) miniPlay.classList.add('hidden');
    const micBadge = el('remoteMicMutedBadge');
    if (micBadge) micBadge.classList.add('hidden');
    el('retryCallBtn').classList.add('hidden');
    el('openTurnModalBtn').classList.remove('btn-danger');
    el('openTurnModalBtn').classList.add('btn-ghost');
    state.notifiedRelayWarning = false;
    el('remotePlaceholder').classList.remove('hidden');
    el('remotePlaceholderLabel').textContent = 'Partner camera off / idle';
    el('incomingCallBar').classList.add('hidden');
    syncE2eeModalUi();
    updateCallButtons(false, false);
  }
});

function formatCallDuration(secs) {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function syncMiniCallLabel() {
  const lbl = el('miniCallLabel');
  const timerPill = el('callTimerBadge');
  const tStr = formatCallDuration(state.callTimerSec || 0);
  if (timerPill) {
    timerPill.textContent = tStr;
    timerPill.classList.toggle('hidden', !callManager.callActive);
  }
  if (lbl) {
    const kind = callManager.isVideoCall && !callManager.camMuted ? 'Video Live' : 'Voice Live';
    lbl.textContent = `${kind} • ${tStr}`;
  }
}

function startCallTimer() {
  if (state.callTimerInterval) return;
  state.callTimerSec = 0;
  syncMiniCallLabel();
  state.callTimerInterval = setInterval(() => {
    state.callTimerSec += 1;
    syncMiniCallLabel();
  }, 1000);
}

function stopCallTimer() {
  if (state.callTimerInterval) {
    clearInterval(state.callTimerInterval);
    state.callTimerInterval = null;
  }
  state.callTimerSec = 0;
  syncMiniCallLabel();
}

function clearCallCardDragPosition(card) {
  if (!card) return;
  card.style.left = '';
  card.style.top = '';
  card.style.right = '';
  card.style.bottom = '';
}

function setCallUiMode(mode) {
  const next = mode === 'pip' || mode === 'mini' ? mode : 'docked';
  state.callUiMode = next;
  const card = el('callCard');
  const strip = el('miniCallStrip');
  const floatBtn = el('floatCallBtn');
  const miniBtn = el('miniCallBtn');
  if (!card) return;

  card.classList.remove('call-mode-pip', 'call-mode-mini', 'call-ringing-float');
  if (next === 'docked') {
    clearCallCardDragPosition(card);
  } else if (next === 'pip') {
    card.classList.add('call-mode-pip');
  } else if (next === 'mini') {
    clearCallCardDragPosition(card);
    card.classList.add('call-mode-mini');
  }

  if (strip) {
    strip.classList.toggle('hidden', next !== 'mini');
  }
  const workspace = el('roomWorkspace');
  if (workspace) {
    workspace.classList.toggle('call-floating', next === 'pip' || next === 'mini');
    workspace.classList.toggle(
      'call-video-split',
      next === 'docked' && Boolean(callManager.callActive && callManager.isVideoCall)
    );
  }
  if (floatBtn) {
    floatBtn.textContent = next === 'pip' ? 'Dock' : 'Float';
  }
  if (miniBtn) {
    miniBtn.textContent = next === 'mini' ? 'PiP' : 'Mini';
  }
  syncMiniCallLabel();
}

function updateCallButtons(inCall, hasVideo) {
  el('startVideoCallBtn').classList.toggle('hidden', inCall);
  el('startVoiceCallBtn').classList.toggle('hidden', inCall);

  el('toggleMicBtn').classList.toggle('hidden', !inCall);
  el('toggleCamBtn').classList.toggle('hidden', !inCall);
  const switchCamBtn = el('switchCamBtn');
  if (switchCamBtn) {
    switchCamBtn.classList.toggle('hidden', !(inCall && hasVideo));
  }
  el('endCallBtn').classList.toggle('hidden', !inCall);
  const floatBtn = el('floatCallBtn');
  const miniBtn = el('miniCallBtn');
  if (floatBtn) floatBtn.classList.toggle('hidden', !inCall);
  if (miniBtn) miniBtn.classList.toggle('hidden', !inCall);

  const micMuted = Boolean(callManager.micMuted);
  el('toggleMicBtn').textContent = micMuted ? 'Unmute Mic' : 'Mute Mic';
  el('toggleMicBtn').classList.toggle('mic-muted', micMuted);
  const miniMicBtn = el('miniMicBtn');
  if (miniMicBtn) {
    miniMicBtn.textContent = micMuted ? 'Unmute' : 'Mute';
    miniMicBtn.classList.toggle('mic-muted', micMuted);
  }

  const camActive = Boolean(hasVideo && !callManager.camMuted);
  el('toggleCamBtn').textContent = camActive ? 'Cam Off' : 'Cam On';
  const miniCamBtn = el('miniCamBtn');
  if (miniCamBtn) {
    miniCamBtn.textContent = camActive ? 'Cam Off' : 'Cam On';
  }
  const workspace = el('roomWorkspace');
  if (workspace) {
    workspace.classList.toggle(
      'call-video-split',
      state.callUiMode === 'docked' && Boolean(inCall && callManager.isVideoCall)
    );
  }
  syncMiniCallLabel();
}

function setupFloatingCallDrag() {
  const card = el('callCard');
  const handle = el('callDragHandle');
  const strip = el('miniCallStrip');
  if (!card) return;

  let dragging = false;
  let startX = 0;
  let startY = 0;
  let startLeft = 0;
  let startTop = 0;

  const getPoint = (e) => (e.touches && e.touches[0] ? e.touches[0] : e);

  const onStart = (e) => {
    if (state.callUiMode !== 'pip' && state.callUiMode !== 'mini') return;
    if (e.target && e.target.closest && e.target.closest('button, a, input, select, .e2e-pill, #localVideo')) return;
    const pt = getPoint(e);
    const rect = card.getBoundingClientRect();
    dragging = true;
    startX = pt.clientX;
    startY = pt.clientY;
    startLeft = rect.left;
    startTop = rect.top;
    card.style.left = `${rect.left}px`;
    card.style.top = `${rect.top}px`;
    card.style.right = 'auto';
    card.style.bottom = 'auto';
  };

  const onMove = (e) => {
    if (!dragging) return;
    const pt = getPoint(e);
    const dx = pt.clientX - startX;
    const dy = pt.clientY - startY;
    const maxL = Math.max(6, window.innerWidth - card.offsetWidth - 6);
    const maxT = Math.max(6, window.innerHeight - card.offsetHeight - 6);
    const nextLeft = Math.min(maxL, Math.max(6, startLeft + dx));
    const nextTop = Math.min(maxT, Math.max(6, startTop + dy));
    card.style.left = `${nextLeft}px`;
    card.style.top = `${nextTop}px`;
    if (e.cancelable) e.preventDefault();
  };

  const onEnd = () => {
    if (!dragging) return;
    dragging = false;
    if (state.callUiMode === 'pip') {
      const rect = card.getBoundingClientRect();
      const midX = rect.left + rect.width / 2;
      const snapLeft = midX < window.innerWidth / 2
        ? 8
        : Math.max(8, window.innerWidth - rect.width - 8);
      const minTop = 58;
      const maxTop = Math.max(minTop, window.innerHeight - rect.height - 10);
      const snapTop = Math.min(maxTop, Math.max(minTop, rect.top));
      card.style.left = `${snapLeft}px`;
      card.style.top = `${snapTop}px`;
    }
  };

  [handle, strip].forEach((node) => {
    if (!node) return;
    node.addEventListener('mousedown', onStart);
    node.addEventListener('touchstart', onStart, { passive: true });
  });
  document.addEventListener('mousemove', onMove);
  document.addEventListener('touchmove', onMove, { passive: false });
  document.addEventListener('mouseup', onEnd);
  document.addEventListener('touchend', onEnd);
  window.addEventListener('resize', () => {
    if (state.callUiMode !== 'pip' && state.callUiMode !== 'mini') return;
    if (!card.style.left && !card.style.top) return;
    const rect = card.getBoundingClientRect();
    const maxL = Math.max(8, window.innerWidth - rect.width - 8);
    const maxT = Math.max(56, window.innerHeight - rect.height - 8);
    card.style.left = `${Math.min(maxL, Math.max(8, rect.left))}px`;
    card.style.top = `${Math.min(maxT, Math.max(56, rect.top))}px`;
  });
}

function syncChatUnreadUi() {
  const badge = el('chatUnreadBadge');
  const fab = el('chatBubbleBtn');
  if (badge) {
    const count = state.chatUnreadCount || 0;
    badge.textContent = count > 9 ? '9+' : String(count);
    badge.classList.toggle('hidden', count <= 0 || state.chatOpen);
  }
  if (fab) {
    fab.classList.toggle('has-new', (state.chatUnreadCount || 0) > 0 && !state.chatOpen);
  }
}

function hideChatPeekToast() {
  if (state.chatPeekTimer) {
    clearTimeout(state.chatPeekTimer);
    state.chatPeekTimer = null;
  }
  const peek = el('chatPeekToast');
  if (peek) peek.classList.add('hidden');
}

function showChatPeekToast(msg) {
  if (!msg || state.chatOpen) return;
  const peek = el('chatPeekToast');
  if (!peek) return;
  const sender = String(msg.senderName || 'Partner').split('#')[0].trim() || 'Partner';
  peek.textContent = `${sender}: ${msg.text}`;
  peek.classList.remove('hidden');
  if (state.chatPeekTimer) clearTimeout(state.chatPeekTimer);
  state.chatPeekTimer = setTimeout(() => {
    peek.classList.add('hidden');
    state.chatPeekTimer = null;
  }, 4200);
}

function setChatBubbleOpen(open) {
  state.chatOpen = Boolean(open);
  const drawer = el('chatCard');
  const fab = el('chatBubbleBtn');
  if (drawer) {
    drawer.classList.toggle('hidden', !state.chatOpen);
  }
  if (fab) {
    fab.classList.toggle('is-open', state.chatOpen);
    fab.setAttribute('aria-expanded', state.chatOpen ? 'true' : 'false');
  }
  if (state.chatOpen) {
    state.chatUnreadCount = 0;
    hideChatPeekToast();
    const box = el('chatMessages');
    if (box) box.scrollTop = box.scrollHeight;
    renderChatQuickReplies();
    renderChatTypingSuggestions();
    const input = el('chatInput');
    if (input) {
      setTimeout(() => input.focus(), 60);
    }
  }
  syncChatUnreadUi();
}

function setReplyTarget(target) {
  state.replyTarget = target;
  const bar = el('chatReplyBar');
  if (!target) {
    bar.classList.add('hidden');
    el('chatReplyPreview').textContent = '';
    return;
  }
  if (!state.chatOpen) {
    setChatBubbleOpen(true);
  }
  el('chatReplyPreview').textContent = `Replying to ${target.senderName}: "${target.text.slice(0, 60)}${target.text.length > 60 ? '...' : ''}"`;
  bar.classList.remove('hidden');
  el('chatInput').focus();
}

async function sendCoupleChatMessage(rawText) {
  const text = String(rawText || '').trim();
  if (!text || !db || !state.activeHostId || !state.authUser) return false;
  const senderName = ((state.profile && state.profile.displayName) || 'Partner').slice(0, 32);
  const payload = {
    senderId: state.authUser.uid,
    senderName: senderName.length >= 2 ? senderName : 'Partner',
    text: text.slice(0, 400),
    sentAt: Date.now()
  };
  if (state.replyTarget) {
    payload.replyToSender = state.replyTarget.senderName.slice(0, 32);
    payload.replyToText = state.replyTarget.text.slice(0, 140);
  }
  setReplyTarget(null);
  await addDoc(collection(db, 'rooms', state.activeHostId, 'chat'), payload);
  return true;
}

function renderChatQuickReplies() {
  const row = el('chatQuickReplies');
  if (!row) return;
  const uid = state.authUser ? state.authUser.uid : null;
  let lastPartnerMsg = null;
  for (let i = state.chatMessages.length - 1; i >= 0; i -= 1) {
    if (state.chatMessages[i] && state.chatMessages[i].senderId !== uid) {
      lastPartnerMsg = state.chatMessages[i];
      break;
    }
  }
  const gameType = (state.room && state.room.gameType) || '';
  const chips = getCoupleQuickReplies(gameType, lastPartnerMsg);
  row.innerHTML = '';
  for (const text of chips) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chat-quick-chip';
    btn.textContent = text;
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        await sendCoupleChatMessage(text);
      } catch (err) {
        showToast(err.message || 'Could not send quick reply');
      } finally {
        btn.disabled = false;
      }
    });
    row.appendChild(btn);
  }
}

function renderChatTypingSuggestions() {
  const bar = el('chatSuggestBar');
  const input = el('chatInput');
  if (!bar || !input) return;
  const suggestions = getTypingSuggestions(input.value);
  bar.innerHTML = '';
  if (suggestions.length === 0) {
    bar.classList.add('hidden');
    return;
  }
  bar.classList.remove('hidden');
  for (const item of suggestions) {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = `chat-suggest-pill${item.kind === 'phrase' ? ' is-phrase' : ''}`;
    pill.textContent = item.label;
    pill.addEventListener('click', () => {
      input.value = applyChatSuggestion(input.value, item);
      renderChatTypingSuggestions();
      input.focus();
    });
    bar.appendChild(pill);
  }
}

function appendChatBubble(msg, box) {
  const bubble = document.createElement('div');
  const isMine = state.authUser && msg.senderId === state.authUser.uid;
  bubble.className = isMine ? 'chat-bubble mine' : 'chat-bubble';

  const metaRow = document.createElement('div');
  metaRow.className = 'chat-meta-row';

  const meta = document.createElement('span');
  meta.className = 'chat-meta';
  const time = new Date(msg.sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  meta.textContent = `${msg.senderName} • ${time}`;
  metaRow.appendChild(meta);

  const replyBtn = document.createElement('button');
  replyBtn.type = 'button';
  replyBtn.className = 'chat-reply-link';
  replyBtn.textContent = 'Reply';
  replyBtn.addEventListener('click', () => {
    setReplyTarget({ senderName: msg.senderName, text: msg.text });
  });
  metaRow.appendChild(replyBtn);
  bubble.appendChild(metaRow);

  if (msg.replyToText) {
    const quote = document.createElement('div');
    quote.className = 'chat-quote';
    quote.textContent = `${msg.replyToSender || 'Partner'}: ${msg.replyToText}`;
    bubble.appendChild(quote);
  }

  const textNode = document.createElement('div');
  textNode.textContent = msg.text;
  bubble.appendChild(textNode);

  box.appendChild(bubble);
}

function renderChatList() {
  const box = el('chatMessages');
  box.innerHTML = '';
  for (const m of state.chatMessages) {
    appendChatBubble(m, box);
  }
  box.scrollTop = box.scrollHeight;
  renderChatQuickReplies();
}

function enqueueRoomWrite(fn) {
  state.pendingWritesCount += 1;
  const run = state.actionWriteQueue.then(fn);
  state.actionWriteQueue = run.catch(() => {});
  return run.finally(() => {
    state.pendingWritesCount = Math.max(0, state.pendingWritesCount - 1);
  });
}

async function handleGameAction(action) {
  if (!db || !state.authUser || !state.room || !state.activeHostId) return;

  const uid = state.authUser.uid;
  const hostId = state.activeHostId;
  const roomRef = doc(db, 'rooms', hostId);
  const gameType = state.room.gameType;

  try {
    if (
      gameType === 'ludo' ||
      gameType === 'connect4' ||
      gameType === 'truth_dare' ||
      gameType === 'snakes_ladders' ||
      gameType === 'tic_tac_toe' ||
      gameType === 'memory_match' ||
      gameType === 'would_you_rather'
    ) {
      const prevGs = state.room.gameState;
      const res = applySimpleGameAction(gameType, prevGs, uid, action);
      state.room = { ...state.room, gameState: res.state };
      renderRoom();
      await enqueueRoomWrite(async () => {
        try {
          await updateDoc(roomRef, { gameState: res.state, lastActivityAt: Date.now() });
        } catch (err) {
          if (state.room && state.activeHostId === hostId) {
            state.room = { ...state.room, gameState: prevGs };
            renderRoom();
          }
          throw err;
        }
      });
      return;
    }

    if (gameType === 'uno') {
      const privRef = doc(db, 'rooms', hostId, 'private', uid);
      const prevGs = state.room.gameState;
      const prevPriv = state.myPrivateData;
      const myHand = (prevPriv && prevPriv.myHand) ? prevPriv.myHand : [];
      const res = applyUnoMove({ publicState: prevGs, myHand, userId: uid, action });
      state.room = { ...state.room, gameState: res.state };
      state.myPrivateData = { ...(prevPriv || {}), myHand: res.hand };
      renderRoom();
      await enqueueRoomWrite(async () => {
        try {
          await Promise.all([
            updateDoc(roomRef, { gameState: res.state, lastActivityAt: Date.now() }),
            setDoc(privRef, { myHand: res.hand })
          ]);
        } catch (err) {
          if (state.room && state.activeHostId === hostId) {
            state.room = { ...state.room, gameState: prevGs };
            state.myPrivateData = prevPriv;
            renderRoom();
          }
          throw err;
        }
      });
      return;
    }

    if (gameType === 'quiz') {
      const privRef = doc(db, 'rooms', hostId, 'private', uid);
      if (action.type === 'pick') {
        const optionIndex = Number(action.optionIndex);
        if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex > 3) {
          throw new Error('Invalid option');
        }
        const prevPriv = state.myPrivateData;
        state.myPrivateData = { ...(prevPriv || {}), pick: optionIndex };
        renderRoom();

        await setDoc(privRef, { pick: optionIndex });

        let readyToReveal = false;
        let playerIds = [];
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(roomRef);
          if (!snap.exists()) throw new Error('Room closed');
          const room = snap.data();
          const gs = JSON.parse(JSON.stringify(room.gameState));
          if (gs.phase !== 'answering') throw new Error('Round already revealed');
          gs.lockedUsers = gs.lockedUsers || {};
          gs.lockedUsers[uid] = true;
          const picker = gs.players.find((p) => p.userId === uid);
          const bothLocked = gs.players.every((p) => gs.lockedUsers[p.userId] === true);
          if (bothLocked) {
            gs.phase = 'reveal';
            readyToReveal = true;
            playerIds = room.playerIds;
          } else {
            gs.lastEvent = `${(picker && picker.displayName) || 'Partner'} locked in their secret choice! Waiting for partner...`;
          }
          tx.update(roomRef, { gameState: gs, lastActivityAt: Date.now() });
        });

        if (readyToReveal) {
          const [p0Snap, p1Snap] = await Promise.all([
            getDoc(doc(db, 'rooms', hostId, 'private', playerIds[0])),
            getDoc(doc(db, 'rooms', hostId, 'private', playerIds[1]))
          ]);
          const picksMap = {
            [playerIds[0]]: (p0Snap.data() || {}).pick,
            [playerIds[1]]: (p1Snap.data() || {}).pick
          };
          await runTransaction(db, async (tx) => {
            const snap = await tx.get(roomRef);
            if (!snap.exists()) return;
            const gs = JSON.parse(JSON.stringify(snap.data().gameState));
            if (gs.history.some((h) => h.round === gs.roundIndex + 1)) return;
            const currentQ = gs.questions[gs.roundIndex];
            const subject = gs.players[gs.subjectIndex];
            const guesser = gs.players[1 - gs.subjectIndex];
            const subjectPick = picksMap[subject.userId];
            const guesserPick = picksMap[guesser.userId];
            const matched = subjectPick === guesserPick;
            if (matched) {
              gs.matchesCount += 1;
              guesser.correctGuesses += 1;
              guesser.score = (guesser.score || 0) + 25;
            }
            gs.roundRatings = {};
            gs.history.push({
              round: gs.roundIndex + 1,
              question: currentQ.prompt.replace('{SUBJECT}', subject.displayName),
              options: currentQ.options,
              subjectName: subject.displayName,
              guesserName: guesser.displayName,
              subjectPick,
              guesserPick,
              matched
            });
            gs.syncPercent = Math.round((gs.matchesCount / gs.totalRounds) * 100);
            gs.lastEvent = matched
              ? `Perfect sync! ${guesser.displayName} earned +25 pts! Rate each other's answer (1–5★).`
              : `Different picks — rate partner's answer (1–5★) & chat it out!`;
            tx.update(roomRef, { gameState: gs });
          });
        }
        return;
      }

      if (action.type === 'rate') {
        const prevGs = state.room.gameState;
        const optGs = applyQuizRating(prevGs, uid, action.stars);
        state.room = { ...state.room, gameState: optGs };
        renderRoom();
        try {
          await runTransaction(db, async (tx) => {
            const snap = await tx.get(roomRef);
            if (!snap.exists()) throw new Error('Room closed');
            const nextGs = applyQuizRating(snap.data().gameState, uid, action.stars);
            tx.update(roomRef, { gameState: nextGs, lastActivityAt: Date.now() });
          });
        } catch (err) {
          if (state.room && state.activeHostId === hostId) {
            state.room = { ...state.room, gameState: prevGs };
            renderRoom();
          }
          throw err;
        }
        return;
      }

      if (action.type === 'nextRound') {
        const prevGs = state.room.gameState;
        let gs = JSON.parse(JSON.stringify(prevGs));
        if (gs.phase !== 'reveal') throw new Error('Finish the current round first');
        if (gs.roundIndex + 1 >= gs.totalRounds) {
          gs = finalizeQuizMatch(gs);
        } else {
          gs.roundIndex += 1;
          gs.subjectIndex = 1 - gs.subjectIndex;
          gs.phase = 'answering';
          gs.lockedUsers = {};
          gs.roundRatings = {};
          const subject = gs.players[gs.subjectIndex];
          const guesser = gs.players[1 - gs.subjectIndex];
          const q = gs.questions[gs.roundIndex];
          gs.subjectUserId = subject.userId;
          gs.currentQuestion = {
            ...q,
            prompt: q.prompt.replace('{SUBJECT}', subject.displayName)
          };
          gs.lastEvent = `Round ${gs.roundIndex + 1}: ${subject.displayName} answers truthfully, ${guesser.displayName} guesses!`;
        }
        state.room = { ...state.room, gameState: gs };
        renderRoom();
        try {
          await updateDoc(roomRef, { gameState: gs, lastActivityAt: Date.now() });
        } catch (err) {
          if (state.room && state.activeHostId === hostId) {
            state.room = { ...state.room, gameState: prevGs };
            renderRoom();
          }
          throw err;
        }
      }
    }
  } catch (err) {
    showToast(err.message || 'Move failed');
  }
}

function renderRoom() {
  const room = state.room;
  if (!room || !state.authUser) return;
  setView('room');

  const roomChip = el('roomGameChip');
  const roomThumb = el('roomGameThumb');
  const roomTitle = el('roomGameTitle');
  if (roomChip && roomThumb && roomTitle) {
    const gInfo = GAME_LIST.find((g) => g.id === room.gameType);
    const unoVarId = (room.gameState && room.gameState.unoVariant) || 'classic';
    const thumbSrc =
      room.gameType === 'uno'
        ? UNO_VARIANT_POSTERS[unoVarId] || (gInfo && gInfo.poster)
        : gInfo && gInfo.poster;
    const displayTitle =
      room.gameType === 'uno' && room.gameState && room.gameState.unoVariantName
        ? room.gameState.unoVariantName
        : gInfo
        ? gInfo.name
        : room.gameType;
    if (thumbSrc) {
      roomThumb.src = thumbSrc;
      roomThumb.alt = `${displayTitle} thumbnail`;
      roomTitle.textContent = displayTitle;
      roomChip.classList.remove('hidden');
    } else {
      roomChip.classList.add('hidden');
    }
  }

  el('roomHostIdText').textContent = room.hostId;
  const lockBadge = el('roomLockBadge');
  if (room.players.length === 2) {
    lockBadge.textContent = '2/2 Couple Locked';
    lockBadge.classList.add('locked');
  } else {
    lockBadge.textContent = '1/2 Waiting for Partner';
    lockBadge.classList.remove('locked');
  }

  const playersBar = el('roomPlayersBar');
  playersBar.innerHTML = '';
  for (const p of room.players) {
    const pill = document.createElement('span');
    pill.className = 'player-pill';
    pill.textContent = `${p.role === 'host' ? 'Host' : 'Partner'}: ${p.displayName}`;
    playersBar.appendChild(pill);
  }

  el('switchGameSelect').value = room.gameType;
  const isHost = room.hostUserId === state.authUser.uid;
  el('switchGameSelect').disabled = !isHost;
  const unoVarWrap = el('switchUnoVariantWrap');
  const unoVarSel = el('switchUnoVariantSelect');
  if (unoVarWrap && unoVarSel) {
    const showUnoMode = room.gameType === 'uno';
    unoVarWrap.classList.toggle('hidden', !showUnoMode);
    if (showUnoMode) {
      unoVarSel.value = (room.gameState && room.gameState.unoVariant) || 'classic';
      unoVarSel.disabled = !isHost;
    }
  }

  renderChatQuickReplies();

  const arena = el('gameArena');
  if (room.players.length < 2) {
    arena.innerHTML = '';
    const waitBox = document.createElement('div');
    waitBox.className = 'waiting-box';

    const h = document.createElement('h2');
    h.textContent = 'Share Your Private Host ID With Your Partner';
    waitBox.appendChild(h);

    const code = document.createElement('div');
    code.className = 'waiting-code';
    code.textContent = room.hostId;
    waitBox.appendChild(code);

    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = room.hasPasscode
      ? 'This room is protected with your Partner Passcode. Once your partner joins, the room locks at 2/2!'
      : 'Once your partner enters this Host ID, your room automatically locks to 2/2 players and the game begins!';
    waitBox.appendChild(p);

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn btn-primary';
    copyBtn.textContent = 'Copy Shareable Invite Link (Works Anywhere)';
    copyBtn.addEventListener('click', copyInviteLink);
    waitBox.appendChild(copyBtn);

    arena.appendChild(waitBox);
    return;
  }

  let viewState = room.gameState;
  if (room.gameType === 'connect4') {
    viewState = unflattenConnect4(room.gameState);
  } else if (room.gameType === 'uno') {
    const opp = room.gameState.players.find((p) => p.userId !== state.authUser.uid);
    viewState = {
      ...room.gameState,
      myHand: (state.myPrivateData && state.myPrivateData.myHand) ? state.myPrivateData.myHand : [],
      opponentCardCount: (opp && opp.cardCount) ? opp.cardCount : 0
    };
  } else if (room.gameType === 'quiz') {
    const uid = state.authUser.uid;
    const picks = {};
    if (room.gameState.phase === 'answering' && state.myPrivateData && Number.isInteger(state.myPrivateData.pick)) {
      picks[uid] = state.myPrivateData.pick;
    }
    viewState = { ...room.gameState, picks };
  }

  const renderer = GAME_RENDERERS[room.gameType];
  if (renderer) {
    renderer(arena, viewState, state.authUser.uid, handleGameAction);
  }
  maybeShowWinCelebration(room);
}

function hideWinCelebration() {
  if (state.winCelebrationTimer) {
    clearTimeout(state.winCelebrationTimer);
    state.winCelebrationTimer = null;
  }
  const modal = el('winModal');
  if (modal) modal.classList.add('hidden');
  const layer = el('winConfettiLayer');
  if (layer) layer.innerHTML = '';
}

function populateWinConfetti() {
  const layer = el('winConfettiLayer');
  if (!layer) return;
  layer.innerHTML = '';
  const colors = ['#7A9E7E', '#A3C4A8', '#E07A5F', '#F2B5A4', '#5E8B63', '#242922'];
  const heartSvg =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>';
  const frag = document.createDocumentFragment();
  for (let i = 0; i < 26; i += 1) {
    const piece = document.createElement('span');
    const isHeart = i % 3 === 0;
    const dirClass = i % 2 === 0 ? 'confetti-left' : 'confetti-right';
    piece.className = `win-confetti-piece ${dirClass}${isHeart ? ' confetti-heart' : ''}`;
    piece.style.left = `${(i * 3.8 + 2) % 98}%`;
    const color = colors[i % colors.length];
    if (isHeart) {
      piece.style.color = color;
      piece.innerHTML = heartSvg;
    } else {
      piece.style.backgroundColor = color;
    }
    piece.style.animationDuration = `${(2.6 + (i % 5) * 0.45).toFixed(2)}s`;
    piece.style.animationDelay = `${((i % 7) * 0.16).toFixed(2)}s`;
    frag.appendChild(piece);
  }
  layer.appendChild(frag);
}

function showWinCelebrationModal(room) {
  const modal = el('winModal');
  if (!modal || !room || !room.gameState) return;
  const gs = room.gameState;
  const uid = state.authUser ? state.authUser.uid : null;
  const gameInfo = GAME_LIST.find((g) => g.id === room.gameType);
  const gameName =
    room.gameType === 'uno' && gs.unoVariantName
      ? gs.unoVariantName
      : gameInfo
      ? gameInfo.name
      : room.gameType;

  const mr = gs.matchResult || {};
  const entries = Object.values(mr.scores || {});
  const isDraw = Boolean(gs.isDraw || mr.isDraw);
  const winnerId = mr.winnerId || gs.winnerId || null;
  const winnerPlayer =
    (gs.players || []).find((p) => p.userId === winnerId) ||
    entries.find((e) => e.userId === winnerId) ||
    null;
  const winnerName = winnerPlayer ? winnerPlayer.displayName : 'Player';

  el('winGameChip').textContent = gameName;
  if (isDraw) {
    el('winModalTitle').textContent = "It's a Draw!";
    el('winModalSubtitle').textContent = `Well played! ${gameName} ended in a tie.`;
  } else {
    el('winModalTitle').textContent = 'Congratulations!';
    el('winModalSubtitle').textContent = `${winnerName} won ${gameName}!`;
  }

  const scoresBox = el('winScoresBox');
  scoresBox.innerHTML = '';
  const listSource = entries.length > 0 ? entries : (gs.players || []);
  const sorted = [...listSource].sort((a, b) => Number(b.points != null ? b.points : b.score || 0) - Number(a.points != null ? a.points : a.score || 0));
  for (const item of sorted) {
    const row = document.createElement('div');
    const isWinRow = !isDraw && item.userId === winnerId;
    row.className = `score-result-row${isWinRow ? ' winner' : ''}`;
    const left = document.createElement('span');
    left.textContent = `${item.displayName}${item.userId === uid ? ' (You)' : ''}`;
    const right = document.createElement('span');
    const pts = Number(item.points != null ? item.points : item.score || 0);
    const badge = isDraw ? 'DRAW' : isWinRow ? 'WON' : 'PLAYED';
    right.textContent = `${badge} • ${pts} pts`;
    row.appendChild(left);
    row.appendChild(right);
    scoresBox.appendChild(row);
  }

  const isHost = Boolean(uid && room.hostUserId === uid);
  el('winPlayAgainBtn').classList.toggle('hidden', !isHost);
  el('winHostHint').classList.toggle('hidden', isHost);

  populateWinConfetti();
  modal.classList.remove('hidden');
  playWinFanfareSound();
}

function maybeShowWinCelebration(room) {
  if (!room || !room.gameState || room.gameState.status !== 'finished') return;
  const hostId = room.hostId || state.activeHostId;
  if (!hostId) return;
  const matchKey = `${hostId}_${room.gameType}`;
  if (state.celebratedMatchKeys.has(matchKey)) return;

  const delayMs = room.gameType === 'ludo' || room.gameType === 'snakes_ladders' ? 850 : 320;
  if (state.winCelebrationTimer) {
    clearTimeout(state.winCelebrationTimer);
  }
  state.winCelebrationTimer = setTimeout(() => {
    state.winCelebrationTimer = null;
    if (!state.room || state.activeHostId !== hostId) return;
    if (!state.room.gameState || state.room.gameState.status !== 'finished') return;
    if (state.celebratedMatchKeys.has(matchKey)) return;
    state.celebratedMatchKeys.add(matchKey);
    showWinCelebrationModal(state.room);
  }, delayMs);
}

function unsubscribeRoomListeners() {
  hideWinCelebration();
  if (state.unsubRoom) { state.unsubRoom(); state.unsubRoom = null; }
  if (state.unsubPrivate) { state.unsubPrivate(); state.unsubPrivate = null; }
  if (state.unsubChat) { state.unsubChat(); state.unsubChat = null; }
  if (state.unsubSignals) { state.unsubSignals(); state.unsubSignals = null; }
  state.handledSignals.clear();
  state.room = null;
  state.myPrivateData = null;
  state.chatMessages = [];
  state.chatUnreadCount = 0;
  state.seenChatIds.clear();
  hideChatPeekToast();
  setChatBubbleOpen(false);
  setReplyTarget(null);
}

async function processPendingUnoDrawIfNeeded(hostId, roomData) {
  if (!state.authUser || !roomData || roomData.gameType !== 'uno') return;
  const uid = state.authUser.uid;
  if ((((roomData.gameState && roomData.gameState.pendingDraws) ? roomData.gameState.pendingDraws[uid] : 0) || 0) <= 0 || state.drawingPendingUno) return;
  state.drawingPendingUno = true;
  try {
    const roomRef = doc(db, 'rooms', hostId);
    const privRef = doc(db, 'rooms', hostId, 'private', uid);
    await runTransaction(db, async (tx) => {
      const [rSnap, pSnap] = await Promise.all([tx.get(roomRef), tx.get(privRef)]);
      if (!rSnap.exists()) return;
      const gs = rSnap.data().gameState;
      const hand = pSnap.exists() ? pSnap.data().myHand || [] : [];
      const res = drawPendingUnoCards(gs, hand, uid);
      if (!res) return;
      tx.update(roomRef, { gameState: res.state });
      tx.set(privRef, { myHand: res.hand });
    });
  } finally {
    state.drawingPendingUno = false;
  }
}

async function exitToDashboardLocal(reasonToast) {
  callManager.hangup(false);
  const oldHostId = state.activeHostId;
  unsubscribeRoomListeners();
  state.activeHostId = null;
  el('joinHostId').value = '';
  setView('lobby');
  if (reasonToast) showToast(reasonToast);
  if (state.authUser && db) {
    await updateDoc(doc(db, 'users', state.authUser.uid), { currentHostId: null }).catch(() => {});
    if (oldHostId) {
      cleanupRoomDocs(oldHostId).catch(() => {});
    }
  }
}

function subscribeToRoom(hostId) {
  if (state.activeHostId === hostId && state.unsubRoom) return;
  unsubscribeRoomListeners();
  state.activeHostId = hostId;
  if (!hostId || !db || !state.authUser) return;

  const uid = state.authUser.uid;
  let prevPlayerCount = 0;

  state.unsubRoom = onSnapshot(doc(db, 'rooms', hostId), async (snap) => {
    if (!snap.exists()) {
      await exitToDashboardLocal('Game closed. Returned to Dashboard.');
      return;
    }
    const roomData = snap.data();

    if (roomData.status === 'closed') {
      const closer = roomData.closedByName || 'Partner';
      await exitToDashboardLocal(`${closer} exited the game. Returned to Dashboard.`);
      return;
    }

    if (roomData.status === 'migrated' && roomData.nextHostId && state.migratingToHostId !== roomData.nextHostId) {
      state.migratingToHostId = roomData.nextHostId;
      try {
        await joinRoomById(roomData.nextHostId, '');
        showToast(`Host started a new game! Private Host ID: ${roomData.nextHostId}`, true);
      } catch (err) {
        showToast(err.message || 'Could not move to new game');
      } finally {
        state.migratingToHostId = null;
      }
      return;
    }

    if (prevPlayerCount === 1 && roomData.players && roomData.players.length === 2) {
      const partner = roomData.players.find((p) => p.userId !== uid);
      showToast(`${(partner && partner.displayName) || 'Partner'} joined! Room locked (2/2).`, true);
    }
    prevPlayerCount = (roomData.players && roomData.players.length) || 0;
    if (state.pendingWritesCount > 0) {
      return;
    }
    const sameRoomView =
      state.room &&
      state.room.gameType === roomData.gameType &&
      (state.room.players && state.room.players.length) === (roomData.players && roomData.players.length) &&
      JSON.stringify(state.room.gameState) === JSON.stringify(roomData.gameState);
    state.room = roomData;
    resolvePartnerMigrationWaiters();
    if (!sameRoomView) {
      renderRoom();
    }
    processPendingUnoDrawIfNeeded(hostId, roomData);
    recordMatchIfFinished(hostId, roomData);
  });

  state.unsubPrivate = onSnapshot(doc(db, 'rooms', hostId, 'private', uid), (snap) => {
    const nextPriv = snap.exists() ? snap.data() : null;
    if (JSON.stringify(state.myPrivateData) === JSON.stringify(nextPriv)) return;
    state.myPrivateData = nextPriv;
    renderRoom();
  });

  const chatQuery = query(collection(db, 'rooms', hostId, 'chat'), orderBy('sentAt', 'desc'), limit(50));
  let chatInitialized = false;
  state.unsubChat = onSnapshot(
    chatQuery,
    (snap) => {
      const nextMsgs = snap.docs.map((d) => ({ id: d.id, ...d.data() })).reverse();
      if (!chatInitialized) {
        chatInitialized = true;
        for (const m of nextMsgs) {
          if (m && m.id) state.seenChatIds.add(m.id);
        }
      } else {
        let newestPartnerMsg = null;
        let newPartnerCount = 0;
        for (const m of nextMsgs) {
          if (m && m.id && !state.seenChatIds.has(m.id)) {
            state.seenChatIds.add(m.id);
            if (m.senderId !== uid) {
              newPartnerCount += 1;
              newestPartnerMsg = m;
            }
          }
        }
        if (newPartnerCount > 0 && !state.chatOpen) {
          state.chatUnreadCount = (state.chatUnreadCount || 0) + newPartnerCount;
          syncChatUnreadUi();
          showChatPeekToast(newestPartnerMsg);
        }
      }
      state.chatMessages = nextMsgs;
      renderChatList();
    },
    (err) => {
      showToast(`Chat sync error: ${err.message}`);
    }
  );

  const sigQuery = query(collection(db, 'rooms', hostId, 'signals'), orderBy('createdAt', 'asc'));
  state.unsubSignals = onSnapshot(
    sigQuery,
    (snap) => {
      for (const change of snap.docChanges()) {
        if (change.type !== 'added') continue;
        const docSnap = change.doc;
        if (state.handledSignals.has(docSnap.id)) continue;
        const sig = docSnap.data();
        if (sig.toUid !== uid) continue;
        state.handledSignals.add(docSnap.id);
        callManager
          .handleSignal(sig.signalType, sig.payload)
          .catch((err) => showToast(err.message || 'Call signaling error'))
          .finally(() => {
            deleteDoc(docSnap.ref).catch(() => {});
          });
      }
    },
    (err) => {
      showToast(`Call signal sync error: ${err.message}`);
    }
  );
}

function unsubscribeUserListeners() {
  unsubscribeRoomListeners();
  state.activeHostId = null;
  state.subscribedUid = null;
  if (state.unsubUser) { state.unsubUser(); state.unsubUser = null; }
  if (state.unsubMatches) { state.unsubMatches(); state.unsubMatches = null; }
}

function setLoginError(msg = '') {
  const errBox = el('loginError');
  if (!errBox) return;
  if (!msg) {
    errBox.textContent = '';
    errBox.classList.add('hidden');
    return;
  }
  errBox.textContent = msg;
  errBox.classList.remove('hidden');
}

function setRegError(msg = '') {
  const errBox = el('regError');
  if (!errBox) return;
  if (!msg) {
    errBox.textContent = '';
    errBox.classList.add('hidden');
    return;
  }
  errBox.textContent = msg;
  errBox.classList.remove('hidden');
}

function setRegUsernameStatus(msg = '', kind = '') {
  const box = el('regUsernameStatus');
  if (!box) return;
  if (!msg) {
    box.textContent = '';
    box.className = 'field-status hidden';
    return;
  }
  box.textContent = msg;
  box.className = `field-status${kind ? ` ${kind}` : ''}`;
}

async function saveEncryptedLoginLookup(uid, username, password, email) {
  if (!db || !uid || !username || !password || !email) return;
  try {
    const [lookupId, enc] = await Promise.all([
      deriveLoginLookupId(username, password),
      encryptLookupEmail(username, password, email)
    ]);
    if (!lookupId || !enc) return;
    await setDoc(doc(db, 'login_lookup', lookupId), {
      v: 2,
      iv: enc.iv,
      ct: enc.ct,
      uid
    });
  } catch (_err) {
    // Best-effort encrypted lookup sync
  }
}

function subscribeToUser(uid) {
  if (!db || !uid) return;
  if (state.subscribedUid === uid && state.unsubUser) return;
  unsubscribeUserListeners();
  state.subscribedUid = uid;

  state.unsubUser = onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (!snap.exists()) {
        state.profile = null;
        updateTopbar();
        if (!state.activeHostId) setView('lobby');
        return;
      }
      const profile = snap.data();
      state.profile = profile;
      updateTopbar();

      if (profile.currentHostId) {
        subscribeToRoom(profile.currentHostId);
      } else {
        unsubscribeRoomListeners();
        state.activeHostId = null;
        setView('lobby');
        if (state.pendingJoinHostId) {
          el('joinHostId').value = state.pendingJoinHostId;
          showToast(`Invite loaded for ${state.pendingJoinHostId}! Click "Join Couple Room" to connect.`, true);
        }
      }
    },
    (err) => {
      showToast((err && err.message) || 'Could not load profile from server.');
    }
  );

  const matchQuery = query(collection(db, 'users', uid, 'matches'), orderBy('playedAt', 'desc'), limit(15));
  state.unsubMatches = onSnapshot(
    matchQuery,
    (snap) => {
      state.recentMatches = snap.docs.map((d) => d.data());
      renderRecentMatches(state.recentMatches);
    },
    () => {
      // Non-fatal match history sync error
    }
  );
}

async function ensureProfileLoaded(uid) {
  if (state.profile) return state.profile;
  const snap = await getDoc(doc(db, 'users', uid));
  if (!snap.exists()) {
    throw new Error('User profile not found. Please log out and register again.');
  }
  state.profile = snap.data();
  updateTopbar();
  return state.profile;
}

async function createRoomForGame(gameType, passcode = '', options = {}) {
  if (!db || !state.authUser) throw new Error('Please sign in first');
  const profile = await ensureProfileLoaded(state.authUser.uid);
  const uid = state.authUser.uid;
  const passcodeClean = passcode.trim();
  if (passcodeClean && (passcodeClean.length < 4 || passcodeClean.length > 24)) {
    throw new Error('Optional partner passcode must be 4-24 characters');
  }

  let hostId = generateHostId();
  const roomRef = doc(db, 'rooms', hostId);
  const now = Date.now();
  const players = [{ userId: uid, displayName: profile.displayName, role: 'host', joinedAt: now }];
  const { publicState } = createInitialBundle(gameType, players, options);

  await setDoc(roomRef, {
    hostId,
    hostUserId: uid,
    gameType,
    hasPasscode: Boolean(passcodeClean),
    locked: false,
    status: 'waiting',
    maxPlayers: 2,
    playerIds: [uid],
    players,
    gameState: publicState,
    createdAt: now,
    lastActivityAt: now
  });

  if (passcodeClean) {
    const verifier = await computePinVerifier(hostId, passcodeClean);
    await setDoc(doc(db, 'rooms', hostId, 'pin_check', 'hash'), { verifier });
  }

  await updateDoc(doc(db, 'users', uid), { currentHostId: hostId });
  await logSecurityEvent(uid, 'room_created', `Room ${hostId} (${gameType})`);
  return hostId;
}

async function joinRoomById(hostIdRaw, passcode = '') {
  if (!db || !state.authUser) throw new Error('Please sign in first');
  const profile = await ensureProfileLoaded(state.authUser.uid);
  const hostId = validateHostId(hostIdRaw);
  if (!hostId) throw new Error('Invalid Host ID format (expected DUO-XXXX-XXXX)');

  const uid = state.authUser.uid;
  const passcodeClean = passcode.trim();
  const joinPinProof = passcodeClean ? await computePinVerifier(hostId, passcodeClean) : null;
  const roomRef = doc(db, 'rooms', hostId);

  let unoHands = null;
  let roomPlayers = [];

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) throw new Error('Host ID not found or room closed');
      const room = snap.data();

      if (room.playerIds.includes(uid)) {
        tx.update(roomRef, { lastActivityAt: Date.now() });
        return;
      }

      if (room.locked || room.playerIds.length >= 2 || room.status !== 'waiting') {
        throw new Error('This couple room is full (2/2 players max) and locked for privacy.');
      }

      if (room.hasPasscode && !joinPinProof) {
        throw new Error('Partner Passcode is required for this room.');
      }

      const now = Date.now();
      const players = [
        ...room.players,
        { userId: uid, displayName: profile.displayName, role: 'partner', joinedAt: now }
      ];
      const unoVariant = (room.gameState && room.gameState.unoVariant) || 'classic';
      const { publicState, privateHands } = createInitialBundle(room.gameType, players, { unoVariant });
      unoHands = privateHands;
      roomPlayers = players;

      const updatePayload = {
        players,
        playerIds: [room.hostUserId, uid],
        locked: true,
        status: 'playing',
        gameState: publicState,
        lastActivityAt: now
      };
      if (room.hasPasscode) {
        updatePayload.joinPinProof = joinPinProof;
      }
      tx.update(roomRef, updatePayload);
    });
  } catch (err) {
    if (err.code === 'permission-denied') {
      await logSecurityEvent(uid, 'room_join_denied', `Room ${hostId} (wrong passcode or room locked 2/2)`);
      throw new Error('Access denied: Incorrect passcode or room already locked (2/2 players max).');
    }
    throw err;
  }

  if (unoHands) {
    for (const p of roomPlayers) {
      await setDoc(doc(db, 'rooms', hostId, 'private', p.userId), { myHand: unoHands[p.userId] });
    }
  }

  await updateDoc(doc(db, 'users', uid), { currentHostId: hostId });
  await logSecurityEvent(uid, 'room_partner_joined', `Joined ${hostId}`);
  return hostId;
}

async function copyHostId() {
  if (!state.room) return;
  try {
    await navigator.clipboard.writeText(state.room.hostId);
    showToast(`Copied Host ID ${state.room.hostId}! Share it privately with your partner.`, true);
  } catch (_err) {
    showToast(`Host ID: ${state.room.hostId}`);
  }
}

async function copyInviteLink() {
  if (!state.room) return;
  const inviteUrl = `https://couple-goal-8b073.web.app/?join=${encodeURIComponent(state.room.hostId)}`;
  try {
    await navigator.clipboard.writeText(inviteUrl);
    showToast(`Copied long-distance invite link for ${state.room.hostId}! Send it to your partner anywhere.`, true);
  } catch (_err) {
    showToast(`Share this link: ${inviteUrl}`);
  }
}

async function switchRoomGame(newGameType, unoVariant = state.selectedUnoVariant) {
  if (!state.room || !state.authUser || state.room.hostUserId !== state.authUser.uid) return false;
  const oldHostId = state.activeHostId;
  const opts = newGameType === 'uno' ? { unoVariant: unoVariant || 'classic' } : {};
  const newHostId = await createRoomForGame(newGameType, '', opts);
  await updateDoc(doc(db, 'rooms', oldHostId), {
    status: 'migrated',
    nextHostId: newHostId,
    nextGameType: newGameType
  }).catch(() => {});
  if (oldHostId) {
    setTimeout(() => {
      cleanupRoomDocs(oldHostId).catch(() => {});
    }, 12000);
  }
  showToast(`Game ready! New Private Host ID: ${newHostId}`, true);
  return true;
}

function bindEvents() {
  el('tabLogin').addEventListener('click', () => {
    setLoginError('');
    el('tabLogin').classList.add('active');
    el('tabRegister').classList.remove('active');
    el('loginForm').classList.remove('hidden');
    el('registerForm').classList.add('hidden');
  });

  el('tabRegister').addEventListener('click', () => {
    setLoginError('');
    setRegError('');
    el('tabRegister').classList.add('active');
    el('tabLogin').classList.remove('active');
    el('registerForm').classList.remove('hidden');
    el('loginForm').classList.add('hidden');
  });

  const regTagPreview = el('regTagPreview');
  const regDisplayEl = el('regDisplayName');
  const regUsernameEl = el('regUsername');
  const regenTagBtn = el('regenTagBtn');
  let regUsernameEdited = false;
  let usernameCheckTimer = null;

  const syncRegTagPreview = () => {
    if (regTagPreview) regTagPreview.textContent = `#${state.regUniqueTag}`;
  };
  syncRegTagPreview();

  const checkUsernameLive = async (rawVal) => {
    const clean = validateUsername(rawVal);
    if (!clean) {
      setRegUsernameStatus(
        rawVal && rawVal.trim() ? 'Use 3–24 lowercase letters, numbers, or _' : '',
        rawVal && rawVal.trim() ? 'taken' : ''
      );
      return false;
    }
    setRegUsernameStatus(`✓ @${clean} format valid (checked securely on signup)`, 'ok');
    return true;
  };

  const scheduleUsernameCheck = (val) => {
    clearTimeout(usernameCheckTimer);
    usernameCheckTimer = setTimeout(() => checkUsernameLive(val), 280);
  };

  if (regDisplayEl) {
    regDisplayEl.addEventListener('input', () => {
      setRegError('');
      if (!regUsernameEdited && regUsernameEl) {
        const val = regDisplayEl.value.trim();
        if (val.length >= 2) {
          const suggested = buildUniqueUsername(val, state.regUniqueTag) || '';
          regUsernameEl.value = suggested;
          scheduleUsernameCheck(suggested);
        } else {
          regUsernameEl.value = '';
          setRegUsernameStatus('');
        }
      }
    });
  }

  if (regUsernameEl) {
    regUsernameEl.addEventListener('input', () => {
      regUsernameEdited = regUsernameEl.value.trim().length > 0;
      setRegError('');
      scheduleUsernameCheck(regUsernameEl.value);
    });
  }

  if (regenTagBtn) {
    regenTagBtn.addEventListener('click', () => {
      state.regUniqueTag = generateUniqueNumberTag();
      syncRegTagPreview();
      setRegError('');
      if (regDisplayEl && regDisplayEl.value.trim().length >= 2 && regUsernameEl) {
        const baseForUser = regUsernameEdited ? regUsernameEl.value.replace(/_\d{4}$/, '') : regDisplayEl.value;
        const suggested = buildUniqueUsername(baseForUser, state.regUniqueTag) || '';
        regUsernameEl.value = suggested;
        checkUsernameLive(suggested);
      } else if (regUsernameEl && regUsernameEl.value.trim()) {
        const base = regUsernameEl.value.replace(/_\d{4}$/, '');
        const suggested = buildUniqueUsername(base, state.regUniqueTag) || '';
        regUsernameEl.value = suggested;
        checkUsernameLive(suggested);
      }
    });
  }

  const loginIdEl = el('loginIdentifier') || el('loginEmail');
  const loginPwEl = el('loginPassword');
  if (loginIdEl) loginIdEl.addEventListener('input', () => setLoginError(''));
  if (loginPwEl) loginPwEl.addEventListener('input', () => setLoginError(''));

  el('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    setLoginError('');
    const idInput = el('loginIdentifier') || el('loginEmail');
    const identifierRaw = idInput ? idInput.value : '';
    const pwInput = el('loginPassword');
    const password = pwInput ? pwInput.value : '';
    const parsed = classifyLoginInput(identifierRaw, password);
    if (!parsed.ok) {
      setLoginError(parsed.error);
      showToast(parsed.error);
      return;
    }

    const submitBtn = el('loginForm').querySelector('button[type="submit"]');
    const prevLabel = submitBtn ? submitBtn.textContent : '';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Signing in...';
    }

    try {
      if (!auth || !db) {
        const msg = initError || 'Firebase connection not ready. Please check your internet and reload.';
        setLoginError(msg);
        showToast(msg);
        return;
      }

      let emailToUse = parsed.email;
      let expectedLookupUid = null;
      if (parsed.mode === 'username') {
        const lookupId = await deriveLoginLookupId(parsed.username, password);
        const lookupSnap = lookupId ? await getDoc(doc(db, 'login_lookup', lookupId)) : null;
        if (!lookupSnap || !lookupSnap.exists()) {
          const msg =
            'Email ID / Username or password is wrong. (If this is an older account, sign in with your Email once to upgrade username login.)';
          setLoginError(msg);
          showToast(msg);
          return;
        }
        const lookupData = lookupSnap.data();
        const decryptedEmail = await decryptLookupEmail(parsed.username, password, lookupData);
        if (!decryptedEmail) {
          const msg =
            'Email ID / Username or password is wrong. Enter the correct username/email and password.';
          setLoginError(msg);
          showToast(msg);
          return;
        }
        emailToUse = decryptedEmail;
        expectedLookupUid = lookupData.uid || null;
      }

      const cred = await signInWithEmailAndPassword(auth, emailToUse, password);
      if (expectedLookupUid && cred.user.uid !== expectedLookupUid) {
        await signOut(auth).catch(() => {});
        const msg = 'Security check failed: username does not match this account.';
        setLoginError(msg);
        showToast(msg);
        return;
      }
      const userSnap = await getDoc(doc(db, 'users', cred.user.uid)).catch(() => null);
      if (parsed.mode === 'username') {
        if (userSnap && userSnap.exists() && userSnap.data() && userSnap.data().username !== parsed.username) {
          await signOut(auth).catch(() => {});
          const msg = 'Security check failed: username mismatch. Sign in with your own unique username.';
          setLoginError(msg);
          showToast(msg);
          return;
        }
      } else if (userSnap && userSnap.exists() && userSnap.data() && userSnap.data().username) {
        saveEncryptedLoginLookup(cred.user.uid, userSnap.data().username, password, emailToUse);
      }
      if (loginPwEl) loginPwEl.value = '';
      setLoginError('');
      state.isRegistering = false;
      state.authUser = cred.user;
      updateTopbar();
      setView('lobby');
      subscribeToUser(cred.user.uid);
      updateDoc(doc(db, 'users', cred.user.uid), { lastLoginAt: Date.now() }).catch(() => {});
      logSecurityEvent(cred.user.uid, 'login_success', 'Signed in via Firebase Auth');
      showToast('Signed in securely!', true);
    } catch (err) {
      const code = (err && err.code) || '';
      let msg;
      if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found' ||
        code === 'auth/invalid-email'
      ) {
        msg = 'Email ID / Username or password is wrong. Enter the correct username/email and password.';
      } else if (code === 'auth/too-many-requests') {
        msg = 'Too many failed login attempts. Please wait a moment and try again.';
      } else if (code === 'permission-denied') {
        msg = 'Username login requires updated Firestore rules (deploy firestore.rules), or sign in using your Email Address.';
      } else {
        msg = err.message || 'Sign in failed';
      }
      setLoginError(msg);
      showToast(msg);
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = prevLabel || 'Sign In Securely';
      }
    }
  });

  el('registerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    setRegError('');
    const regEmail = el('regEmail').value.trim().toLowerCase();
    const username = validateUsername(el('regUsername').value);
    const displayName = attachNumberToDisplayName(el('regDisplayName').value, state.regUniqueTag);
    const regPassword = el('regPassword').value;
    if (!displayName) {
      const msg = 'Display name must be 2–26 characters without control characters.';
      setRegError(msg);
      showToast(msg);
      return;
    }
    if (!username) {
      const msg = 'Username must be 3–24 characters using lowercase letters, numbers, or _';
      setRegError(msg);
      showToast(msg);
      return;
    }
    if (!regPassword || regPassword.length < 8) {
      const msg = 'Password is required and must be at least 8 characters.';
      setRegError(msg);
      showToast(msg);
      return;
    }

    const submitBtn = el('registerForm').querySelector('button[type="submit"]');
    const prevLabel = submitBtn ? submitBtn.textContent : '';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Checking & Creating...';
    }

    try {
      if (!auth || !db) {
        throw new Error(initError || 'Firebase connection not ready. Please reload.');
      }

      state.isRegistering = true;
      const cred = await createUserWithEmailAndPassword(auth, regEmail, regPassword);
      el('regPassword').value = '';
      const uid = cred.user.uid;
      const now = Date.now();

      try {
        await runTransaction(db, async (tx) => {
          const unameRef = doc(db, 'usernames', username);
          const unameSnap = await tx.get(unameRef);
          if (unameSnap.exists()) {
            throw new Error(`Username "@${username}" is already taken. Every user must have a unique username.`);
          }
          tx.set(unameRef, { uid, createdAt: now });
          tx.set(doc(db, 'users', uid), {
            uid,
            username,
            displayName,
            uniqueTag: state.regUniqueTag,
            currentHostId: null,
            createdAt: now,
            lastLoginAt: now
          });
        });
      } catch (txErr) {
        await cred.user.delete().catch(() => {});
        throw txErr;
      } finally {
        state.isRegistering = false;
      }

      await saveEncryptedLoginLookup(uid, username, regPassword, regEmail);

      await logSecurityEvent(uid, 'account_registered', `Unique profile ${displayName} (@${username}) created`);
      state.authUser = cred.user;
      updateTopbar();
      subscribeToUser(uid);
      setView('lobby');
      showToast(`Account created as ${displayName} (@${username})!`, true);
    } catch (err) {
      state.isRegistering = false;
      const code = (err && err.code) || '';
      let msg;
      if (code === 'auth/email-already-in-use') {
        msg = 'This email is already registered. Please sign in instead.';
      } else if (code === 'auth/weak-password') {
        msg = 'Password is too weak. Use at least 8 characters with letters and numbers.';
      } else {
        msg = (err && err.message) || 'Registration failed';
      }
      setRegError(msg);
      showToast(msg);
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = prevLabel || 'Create Secure Account';
      }
    }
  });

  el('logoutBtn').addEventListener('click', async () => {
    callManager.hangup(true);
    if (state.activeHostId) {
      await updateDoc(doc(db, 'rooms', state.activeHostId), {
        status: 'closed',
        closedBy: state.authUser ? state.authUser.uid : null,
        closedByName: (state.profile && state.profile.displayName) || 'Partner',
        closedAt: Date.now()
      }).catch(() => {});
    }
    if (state.authUser) {
      await updateDoc(doc(db, 'users', state.authUser.uid), { currentHostId: null }).catch(() => {});
      await logSecurityEvent(state.authUser.uid, 'logout', 'Signed out');
    }
    await signOut(auth);
  });

  el('createRoomForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      if (state.activeHostId) {
        await updateDoc(doc(db, 'rooms', state.activeHostId), {
          status: 'closed',
          closedBy: state.authUser.uid,
          closedByName: state.profile.displayName,
          closedAt: Date.now()
        }).catch(() => {});
      }
      const opts = state.selectedGameType === 'uno' ? { unoVariant: state.selectedUnoVariant } : {};
      const hostId = await createRoomForGame(state.selectedGameType, el('createPasscode').value, opts);
      el('createPasscode').value = '';
      showToast(`Room created! Share Host ID ${hostId} with your partner.`, true);
    } catch (err) {
      showToast(err.message || 'Could not create room');
    }
  });

  el('joinRoomForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await joinRoomById(el('joinHostId').value, el('joinPasscode').value);
      el('joinPasscode').value = '';
      showToast('Joined couple room! Room is now locked (2/2).', true);
    } catch (err) {
      showToast(err.message || 'Could not join room');
    }
  });

  el('copyHostIdBtn').addEventListener('click', copyHostId);
  el('copyInviteLinkBtn').addEventListener('click', copyInviteLink);

  const syncSoundBtn = () => {
    const sBtn = el('soundToggleBtn');
    if (sBtn) sBtn.textContent = isSoundEnabled() ? 'Sound: On' : 'Sound: Muted';
  };
  syncSoundBtn();

  const scrollPicker = (dir) => {
    const grid = el('gamePickerGrid');
    if (!grid) return;
    const step = Math.max(210, Math.floor(grid.clientWidth * 0.78)) * dir;
    try {
      grid.scrollBy({ left: step, behavior: 'smooth' });
    } catch (_err) {
      grid.scrollLeft += step;
    }
  };
  const prevGameBtn = el('gameScrollPrev');
  const nextGameBtn = el('gameScrollNext');
  if (prevGameBtn) prevGameBtn.addEventListener('click', () => scrollPicker(-1));
  if (nextGameBtn) nextGameBtn.addEventListener('click', () => scrollPicker(1));
  const sfxBtn = el('soundToggleBtn');
  if (sfxBtn) {
    sfxBtn.addEventListener('click', () => {
      toggleSound();
      syncSoundBtn();
    });
  }
  document.addEventListener('click', unlockAudio, { passive: true });
  document.addEventListener('touchstart', unlockAudio, { passive: true });

  el('switchGameSelect').addEventListener('change', async (e) => {
    if (!state.room || !state.authUser || state.room.hostUserId !== state.authUser.uid) return;
    const newGameType = e.target.value;
    try {
      const unoVar = newGameType === 'uno' ? state.selectedUnoVariant : undefined;
      await switchRoomGame(newGameType, unoVar);
    } catch (err) {
      showToast(err.message || 'Could not switch game');
      if (state.room) el('switchGameSelect').value = state.room.gameType;
    }
  });

  const switchUnoSel = el('switchUnoVariantSelect');
  if (switchUnoSel) {
    switchUnoSel.addEventListener('change', async (e) => {
      if (!state.room || !state.authUser || state.room.hostUserId !== state.authUser.uid) return;
      const nextVar = e.target.value;
      state.selectedUnoVariant = nextVar;
      try {
        await switchRoomGame('uno', nextVar);
      } catch (err) {
        showToast(err.message || 'Could not switch UNO mode');
        if (state.room && state.room.gameState) {
          switchUnoSel.value = state.room.gameState.unoVariant || 'classic';
        }
      }
    });
  }

  el('winCloseBtn').addEventListener('click', hideWinCelebration);
  el('winModal').addEventListener('click', (e) => {
    if (e.target === el('winModal')) hideWinCelebration();
  });
  el('winPlayAgainBtn').addEventListener('click', async () => {
    if (!state.room || !state.authUser || state.room.hostUserId !== state.authUser.uid) return;
    const gameType = state.room.gameType;
    const unoVar = state.room.gameState && state.room.gameState.unoVariant ? state.room.gameState.unoVariant : state.selectedUnoVariant;
    const btn = el('winPlayAgainBtn');
    btn.disabled = true;
    try {
      hideWinCelebration();
      await switchRoomGame(gameType, unoVar);
    } catch (err) {
      showToast(err.message || 'Could not start rematch');
    } finally {
      btn.disabled = false;
    }
  });

  el('leaveRoomBtn').addEventListener('click', async () => {
    callManager.hangup(true);
    const hostId = state.activeHostId;
    if (hostId && state.authUser) {
      await updateDoc(doc(db, 'rooms', hostId), {
        status: 'closed',
        closedBy: state.authUser.uid,
        closedByName: (state.profile && state.profile.displayName) || 'Partner',
        closedAt: Date.now()
      }).catch(() => {});
      await logSecurityEvent(state.authUser.uid, 'room_closed', `Exited room ${hostId}`);
    }
    await exitToDashboardLocal('Exited game. Returned to Dashboard.');
  });

  el('cancelReplyBtn').addEventListener('click', () => setReplyTarget(null));

  const chatBubbleBtn = el('chatBubbleBtn');
  if (chatBubbleBtn) {
    chatBubbleBtn.addEventListener('click', () => {
      setChatBubbleOpen(!state.chatOpen);
    });
  }
  const closeChatBubbleBtn = el('closeChatBubbleBtn');
  if (closeChatBubbleBtn) {
    closeChatBubbleBtn.addEventListener('click', () => {
      setChatBubbleOpen(false);
    });
  }
  const chatPeekToast = el('chatPeekToast');
  if (chatPeekToast) {
    chatPeekToast.addEventListener('click', () => {
      setChatBubbleOpen(true);
    });
  }
  const chatInputEl = el('chatInput');
  if (chatInputEl) {
    chatInputEl.addEventListener('input', () => {
      renderChatTypingSuggestions();
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.chatOpen) {
      setChatBubbleOpen(false);
    }
  });
  renderChatQuickReplies();

  el('chatForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = el('chatInput');
    const text = input.value.trim();
    if (!text || !db || !state.activeHostId || !state.authUser) return;
    input.value = '';
    renderChatTypingSuggestions();
    try {
      await sendCoupleChatMessage(text);
    } catch (err) {
      input.value = text;
      renderChatTypingSuggestions();
      showToast(err.message || 'Could not send message');
    }
  });

  const remoteVideoEl = el('remoteVideo');
  ['loadeddata', 'playing', 'resize'].forEach((evt) => {
    remoteVideoEl.addEventListener(evt, () => syncRemoteVideoUi());
  });

  el('enableMediaBtn').addEventListener('click', () => {
    primeAudioContextForAutoplay();
    el('remoteVideo').play().then(() => {
      el('enableMediaBtn').classList.add('hidden');
      const miniPlay = el('miniEnableMediaBtn');
      if (miniPlay) miniPlay.classList.add('hidden');
    }).catch(() => {});
  });

  const miniEnableBtn = el('miniEnableMediaBtn');
  if (miniEnableBtn) {
    miniEnableBtn.addEventListener('click', () => {
      primeAudioContextForAutoplay();
      el('remoteVideo').play().then(() => {
        el('enableMediaBtn').classList.add('hidden');
        miniEnableBtn.classList.add('hidden');
      }).catch(() => {});
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && callManager.callActive) {
      const rv = el('remoteVideo');
      if (rv && rv.srcObject && rv.paused) {
        rv.play().catch(() => {});
      }
    }
  });

  // WebRTC Call Buttons & Floating PiP / Mini Bar Controls
  setupFloatingCallDrag();

  const floatBtn = el('floatCallBtn');
  if (floatBtn) {
    floatBtn.addEventListener('click', () => {
      setCallUiMode(state.callUiMode === 'pip' ? 'docked' : 'pip');
    });
  }
  const miniBtn = el('miniCallBtn');
  if (miniBtn) {
    miniBtn.addEventListener('click', () => {
      setCallUiMode(state.callUiMode === 'mini' ? 'pip' : 'mini');
    });
  }
  const miniExpandBtn = el('miniExpandBtn');
  if (miniExpandBtn) {
    miniExpandBtn.addEventListener('click', () => {
      setCallUiMode('docked');
    });
  }
  const miniMicBtn = el('miniMicBtn');
  if (miniMicBtn) {
    miniMicBtn.addEventListener('click', () => {
      const muted = callManager.toggleMic();
      updateCallButtons(callManager.callActive, callManager.isVideoCall && !callManager.camMuted);
      if (muted) showToast('Microphone muted');
    });
  }
  const miniCamBtn = el('miniCamBtn');
  if (miniCamBtn) {
    miniCamBtn.addEventListener('click', async () => {
      try {
        const off = await callManager.toggleOrEnableCam();
        updateCallButtons(callManager.callActive, !off);
        if (!off && state.callUiMode === 'mini') {
          setCallUiMode('docked');
        }
      } catch (err) {
        showToast(err.message || 'Could not toggle camera');
      }
    });
  }
  const miniEndBtn = el('miniEndBtn');
  if (miniEndBtn) {
    miniEndBtn.addEventListener('click', () => {
      callManager.hangup(true);
      el('rtcStatusText').textContent = 'Call ended';
    });
  }

  const autoMinimizeForPlay = (isVideo) => {
    // Keep Video Call docked in visible split-view with the game; minimize Voice Call to slim pill
    setCallUiMode(isVideo ? 'docked' : 'mini');
  };

  const triggerVideoCallStart = async () => {
    primeMediaPlaybackForCall();
    try {
      ensurePartnerPresentForCall();
      await callManager.startCall({ video: true });
      autoMinimizeForPlay(callManager.isVideoCall);
    } catch (err) {
      showToast(err.message || 'Could not start video call');
    }
  };

  const triggerVoiceCallStart = async () => {
    primeMediaPlaybackForCall();
    try {
      ensurePartnerPresentForCall();
      await callManager.startCall({ video: false });
      autoMinimizeForPlay(false);
    } catch (err) {
      showToast(err.message || 'Could not start voice call');
    }
  };

  el('startVideoCallBtn').addEventListener('click', triggerVideoCallStart);
  el('startVoiceCallBtn').addEventListener('click', triggerVoiceCallStart);

  el('acceptVideoCallBtn').addEventListener('click', async () => {
    primeMediaPlaybackForCall();
    stopIncomingRingtone();
    el('incomingCallBar').classList.add('hidden');
    const card = el('callCard');
    if (card) card.classList.remove('call-ringing-float');
    try {
      await callManager.acceptCall({ video: true });
      autoMinimizeForPlay(callManager.isVideoCall);
    } catch (err) {
      showToast(err.message || 'Camera/Mic permission denied');
    }
  });

  el('acceptVoiceCallBtn').addEventListener('click', async () => {
    primeMediaPlaybackForCall();
    stopIncomingRingtone();
    el('incomingCallBar').classList.add('hidden');
    const card = el('callCard');
    if (card) card.classList.remove('call-ringing-float');
    try {
      await callManager.acceptCall({ video: false });
      autoMinimizeForPlay(false);
    } catch (err) {
      showToast(err.message || 'Microphone permission denied');
    }
  });

  el('rejectCallBtn').addEventListener('click', () => {
    stopIncomingRingtone();
    el('incomingCallBar').classList.add('hidden');
    const card = el('callCard');
    if (card) card.classList.remove('call-ringing-float');
    callManager.rejectCall();
  });

  el('toggleMicBtn').addEventListener('click', () => {
    callManager.toggleMic();
    updateCallButtons(callManager.callActive, callManager.isVideoCall && !callManager.camMuted);
  });

  el('toggleCamBtn').addEventListener('click', async () => {
    try {
      const off = await callManager.toggleOrEnableCam();
      updateCallButtons(callManager.callActive, !off);
      if (!off && state.callUiMode === 'mini') {
        setCallUiMode('pip');
      }
    } catch (err) {
      showToast(err.message || 'Could not enable camera');
    }
  });

  const handleFlipCamera = async () => {
    try {
      const mode = await callManager.switchCamera();
      showToast(`Switched to ${mode === 'environment' ? 'Back' : 'Front'} camera`, true);
    } catch (err) {
      showToast(err.message || 'Could not switch camera');
    }
  };
  const switchCamBtn = el('switchCamBtn');
  if (switchCamBtn) switchCamBtn.addEventListener('click', handleFlipCamera);
  const localVideoEl = el('localVideo');
  if (localVideoEl) {
    localVideoEl.addEventListener('click', () => {
      if (callManager.callActive && callManager.isVideoCall && state.callUiMode === 'pip') {
        handleFlipCamera();
      }
    });
  }

  const openE2eeModal = () => {
    syncE2eeModalUi();
    const modal = el('e2eeModal');
    if (modal) modal.classList.remove('hidden');
  };
  const e2eeBtn = el('e2eeInfoBtn');
  if (e2eeBtn) e2eeBtn.addEventListener('click', openE2eeModal);
  const miniE2eeBtn = el('miniE2eeBtn');
  if (miniE2eeBtn) miniE2eeBtn.addEventListener('click', openE2eeModal);
  const closeE2eeBtn = el('closeE2eeModalBtn');
  if (closeE2eeBtn) {
    closeE2eeBtn.addEventListener('click', () => {
      el('e2eeModal').classList.add('hidden');
    });
  }
  const e2eeModalEl = el('e2eeModal');
  if (e2eeModalEl) {
    e2eeModalEl.addEventListener('click', (e) => {
      if (e.target === e2eeModalEl) e2eeModalEl.classList.add('hidden');
    });
  }

  el('retryCallBtn').addEventListener('click', async () => {
    el('retryCallBtn').classList.add('hidden');
    el('openTurnModalBtn').classList.remove('btn-danger');
    el('openTurnModalBtn').classList.add('btn-ghost');
    state.notifiedRelayWarning = false;
    el('rtcStatusText').textContent = 'Retrying connection via TURN relay...';
    try {
      await callManager.retryConnection({ forceRelay: true });
    } catch (err) {
      showToast(err.message || 'Could not retry call');
    }
  });

  el('endCallBtn').addEventListener('click', () => {
    callManager.hangup(true);
    el('rtcStatusText').textContent = 'Call ended';
  });

  // TURN Relay Configuration & Self-Test Modal
  el('openTurnModalBtn').addEventListener('click', () => {
    const saved = loadSavedTurnConfig();
    el('turnApiUrlInput').value = saved.turnApiUrl;
    el('customTurnUrlInput').value = saved.customTurnUrl;
    el('customTurnUserInput').value = saved.customTurnUser;
    el('customTurnCredInput').value = saved.customTurnCredential;
    const relayCheck = el('forceRelayOnlyInput');
    if (relayCheck) relayCheck.checked = Boolean(saved.forceRelayOnly);
    el('turnTestResult').textContent = 'Click test to verify whether STUN and TURN relay candidates work on your connection.';
    el('turnModal').classList.remove('hidden');
  });

  el('closeTurnModalBtn').addEventListener('click', () => {
    el('turnModal').classList.add('hidden');
  });

  el('testTurnBtn').addEventListener('click', async () => {
    const out = el('turnTestResult');
    out.textContent = 'Testing STUN & TURN relay candidates (takes ~4s)...';
    try {
      const res = await runNetworkRelaySelfTest();
      if (res.ok) {
        out.textContent = `Relay READY! Gathered ${res.relayCount} TURN relay, ${res.srflxCount} STUN, ${res.hostCount} local candidates.`;
      } else {
        const authNote = res.authErrors > 0 ? ' (Public TURN rejected auth/rate-limited)' : '';
        out.textContent = `Relay FAILED${authNote}: 0 TURN relay candidates (${res.srflxCount} STUN, ${res.hostCount} local). Add a free Metered TURN API URL below for different-network calls.`;
      }
    } catch (err) {
      out.textContent = `Relay test error: ${err.message}`;
    }
  });

  el('turnConfigForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const relayCheck = el('forceRelayOnlyInput');
    saveTurnConfig({
      turnApiUrl: el('turnApiUrlInput').value,
      customTurnUrl: el('customTurnUrlInput').value,
      customTurnUser: el('customTurnUserInput').value,
      customTurnCredential: el('customTurnCredInput').value,
      forceRelayOnly: Boolean(relayCheck && relayCheck.checked)
    });
    el('turnModal').classList.add('hidden');
    showToast('Cross-network TURN relay settings saved!', true);
  });

  el('resetTurnBtn').addEventListener('click', () => {
    clearTurnConfig();
    el('turnApiUrlInput').value = '';
    el('customTurnUrlInput').value = '';
    el('customTurnUserInput').value = '';
    el('customTurnCredInput').value = '';
    const relayCheck = el('forceRelayOnlyInput');
    if (relayCheck) relayCheck.checked = false;
    showToast('Reset to default STUN/TURN relay settings.', true);
  });
}

function init() {
  const params = new URLSearchParams(window.location.search);
  const joinParam = validateHostId(params.get('join') || '');
  if (joinParam) {
    state.pendingJoinHostId = joinParam;
    el('joinHostId').value = joinParam;
  }

  initBgHearts();
  renderGamePicker();
  bindEvents();

  if (!configured || !auth || !db) {
    setView('auth');
    const msg = initError || 'Firebase scripts failed to load or config missing. Please check internet connection and refresh.';
    setLoginError(msg);
    showToast(msg);
    return;
  }

  if (joinParam) {
    showToast(`Invite for ${joinParam} ready! Sign in or create an account to join your partner.`, true);
  }

  const handleAuthUser = (user) => {
    state.authUser = user;
    if (!user) {
      callManager.hangup(false);
      unsubscribeUserListeners();
      state.profile = null;
      updateTopbar();
      setView('auth');
      return;
    }
    if (state.isRegistering) return;
    updateTopbar();
    setView('lobby');
    subscribeToUser(user.uid);
  };

  if (auth.currentUser) {
    handleAuthUser(auth.currentUser);
  }
  onAuthStateChanged(auth, handleAuthUser);
}

init();
