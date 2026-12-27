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
  let highlight = [], previousTime = -1;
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
    const end = phone ? w : margin + 45;
    const spread = phone ? 6.7 : 10;
    const height = phone ? 28 : 51;
    function curve(x) {
      return albumY + height * Math.sin((x - albumX) * 5.4 / albumWidth - .25 + .14 * Math.sin(time * .6)) +
        height * .34 * Math.cos((x - edge) * 10 / albumWidth + time * .37);
    }
    const strength = phone ? .29 : .26;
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
      const shift = Math.cos(time * .84 + i * 4) * (narrow ? 2 : phone ? 3 : 7);
      const y = curve(x + shift) + level * spread + Math.sin(time * 1.4 + i) * 3 - energy * 5;
      ctx.globalAlpha = .58 + .17 * energy;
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

  function draw() {
    if (!song || !meter.width || !meter.height) return;
    getFrames();
    const time = audio.currentTime;
    const idle = reduced.matches || !frames || (time < .02 && audio.paused);
    const {ctx, width:w, height:h} = meter;
    const position = idle ? 0 : Math.min(frameCount - 1, time * fps);
    const frame = Math.floor(position), mix = position - frame;
    const offset = frame * bands, next = Math.min(frameCount - 1, frame + 1) * bands;
    const count = bands || 48, step = w / count;
    const thickness = step * .54, round = thickness / 2;
    const base = Math.round(h * .77);
    const elapsed = time - previousTime;
    if (elapsed < 0 || elapsed > .18 || idle) {
      highlight = [];
      accents = [];
      lastAccent = time - .2;
      lastEnergy = 0;
    }
    previousTime = time;
    const gradient = ctx.createLinearGradient(0, base, 0, 0);
    gradient.addColorStop(0, dark ? '#739ccb' : '#214465');
    gradient.addColorStop(.5, dark ? '#aed8ff' : '#477ca4');
    gradient.addColorStop(.81, dark ? '#ffe7b9' : '#d2a45e');
    const mirror = ctx.createLinearGradient(0, base, 0, h);
    mirror.addColorStop(0, dark ? '#8ebef469' : '#5186ae50');
    mirror.addColorStop(1, 'transparent');
    ctx.clearRect(0,0,w,h);
    let energy = 0;
    for (let i = 0; i < count; i++) {
      let level;
      if (idle) {
        const peak = song.peaks[Math.floor(i * song.peaks.length / count)] / 1000;
        level = Math.pow(peak, song.opus ? .94 : 3.2) * .94;
      } else {
        level = (frames[offset+i] * (1-mix) + frames[next+i] * mix) / 255;
      }
      energy += level / count;
      // Taper the two edges while retaining the original low-to-high order.
      const v = Math.pow(level, 1.15) * (.56 + .44 * Math.sin((i + .5) / count * Math.PI));
      const height = 3 + v * (base - 7), x = (i + .5) * step;
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.roundRect(x-round, base-height, thickness, height, round);
      ctx.fill();
      ctx.fillStyle = mirror;
      ctx.beginPath();
      ctx.roundRect(x-round, base+3, thickness, height * .3, round);
      ctx.fill();
      // Trace falling peak markers with time-based decay at any display rate.
      const peak = highlight[i] = Math.max(height, (highlight[i] || 0) - elapsed * h * .72);
      if (!idle && peak-height > 5 && peak > base*.3) {
        ctx.fillStyle = top;
        ctx.globalAlpha = Math.min(.88, peak / base);
        ctx.beginPath();
        ctx.arc(x, base-peak, Math.min(1.7,round), 0, TAU);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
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
    highlight = [];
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
  return {setTrack, resize};
};
