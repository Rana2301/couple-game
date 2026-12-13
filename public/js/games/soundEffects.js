/**
 * Synthesized procedural game sound effects (Web Audio API).
 * Copyright-free, zero external audio assets, Safari 12+ compatible.
 */

const SFX_STORAGE_KEY = 'couplegoal_sfx';

let audioCtx = null;
let noiseBuffer = null;

function getStorage() {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch (_err) {
    return null;
  }
}

export function isSoundEnabled() {
  const ls = getStorage();
  if (!ls) return true;
  return ls.getItem(SFX_STORAGE_KEY) !== 'off';
}

export function setSoundEnabled(enabled) {
  const ls = getStorage();
  if (ls) {
    ls.setItem(SFX_STORAGE_KEY, enabled ? 'on' : 'off');
  }
  if (enabled) unlockAudio();
}

export function toggleSound() {
  const next = !isSoundEnabled();
  setSoundEnabled(next);
  if (next) {
    playQuizPickSound();
  }
  return next;
}

function getReadyCtx() {
  if (!isSoundEnabled()) return null;
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!audioCtx) {
    audioCtx = new AudioCtx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx.state === 'running' ? audioCtx : null;
}

export function unlockAudio() {
  try {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!audioCtx) audioCtx = new AudioCtx();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  } catch (_err) {
    // Ignore audio context errors
  }
}

function playTone({ freq = 440, endFreq = null, duration = 0.08, delay = 0, type = 'triangle', volume = 0.12 }) {
  try {
    const ctx = getReadyCtx();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq && endFreq > 0) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, t + duration);
    }
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.01);
  } catch (_err) {
    // Ignore
  }
}

function playCardWhooshNoise(delay = 0, duration = 0.09, centerFreq = 1600, volume = 0.11) {
  try {
    const ctx = getReadyCtx();
    if (!ctx) return;
    if (!noiseBuffer || noiseBuffer.sampleRate !== ctx.sampleRate) {
      const length = Math.floor(ctx.sampleRate * 0.25);
      noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(centerFreq, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(400, centerFreq * 0.45), t + duration);
    filter.Q.value = 1.4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(t);
    src.stop(t + duration + 0.01);
  } catch (_err) {
    // Ignore
  }
}

export function playDiceRattleSound() {
  unlockAudio();
  const delays = [0, 0.14, 0.29, 0.48];
  for (let idx = 0; idx < delays.length; idx += 1) {
    playTone({
      freq: 620 + idx * 110 + Math.random() * 80,
      endFreq: 190,
      duration: 0.055,
      delay: delays[idx],
      type: 'triangle',
      volume: 0.15 - idx * 0.02
    });
  }
}

export function playBonusSixChime() {
  const notes = [523.25, 659.25, 783.99, 1046.5];
  for (let i = 0; i < notes.length; i += 1) {
    playTone({ freq: notes[i], duration: 0.2, delay: i * 0.06, type: 'triangle', volume: 0.1 });
  }
}

export function playPinHopSequence(stepCount = 1, startDelayMs = 0, stepMs = 62) {
  const count = Math.min(12, Math.max(1, stepCount));
  const baseDelay = Math.max(0, startDelayMs) / 1000;
  const interval = Math.max(0.04, stepMs / 1000);
  for (let i = 0; i < count; i += 1) {
    playTone({
      freq: 460 + (i % 6) * 45,
      endFreq: 280,
      duration: 0.055,
      delay: baseDelay + i * interval,
      type: 'sine',
      volume: 0.12
    });
  }
}

export function playPinCaptureSound() {
  playTone({ freq: 580, endFreq: 135, duration: 0.28, delay: 0, type: 'sawtooth', volume: 0.09 });
  playTone({ freq: 240, endFreq: 95, duration: 0.22, delay: 0.08, type: 'triangle', volume: 0.12 });
}

export function playLadderClimbSound() {
  const notes = [440, 554.37, 659.25, 880, 1108.73];
  for (let i = 0; i < notes.length; i += 1) {
    playTone({ freq: notes[i], duration: 0.14, delay: i * 0.055, type: 'triangle', volume: 0.11 });
  }
}

export function playCardThrowSound() {
  unlockAudio();
  playCardWhooshNoise(0, 0.085, 2200, 0.14);
  playTone({ freq: 310, endFreq: 120, duration: 0.06, delay: 0.045, type: 'triangle', volume: 0.11 });
}

export function playCardDrawSound() {
  unlockAudio();
  playCardWhooshNoise(0, 0.075, 1450, 0.11);
  playTone({ freq: 520, endFreq: 680, duration: 0.05, delay: 0.02, type: 'sine', volume: 0.06 });
}

export function playUnoShoutSound() {
  unlockAudio();
  playTone({ freq: 659.25, duration: 0.11, delay: 0, type: 'triangle', volume: 0.13 });
  playTone({ freq: 987.77, duration: 0.2, delay: 0.09, type: 'triangle', volume: 0.14 });
}

export function playChipDropSound() {
  unlockAudio();
  playTone({ freq: 340, endFreq: 115, duration: 0.08, delay: 0.04, type: 'triangle', volume: 0.16 });
  playTone({ freq: 520, endFreq: 180, duration: 0.06, delay: 0.13, type: 'triangle', volume: 0.1 });
  playTone({ freq: 410, endFreq: 210, duration: 0.04, delay: 0.19, type: 'sine', volume: 0.06 });
}

export function playQuizPickSound() {
  unlockAudio();
  playTone({ freq: 587.33, endFreq: 880, duration: 0.09, delay: 0, type: 'sine', volume: 0.09 });
}

export function playCardFlipSound() {
  playCardWhooshNoise(0, 0.09, 1750, 0.1);
  playTone({ freq: 440, endFreq: 660, duration: 0.12, delay: 0.03, type: 'triangle', volume: 0.09 });
}

export function playStarRateSound(stars = 5) {
  unlockAudio();
  const count = Math.min(5, Math.max(1, Number(stars) || 3));
  const scale = [523.25, 587.33, 659.25, 783.99, 1046.5];
  for (let i = 0; i < count; i += 1) {
    playTone({ freq: scale[i], duration: 0.13, delay: i * 0.05, type: 'triangle', volume: 0.1 });
  }
}

export function playWinFanfareSound() {
  unlockAudio();
  const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
  for (let i = 0; i < notes.length; i += 1) {
    playTone({
      freq: notes[i],
      duration: i === notes.length - 1 ? 0.42 : 0.16,
      delay: i * 0.085,
      type: 'triangle',
      volume: 0.12
    });
  }
}

export function playIncomingRingPulse() {
  unlockAudio();
  playTone({ freq: 587.33, duration: 0.16, delay: 0, type: 'sine', volume: 0.09 });
  playTone({ freq: 783.99, duration: 0.18, delay: 0.18, type: 'sine', volume: 0.09 });
  playTone({ freq: 987.77, duration: 0.24, delay: 0.38, type: 'sine', volume: 0.08 });
}

export function playCallConnectedChime() {
  unlockAudio();
  playTone({ freq: 523.25, duration: 0.1, delay: 0, type: 'sine', volume: 0.07 });
  playTone({ freq: 783.99, duration: 0.16, delay: 0.09, type: 'sine', volume: 0.08 });
}
