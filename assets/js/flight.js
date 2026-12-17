'use strict';

// The sky is a separate, transparent layer. Coordinates in the wing model
// are forward, out along the wing and up. Project the two sides separately.
function createFlight(canvas) {
  const ctx = canvas?.getContext('2d');
  if (!ctx || typeof ResizeObserver === 'undefined') return;
  const name = document.querySelector('.identity h1 span');
  const compact = matchMedia('(max-width: 760px)');
  const tau = 2 * Math.PI;
  const { sin, cos } = Math;
  const clamp = x => Math.max(0, Math.min(1, x));
  // Pairs share airspeed, but bank and flap independently.
  const flock = [
    { phase: .32, size: .43, period: 27, direction: -1, level: .18, seed: 1 },
    { phase: .17, size: .57, period: 27, direction: -1, level: .26, seed: 4 },
    { phase: .15, size: .70, period: 21, direction: 1, level: .63, seed: 2 },
    { phase: .28, size: 1, period: 21, direction: 1, level: .53, seed: 0 }
  ];
  const body = new Path2D(
    'M36 -6.6 L17 -5 Q13 -4 10 -1 Q7 3 1 3.2 L-9 2.5 L-22 4 L-18 2.1 ' +
    'L-12 1 L-22 -1 L-18 -1.8 L-9 -.7 Q-3 -3 4 -2.3 Q8 -2.5 12 -6.6 ' +
    'L5 -12.7 Q11 -11.6 16 -9 Q18 -9 20 -8 Z'
  );
  const crest = new Path2D('M6 -12.3 L16 -8.6 Q19 -8.9 25 -7.3 L15 -7.2 Z');
  let width, height, start, scale, frame;
  let seconds = 0, last = 0;

  function wing(side, beat, effort, bank) {
    // A shallow dihedral when soaring. The long wing finger trails the
    // wrist on each power stroke, then folds slightly during recovery.
    const lift = .10 + side * bank + effort * .54 * sin(beat);
    const outer = lift + effort * .36 * sin(beat - 1.12);
    const fold = effort * Math.max(0, cos(beat));
    const wrist = 26 * cos(lift);
    const tip = wrist + (38 - 6 * fold) * cos(outer);
    const project = (x, span, z) => [x + side * span * .43, -z - side * span * .43];
    const elbow = project(-1, 11, 11 * sin(lift));
    const hand = project(8 - 4 * fold, wrist, 26 * sin(lift));
    const end = project(-13 - 9 * fold, tip, 26 * sin(lift) + 38 * sin(outer) - 1);
    const mid = [hand[0] - 16, hand[1]];
    const cx = (hand[0] + end[0]) / 2;
    const cy = (hand[1] + end[1]) / 2;
    ctx.beginPath();
    ctx.moveTo(3, -1);
    ctx.lineTo(...elbow);
    ctx.lineTo(...hand);
    ctx.quadraticCurveTo(cx + 3, cy, ...end);
    ctx.quadraticCurveTo(cx - 7, cy, ...mid);
    ctx.quadraticCurveTo((mid[0] - 9) / 2, mid[1] / 2, -13, 1);
    ctx.closePath();
    ctx.fillStyle = side === 1 ? '#37566b' : '#192f42';
    ctx.fill();
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineJoin = 'round';
    ctx.lineWidth = .75;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(...hand);
    ctx.lineTo(...end);
    ctx.lineTo(...mid);
    ctx.fillStyle = '#9aacb836';
    ctx.fill();
  }

  function draw() {
    ctx.clearRect(0, 0, width, height);
    for (const bird of flock) {
      const {phase, size, period, direction, seed, level} = bird;
      if (compact.matches && seed === 1) continue;
      const u = (phase + seconds / period) % 1;
      const x = direction === 1 ? u : 1 - u;
      // Climb towards the ridge and level out above the summit.
      const arc = sin(Math.PI * x);
      const altitude = level * (1 - .36 * arc ** 4) + .04 * sin(tau * x + seed * .18);
      const t = seconds + seed * 2.9;
      const effort = clamp((sin(t * .93 + seed) - .32) * 2);
      const beat = tau * (1.23 + seed * .077) * t;
      const bank = .105 * sin(t * .78) + .07 * sin(u * tau);
      const span = scale * size * (.93 + .1 * sin(u * tau + seed));
      ctx.save();
      ctx.globalAlpha = (.42 + size * .46) * clamp(Math.min(x, 1 - x) * 10);
      ctx.translate(start + x * (width - start), height * (.14 + .82 * altitude) + span * (2 * sin(t) - 2 * effort * sin(beat - .9)));
      ctx.scale(direction * span, span);
      ctx.rotate(.10 * sin(t * .8 + seed) - .09 * cos(u * tau));
      wing(1, beat, effort, bank);
      ctx.fillStyle = '#10283b';
      ctx.fill(body);
      ctx.fillStyle = '#a36a43';
      ctx.fill(crest);
      wing(-1, beat, effort, bank);
      ctx.restore();
    }
  }

  function resize() {
    const ratio = Math.max(2, Math.min(2.5, devicePixelRatio || 1));
    const box = canvas.getBoundingClientRect();
    width = box.width;
    height = box.height;
    start = compact.matches ? 0 : Math.max(0, name.getBoundingClientRect().right - box.left + 16);
    scale = Math.min(1, (width - start) / 720, height / 185);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    draw();
  }

  function animate(now) {
    if (now - last >= 1000 / 30 - 1) {
      seconds += Math.min((now - last) / 1000, .08);
      last = now;
      draw();
    }
    frame = requestAnimationFrame(animate);
  }

  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  observer.observe(name.parentElement);
  return function setPlaying(playing) {
    if (playing && !frame) {
      last = performance.now();
      frame = requestAnimationFrame(animate);
    } else if (!playing && frame) {
      cancelAnimationFrame(frame);
      frame = null;
    }
  };
}
