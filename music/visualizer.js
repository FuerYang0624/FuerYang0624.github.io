// Match the display to the native media clock. An asynchronous spectrum file
// keeps sound independent of rendering, autoplay policies and Web Audio support.
window.createAttuneVisualizer = function (audio, wave, staff) {
  'use strict';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const art = document.querySelector('.art');
  const TAU = Math.PI * 2;
  const surface = canvas => ({canvas, ctx:canvas.getContext('2d'), width:0, height:0});
  const meter = surface(wave), score = surface(staff);
  let song, frames, frameCount, fps, bands;
  let raf, sounding = false, visible = true, lastStaff = -1;
  let dark, mid, top, backdrop;
  let albumY, albumX, albumWidth, phone, margin;
  const levels = new Float32Array(48);
  let style = 'sound', colors, previousTime = -1;
  let accents = [], lastEnergy = 0, lastAccent = -1;

  function fit(view) {
    const scale = Math.min(2, window.devicePixelRatio || 1);
    const {canvas, ctx} = view;
    view.width = canvas.clientWidth;
    view.height = canvas.clientHeight;
    canvas.width = Math.round(view.width * scale);
    canvas.height = Math.round(view.height * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
  }
  function resize() {
    fit(meter);
    fit(score);
    const rect = art.getBoundingClientRect(), box = staff.getBoundingClientRect();
    const player = wave.getBoundingClientRect();
    albumX = rect.left - box.left;
    albumWidth = rect.width;
    albumY = rect.top - box.top + rect.height * .53;
    phone = player.top > rect.bottom;
    margin = player.left - box.left;
    dark = document.documentElement.dataset.theme === 'dark';
    const styles = getComputedStyle(document.documentElement);
    mid = styles.getPropertyValue('--staff');
    top = styles.getPropertyValue('--gold');
    backdrop = styles.getPropertyValue('--accent');
    const gradient = stops => {
      const gradient = meter.ctx.createLinearGradient(0, 0, meter.width, 0);
      stops.forEach((color, i) => gradient.addColorStop(i / (stops.length - 1), color));
      return gradient;
    };
    colors = {
      ink:gradient(dark
        ? ['#598cce','#7bdfff','#c9d9ff','#ada6ff','#ffcc9a']
        : ['#78b8de','#278ac2','#254f9c','#7061ab','#d69a68']),
      mist:gradient(dark ? ['#439bff','#a296ff'] : ['#54c6fa','#8c86ed']),
      gold:gradient(dark ? ['#80c7ff','#fff5ca','#f4aa71'] : ['#58a5d7','#9583bb','#d4813c']),
    };
    lastStaff = -1;
    draw();
  }
  function getFrames() {
    const data = window.AttuneSpectrum;
    const encoded = data?.tracks[song.key];
    if (!encoded || frames) return;
    fps = data.fps;
    bands = data.bands;
    const bytes = atob(encoded);
    frames = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) frames[i] = bytes.charCodeAt(i);
    frameCount = frames.length / bands;
  }

  // Curved staff behind the sleeve. The notes are decorative shapes, and
  // the accent on each one follows the loudness of the recording.
  function note(ctx, x, y, scale, tilt, double) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);
    ctx.scale(scale, scale);
    const head = (x,y) => {
      ctx.beginPath();
      ctx.ellipse(x, y, 5.9, 3.9, -.46, 0, TAU);
      ctx.fill();
    };
    head(0,0);
    ctx.fillRect(3.9,-22,1.6,21);
    ctx.beginPath();
    ctx.moveTo(3.9,-22);
    if (double) {
      ctx.lineTo(22,-26);
      ctx.lineTo(22,-22);
      ctx.lineTo(3.9,-18);
      ctx.fill();
      ctx.fillRect(20.4,-24,1.6,19.1);
      head(16.5,-4);
    } else {
      ctx.bezierCurveTo(7,-17,17,-16,12,-6);
      ctx.bezierCurveTo(13,-13,8,-13,4,-16);
      ctx.fill();
    }
    ctx.restore();
  }
  function drawStaff(time, energy) {
    const {ctx, width:w, height:h} = score;
    ctx.clearRect(0, 0, w, h);
    const edge = albumX + albumWidth;
    const end = phone ? w : margin + 15;
    const spread = phone ? 7.4 : Math.min(12, albumWidth / 30);
    const height = phone ? 28 : Math.min(51, albumWidth / 8);
    function curve(x) {
      return albumY + height * Math.sin((x - albumX) * 5.4 / albumWidth - .25 + .14 * Math.sin(time * .6)) +
        height * .34 * Math.cos((x - edge) * 10 / albumWidth + time * .37);
    }
    const strength = phone ? .29 : .31;
    const ink = ctx.createLinearGradient(0,0,end,0);
    ink.addColorStop(0, mid);
    ink.addColorStop(.05, mid);
    ink.addColorStop(.65, mid);
    ink.addColorStop(.86, mid);
    ink.addColorStop(1, phone ? mid : 'transparent');
    ctx.strokeStyle = ink;
    ctx.lineWidth = .85;
    ctx.globalAlpha = strength;
    for (let j = -2; j <= 2; j++) {
      ctx.beginPath();
      for (let x = 0; x <= end; x += 4) {
        const y = curve(x) + j * spread * (1 + .23 * Math.sin(x / 67 + time * .6));
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    const narrow = albumX < 84;
    const notes = [
      [albumX * .23, 1, .66], [albumX * (narrow ? .52 : .65), -1, 1.04],
      [edge + (end-edge) * .14, 1, .95], [edge + (end-edge) * (phone ? .69 : .49), -1, .68],
    ];
    for (const [i,[x,level,size]] of notes.entries()) {
      if (!phone && narrow && (i === 0 || i === 3)) continue;
      if (i === 3 && end-edge < (phone ? 51 : 92)) continue;
      const shift = Math.cos(time * .84 + i * 4) * (narrow ? 2 : phone ? 3 : 6);
      const y = curve(x + shift) + level * spread + Math.sin(time * 1.4 + i) * 3 - energy * 5;
      ctx.globalAlpha = .65 + .19 * energy;
      ctx.fillStyle = i === 1 || i === 3 ? top : backdrop;
      note(ctx, x + shift, y, (size + .09 * energy) * (phone ? .72 : 1),
        -.2 + .22 * Math.sin(i + time * .5), i === 1 || i === 2);
    }
    // A sudden rise in energy lifts a note off the staff. Use media time for
    // its entire flight so pausing freezes it and seeking never replays it.
    if (sounding && !reduced.matches && energy - lastEnergy > .038 && time - lastAccent > .95) {
      accents.push({born:time, side:Math.floor(time * 2) % 2});
      lastAccent = time;
    }
    lastEnergy = energy;
    accents = accents.filter(a => time >= a.born && time - a.born < 2.2);
    for (const {born, side} of accents) {
      const u = (time - born) / 2.2;
      const x = (side ? notes[2][0] : notes[1][0]) + Math.sin(u * 5) * (narrow ? 5 : 13);
      const y = curve(x) - (phone ? 20 + 58 * u : 30 + 115 * u);
      ctx.fillStyle = side ? top : mid;
      ctx.globalAlpha = .69 * Math.sin(Math.PI * u);
      note(ctx, x, y, (phone ? .49 : .67) * (1-.3*u), .17 + .42 * Math.cos(u * 6), false);
    }
    ctx.globalAlpha = 1;
  }

  // Use the media clock for both styles. The waveform samples the envelope of
  // each band, while the ribbons bend with the bass, midrange and treble.
  function drawWave(time, energy, low, body, air) {
    const {ctx, width:w, height:h} = meter;
    const center = h * .5;
    const full = style === 'silk';
    const height = (center - 3) * Math.min(1, energy * 1.32 + .26);
    const points = Math.ceil(w / 2.4);
    const count = levels.length;
    const t = time * 1.65;
    const a = t * .78 + low * 1.6, b = t * -1.24 + body * 2.2;
    const c = t * .55 - air * 1.4;
    const {ink, mist, gold} = colors;
    const at = x => {
      const pos = x * (count - 1), left = Math.floor(pos);
      return levels[left] + (levels[Math.min(count-1, left+1)] - levels[left]) * (pos - left);
    };
    ctx.clearRect(0,0,w,h);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // A fan of phase-shifted contours crosses at the centre of the sound.
    // Each strand has a different harmonic mix, including the two outer rims.
    const layers = full ? 22 : 5;
    for (let k = 0; k <= layers; k++) {
      const v = k / layers;
      const edge = k === 0 || k === layers;
      ctx.beginPath();
      for (let i = 0; i <= points; i++) {
        const x = i / points, phase = x * TAU;
        const taper = Math.pow(Math.sin(x * Math.PI), 1.18);
        const u = (.56 + low * .42) * Math.sin(phase*1.68 + a + v*3.6) +
          (.17 + body * .39) * Math.sin(phase*3.46 + b - v*2.1) +
          (.06 + air * .19) * Math.sin(phase*5.2 + c + v*5);
        const y = Math.tanh(u) * taper * height * (full ? 1.12 : .72);
        ctx.lineTo(x * w, center + y);
      }
      ctx.strokeStyle = k === 0 ? gold : ink;
      ctx.lineWidth = edge ? 1.35 : full ? .86 : .7;
      ctx.globalAlpha = (edge ? .98 : .54) * (full ? 1 : .54);
      ctx.stroke();
      if (edge) {
        ctx.lineTo(w,center);
        ctx.lineTo(0,center);
        ctx.globalAlpha = full ? .17 : .07;
        ctx.fillStyle = mist;
        ctx.fill();
      }
    }
    if (!full) {
      // Keep the pitch of the strokes almost constant on narrow screens.
      const n = Math.max(74, Math.round(w / 4.3));
      const step = w / n;
      ctx.strokeStyle = ink;
      ctx.lineWidth = step * .54;
      ctx.globalAlpha = 1;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = (i+.5)/n;
        const level = at(x), envelope = Math.sin(x * Math.PI);
        const ripple = .77 + .15 * Math.cos(x * 58 + b) + .08 * Math.cos(x * 108 + a);
        const amp = .35 + (center - 3) * envelope *
          Math.min(1, (.08 + level * .94 + energy * .13) * ripple);
        const px = (i+.5) * step;
        ctx.moveTo(px, center - amp);
        ctx.lineTo(px, center + amp);
      }
      ctx.stroke();
    }
    // Tiny points of reflected light drift out from the strongest bands.
    for (let i = 0; i < count; i++) {
      const level = levels[i];
      if (level < .36) continue;
      const progress = (i * .618 + time * .37) % 1;
      const x = (i + .5) / count, dir = i % 2 ? -1 : 1;
      const spread = (full ? .55 : .79) * level + progress * .48;
      const y = center + dir * (center-2) * Math.sin(x * Math.PI) * spread;
      ctx.globalAlpha = Math.max(0,level-.24) * Math.sin(progress * Math.PI);
      ctx.fillStyle = i % 3 ? ink : gold;
      ctx.beginPath();
      ctx.arc(x*w + Math.cos(progress * 4 + i)*6, y, .5 + .98*level, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function draw() {
    if (!song || !meter.width || !meter.height) return;
    getFrames();
    const time = audio.currentTime;
    const idle = reduced.matches || !frames || (time < .02 && audio.paused);
    const position = idle ? 0 : Math.min(frameCount - 1, time * fps);
    const frame = Math.floor(position), mix = position - frame;
    const offset = frame * bands, next = Math.min(frameCount - 1, frame + 1) * bands;
    const elapsed = time - previousTime;
    if (elapsed < 0 || elapsed > .18 || idle) {
      accents = [];
      lastAccent = time - .2;
      lastEnergy = 0;
    }
    previousTime = time;
    let low = 0, body = 0, air = 0;
    for (let i = 0; i < levels.length; i++) {
      if (idle) {
        const peak = song.peaks[Math.floor(i * song.peaks.length / levels.length)] / 1000;
        levels[i] = .14 + Math.pow(peak, song.opus ? .75 : 2.8) * .86;
      } else {
        levels[i] = (frames[offset+i] * (1-mix) + frames[next+i] * mix) / 255;
      }
      if (i < 16) low += levels[i];
      else if (i < 32) body += levels[i];
      else air += levels[i];
    }
    const energy = (low + body + air) / levels.length;
    drawWave(idle ? 0 : time, energy, low / 16, body / 16, air / 16);
    const tick = reduced.matches ? 0 : Math.floor(time * 24);
    if (tick !== lastStaff) {
      lastStaff = tick;
      drawStaff(reduced.matches ? 0 : time, energy);
    }
  }
  function schedule() {
    cancelAnimationFrame(raf);
    if (document.hidden || !visible) return;
    draw();
    if (sounding && !audio.paused && !reduced.matches) raf = requestAnimationFrame(schedule);
  }
  function setTrack(track) {
    song = track;
    frames = null;
    previousTime = lastStaff = -1;
    draw();
  }
  audio.addEventListener('playing', () => { sounding = true; schedule(); });
  for (const event of ['pause','ended','waiting','emptied','error']) {
    audio.addEventListener(event, () => { sounding = false; schedule(); });
  }
  audio.addEventListener('seeked', schedule);
  document.addEventListener('visibilitychange', schedule);
  reduced.addEventListener('change', () => { lastStaff = -1; schedule(); });
  const observer = new ResizeObserver(resize);
  for (const element of [wave,staff,art]) observer.observe(element);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    schedule();
  }).observe(staff);
  document.querySelector('script[src^="spectrum.js"]').addEventListener('load', schedule);
  function setStyle(next) {
    style = next;
    draw();
  }
  return {setTrack, resize, setStyle};
};
