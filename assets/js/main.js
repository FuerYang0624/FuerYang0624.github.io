'use strict';

const bar = document.querySelector('.bar');
const menu = document.querySelector('#nav');
const toggle = document.querySelector('.menu-toggle');
const language = document.querySelector('a.language');
const otherPage = language.getAttribute('href');

function setMenu(open) {
  toggle.setAttribute('aria-expanded', String(open));
  menu.classList.toggle('open', open);
}

toggle.addEventListener('click', () => setMenu(!menu.classList.contains('open')));
document.addEventListener('click', event => {
  if (!toggle.contains(event.target)) setMenu(false);
});
document.addEventListener('focusin', event => {
  if (!menu.contains(event.target) && !toggle.contains(event.target)) setMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && menu.classList.contains('open')) {
    setMenu(false);
    toggle.focus();
  }
});

// Stylised arrivals, not station data. Each sample keeps its x position.
// Staggered arrival times carry energy across the baseline as the coda decays.
function createTrace(canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Sum irregular frequencies once, so the trace is smooth in time and never
  // flickers with frame-by-frame random noise.
  const count = 960;
  const tau = Math.PI * 2;
  function band(low, high, seed) {
    const a = new Float32Array(count + 1);
    const b = new Float32Array(count + 1);
    for (let k = 0; k < 16; k++) {
      const phase = seed + k * 7.137;
      const frequency = low + (high - low) * (k + 0.5 + 0.4 * Math.sin(phase)) / 16;
      for (let i = 0; i <= count; i++) {
        const angle = tau * frequency * i / count + 13 * Math.cos(phase);
        a[i] += Math.sin(angle) / 4;
        b[i] += Math.cos(angle) / 4;
      }
    }
    return { a, b };
  }

  const onset = band(68, 175, 1);
  const shear = band(27, 86, 2);
  const swell = band(8, 27, 3);
  const smooth = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
  function pulse(age, rise, decay) {
    if (age < rise) return smooth(age / rise);
    return Math.exp((rise - age) / decay);
  }

  return function draw(seconds, endTaper) {
    // A larger event and a shorter, weaker one, with a quiet gap between them.
    const cycle = seconds % 14;
    const second = cycle >= 7.6;
    const time = second ? (cycle - 7.6) * 1.19 : cycle;
    const gain = (second ? 0.59 : 1) * smooth((7.4 - time) / 1.4);
    const phase = second ? 3.7 : 0;
    const p = time * 18.3 + phase;
    const s = time * 11.6 + phase * 2;
    const l = time * 5.1 - phase;
    const pc = Math.cos(p), ps = Math.sin(p);
    const sc = Math.cos(s), ss = Math.sin(s);
    const lc = Math.cos(l), ls = Math.sin(l);
    const { width, height } = canvas;
    const centre = height / 2;
    ctx.clearRect(0, 0, width, height);
    ctx.beginPath();
    ctx.moveTo(0, centre);
    for (let i = 1; i <= count; i++) {
      const x = i / count;
      // Small early arrivals outrun the strong motion and longer-period waves.
      const first = pulse(time - 0.12 - 2.35 * x, 0.16, 0.42);
      const strong = pulse(time - 0.52 - 3.75 * x, 0.25, 0.64);
      const late = pulse(time - 0.96 - 4.22 * x, 0.38, 0.92);
      const fine = onset.a[i] * pc - onset.b[i] * ps;
      const middle = shear.a[i] * sc - shear.b[i] * ss;
      const long = swell.a[i] * lc - swell.b[i] * ls;
      const signal = first * 0.115 * fine + strong * (0.81 * middle + 0.27 * fine)
        + late * (0.47 * long + 0.12 * middle);
      const edge = smooth(x / 0.17) * smooth((1 - x) / endTaper);
      const offset = edge * gain * Math.tanh(signal);
      ctx.lineTo(x * width, centre + (centre - 2) * offset);
    }
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#fff';
    ctx.stroke();
  };
}

function setupWaveform() {
  const trace = document.querySelector('.trace');
  const canvas = document.createElement('canvas');
  const draw = createTrace(canvas);
  if (!draw) return;
  const button = document.querySelector('.trace-toggle');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let paused = motion.matches;
  let visible = true;
  let frame = null;
  let lastTime = null;
  let elapsed = 0;
  let endTaper;

  function resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = trace.clientWidth;
    // Give the pause button clearance even on narrow displays.
    endTaper = Math.max(0.16, 100 / width);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(trace.clientHeight * ratio);
    canvas.getContext('2d').lineWidth = (width < 500 ? 1.1 : 1.4) * ratio;
    draw(elapsed, endTaper);
  }

  function animate(now) {
    if (lastTime !== null) elapsed += Math.min(now - lastTime, 64) / 1000;
    lastTime = now;
    draw(elapsed, endTaper);
    frame = requestAnimationFrame(animate);
  }

  function updateMotion() {
    const running = visible && !document.hidden && !paused;
    if (running && frame === null) {
      if (!canvas.isConnected) {
        trace.replaceChildren(canvas);
        resize();
        if ('ResizeObserver' in window) new ResizeObserver(resize).observe(trace);
        else window.addEventListener('resize', resize);
      }
      frame = requestAnimationFrame(animate);
    } else if (!running && frame !== null) {
      cancelAnimationFrame(frame);
      frame = lastTime = null;
    }
    button.classList.toggle('paused', paused);
    button.title = paused ? button.dataset.play : button.dataset.pause;
    button.setAttribute('aria-label', button.title);
  }

  button.addEventListener('click', () => {
    paused = !paused;
    updateMotion();
  });
  motion.addEventListener?.('change', () => {
    paused = motion.matches;
    updateMotion();
  });
  document.addEventListener('visibilitychange', updateMotion);
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      updateMotion();
    });
    observer.observe(trace);
  }
  updateMotion();
  button.hidden = false;
}

if (document.body.classList.contains('homepage')) {
  // Chrome opens local file:// links as text. Use the same citation inline offline.
  if (location.protocol === 'file:') {
    for (const link of document.querySelectorAll('a[data-bib]')) {
      link.href = 'data:application/x-bibtex;charset=utf-8,' + encodeURIComponent(link.dataset.bib + '\n');
    }
  }

  const links = Array.from(menu.querySelectorAll('a'));
  const sections = links.map(link => document.querySelector(link.hash));
  let active = -1;
  let scheduled = false;

  const output = document.getElementById('publications');
  const tabs = Array.from(output.querySelectorAll('.output-tabs a'));
  const lists = tabs.map(tab => document.getElementById(tab.getAttribute('aria-controls')));
  const papers = Array.from(lists[0].querySelectorAll('.paper'));
  const tools = output.querySelector('.tools');
  const filter = document.getElementById('role-filter');
  const sort = document.getElementById('paper-sort');
  const note = output.querySelector('.results-note');
  let selected = 0;

  function arrangePapers() {
    const role = filter.value;
    const order = sort.value;
    const priority = order === 'first' || order === 'corresponding';
    const matches = paper => role === 'all' || paper.dataset[role] === '1';
    const sorted = papers.slice().sort((a, b) => {
      const rank = priority ? b.dataset[order] - a.dataset[order] : 0;
      return rank || (order === 'oldest' ? 1 : -1) * (a.dataset.date - b.dataset.date);
    });
    for (const paper of sorted) paper.hidden = !matches(paper);
    lists[0].append(...sorted);
    const shown = sorted.filter(matches);
    const empty = !shown.length;
    const fallback = !empty && priority && !shown.some(paper => paper.dataset[order] === '1');
    note.hidden = selected !== 0 || !(empty || fallback);
    note.children[0].hidden = !empty;
    note.children[1].hidden = !fallback;
  }

  filter.addEventListener('change', arrangePapers);
  sort.addEventListener('change', arrangePapers);
  note.querySelector('button').addEventListener('click', () => {
    filter.value = 'all';
    sort.value = 'newest';
    arrangePapers();
    filter.focus({ preventScroll: true });
  });

  // Keep native anchor navigation and browser history for each research output.
  function showOutput(hash) {
    const target = document.getElementById(hash.slice(1));
    const index = tabs.findIndex((tab, i) => tab.hash === hash || lists[i].contains(target));
    if (index < 0) return;
    selected = index;
    tabs.forEach((tab, i) => {
      lists[i].hidden = i !== index;
      if (i === index) tab.setAttribute('aria-current', 'location');
      else tab.removeAttribute('aria-current');
    });
    tools.hidden = index !== 0;
    if (target?.classList.contains('paper') && target.hidden) filter.value = 'all';
    arrangePapers();
    update();
  }

  showOutput('#publications');
  showOutput(location.hash);
  document.addEventListener('click', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const link = event.target.closest('a[href^="#"]');
    if (link) showOutput(link.hash);
  });
  window.addEventListener('hashchange', () => {
    showOutput(location.hash);
    const item = document.getElementById(location.hash.slice(1));
    if (item?.matches('.paper, .project')) item.scrollIntoView();
  });

  const contact = document.getElementById('contact');
  const copyButton = contact.querySelector('.copy-btn');
  if (copyButton) {
    const address = contact.querySelector('.email-address');
    const status = contact.querySelector('.copy-status');
    let timer;

    function selectAddress() {
      const range = document.createRange();
      range.selectNodeContents(address);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }

    async function copyEmail() {
      // Start writing during the click, before a smooth scroll can finish.
      let copied = false;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(address.textContent);
          copied = true;
        } else {
          // Local previews and older browsers may lack the Clipboard API.
          selectAddress();
          copied = document.execCommand('copy');
          if (copied) window.getSelection().removeAllRanges();
        }
      } catch {
        // A browser that blocks writing should still allow a manual copy.
      }
      if (!copied) selectAddress();
      clearTimeout(timer);
      copyButton.classList.toggle('is-copied', copied);
      status.classList.toggle('manual', !copied);
      status.textContent = copied ? status.dataset.success : status.dataset.failure;
      timer = setTimeout(() => {
        status.textContent = '';
        copyButton.classList.remove('is-copied');
      }, copied ? 3500 : 8500);
    }

    copyButton.addEventListener('click', copyEmail);
    document.querySelector('[data-email-jump]').addEventListener('click', event => {
      if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const hash = event.currentTarget.hash;
      if (location.hash !== hash) history.pushState(null, '', hash);
      event.preventDefault();
      address.parentElement.focus({ preventScroll: true });
      copyEmail();
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      contact.scrollIntoView({ behavior: reduce ? 'instant' : 'smooth', block: 'start' });
      if (reduce) selectSection();
      else update();
    });
  }

  function selectSection() {
    scheduled = false;
    if (bar) bar.classList.toggle('scrolled', window.scrollY > 12);
    const limit = Math.max(100, window.innerHeight * 0.2);
    let index = 0;
    sections.forEach((section, i) => {
      if (section.getBoundingClientRect().top < limit) index = i;
    });
    if (innerHeight + scrollY >= document.documentElement.scrollHeight - 3) {
      const target = links.findIndex(link => link.hash === location.hash);
      const requested = sections[target]?.getBoundingClientRect();
      index = requested && requested.top > 0 && requested.top < innerHeight ? target : sections.length - 1;
    }
    if (active !== index) {
      links[active]?.removeAttribute('aria-current');
      active = index;
      links[index].setAttribute('aria-current', 'location');
    }
    const fragment = sections[index] === output ? tabs[selected].hash : links[index].hash;
    const href = otherPage + (index ? fragment : '');
    if (language.getAttribute('href') !== href) language.href = href;
  }

  function update() {
    if (!scheduled) requestAnimationFrame(selectSection);
    scheduled = true;
  }
  selectSection();
  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update);
  window.addEventListener('load', update);
  window.addEventListener('hashchange', update);
  setupWaveform();
}
