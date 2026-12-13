import { playDiceRattleSound, playBonusSixChime } from './soundEffects.js?v=20261205-20';

const FACE_ANGLES = {
  1: { x: 0, y: 0 },
  6: { x: 0, y: 180 },
  2: { x: 0, y: -90 },
  5: { x: 0, y: 90 },
  3: { x: -90, y: 0 },
  4: { x: 90, y: 0 }
};

const FACES_LAYOUT = [
  { num: 1, pips: ['p-mc'] },
  { num: 2, pips: ['p-tl', 'p-br'] },
  { num: 3, pips: ['p-tl', 'p-mc', 'p-br'] },
  { num: 4, pips: ['p-tl', 'p-tr', 'p-bl', 'p-br'] },
  { num: 5, pips: ['p-tl', 'p-tr', 'p-mc', 'p-bl', 'p-br'] },
  { num: 6, pips: ['p-tl', 'p-tr', 'p-ml', 'p-mr', 'p-bl', 'p-br'] }
];

const diceHistory = new Map(); // dockKey -> { face, spinCount, timer }

/**
 * Creates a responsive 3D CSS Cube Dice button that rolls with jump/bounce
 * and lands deterministically on the rolled face (1..6) without spinning forever.
 */
export function create3dDiceWidget({
  dockKey,
  faceValue = 1,
  canRoll = false,
  animateRoll = false,
  isBonusSix = false,
  theme = '',
  onRoll = null
}) {
  const targetFace = FACE_ANGLES[faceValue] ? faceValue : 1;
  const prev = diceHistory.get(dockKey) || { face: targetFace, spinCount: 0, timer: null };
  if (prev.timer) {
    clearTimeout(prev.timer);
    prev.timer = null;
  }

  const btn = document.createElement('button');
  btn.type = 'button';
  const themeClass = theme === 'rose' ? ' dice-rose' : theme === 'sky' ? ' dice-sky' : '';
  btn.className = `ludo-dice-scene${themeClass}${canRoll ? ' is-ready' : ''}`;
  btn.disabled = !canRoll;
  btn.setAttribute('aria-label', canRoll ? 'Tap dice to roll' : `Dice showing ${targetFace}`);

  const bounceWrap = document.createElement('div');
  bounceWrap.className = 'ludo-dice-bounce-wrapper';

  const cube = document.createElement('div');
  cube.className = 'ludo-dice-cube';
  if (!animateRoll && isBonusSix && targetFace === 6) {
    cube.classList.add('bonus-six-glow');
  }

  for (const f of FACES_LAYOUT) {
    const faceEl = document.createElement('div');
    faceEl.className = `ludo-dice-face face-${f.num}`;
    for (const pipCls of f.pips) {
      const pip = document.createElement('span');
      pip.className = `pip ${pipCls}`;
      faceEl.appendChild(pip);
    }
    cube.appendChild(faceEl);
  }

  bounceWrap.appendChild(cube);
  btn.appendChild(bounceWrap);

  const shadow = document.createElement('div');
  shadow.className = 'ludo-dice-shadow';
  btn.appendChild(shadow);

  const startAngle = FACE_ANGLES[prev.face] || FACE_ANGLES[1];
  const endAngle = FACE_ANGLES[targetFace];

  if (animateRoll) {
    // Start from previous face without transition, then animate to target face
    cube.style.transition = 'none';
    cube.style.transform = `rotateX(${startAngle.x}deg) rotateY(${startAngle.y}deg)`;
    prev.spinCount += 2;
    const extraX = (prev.spinCount + (targetFace % 2)) * 360;
    const extraY = (prev.spinCount + ((targetFace + 1) % 2)) * 360;

    requestAnimationFrame(() => {
      if (!btn.isConnected) return;
      void btn.offsetWidth;
      cube.style.transition = '';
      btn.classList.remove('is-ready');
      btn.classList.add('is-rolling');
      cube.style.transform = `rotateX(${endAngle.x + extraX}deg) rotateY(${endAngle.y + extraY}deg)`;
      playDiceRattleSound();

      prev.timer = setTimeout(() => {
        prev.timer = null;
        if (!btn.isConnected) return;
        btn.classList.remove('is-rolling');
        // Normalize transform cleanly after animation completes
        cube.style.transition = 'none';
        cube.style.transform = `rotateX(${endAngle.x}deg) rotateY(${endAngle.y}deg)`;
        if (targetFace === 6) {
          cube.classList.add('bonus-six-glow');
          playBonusSixChime();
        }
      }, 760);
    });
  } else {
    cube.style.transition = 'none';
    cube.style.transform = `rotateX(${endAngle.x}deg) rotateY(${endAngle.y}deg)`;
  }

  prev.face = targetFace;
  diceHistory.set(dockKey, prev);

  if (canRoll && typeof onRoll === 'function') {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      btn.disabled = true;
      onRoll();
    });
  }

  return btn;
}
