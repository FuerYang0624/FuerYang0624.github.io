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

// The plot's animation is the only clock for both the record and its sources.
function setupWaveform() {
  const fly = window.createFlight?.(document.querySelector('.sky'));
  const trace = document.querySelector('.trace');
  const plot = trace.querySelector('.trace-plot');
  const images = plot.querySelectorAll('img');
  const credit = document.querySelector('.trace-credit');
  const sources = credit.querySelectorAll('.trace-source');
  const button = document.querySelector('.trace-toggle');
  const prevButton = document.querySelector('.trace-prev');
  const nextButton = document.querySelector('.trace-next');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let current = 0;
  let paused = motion.matches;
  let visible = true;

  function advance(direction = 1) {
    // Keep the current pair if the next records haven't loaded yet.
    for (let step = 1; step < images.length; step++) {
      const next = (current + direction * step + images.length) % images.length;
      if (!images[next].complete || !images[next].naturalWidth) continue;
      images[current].hidden = sources[current].hidden = true;
      images[next].hidden = sources[next].hidden = false;
      current = next;
      return true;
    }
    return false;
  }

  plot.addEventListener('animationiteration', event => {
    if (event.animationName === 'draw-record') advance();
  });

  function updateMotion() {
    const running = visible && !document.hidden && !paused && !credit.contains(document.activeElement);
    fly?.(running);
    if (running) trace.classList.add('replay');
    trace.classList.toggle('running', running);
    button.classList.toggle('paused', paused);
    button.title = paused ? button.dataset.play : button.dataset.pause;
    button.setAttribute('aria-label', button.title);
  }

  button.addEventListener('click', () => {
    paused = !paused;
    updateMotion();
  });
  function changeRecord(direction) {
    if (!advance(direction)) return;
    // Reset both the reveal and the baseline. Paused records stay fully visible.
    trace.classList.remove('replay');
    if (!paused) {
      void trace.offsetWidth;
      updateMotion();
    }
  }
  prevButton.addEventListener('click', () => changeRecord(-1));
  nextButton.addEventListener('click', () => changeRecord(1));
  // Do not rotate a link away while a keyboard user is reading it.
  credit.addEventListener('focusin', updateMotion);
  credit.addEventListener('focusout', updateMotion);
  motion.addEventListener?.('change', () => {
    paused = motion.matches;
    if (paused) trace.classList.remove('replay');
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
  prevButton.hidden = nextButton.hidden = images.length < 2;
}

// Draw each geological detail once, leaving a quiet rule during reading.
function setupDividers() {
  if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('revealed');
      observer.unobserve(entry.target);
    }
  });
  document.querySelectorAll('.section-rule').forEach(rule => observer.observe(rule));
}

function setupDoiLinks() {
  for (const link of document.querySelectorAll('a[data-doi]')) {
    const status = link.parentElement.querySelector('.doi-status');
    const doi = link.dataset.doi;
    link.title = link.dataset.copyHint;
    link.setAttribute('aria-label', link.title);
    let timer;

    link.addEventListener('click', async () => {
      // Start the copy in the click gesture. The native link opens independently.
      clearTimeout(timer);
      status.replaceChildren();
      try {
        await navigator.clipboard.writeText(doi);
        status.textContent = status.dataset.success;
        timer = setTimeout(() => status.replaceChildren(), 2500);
      } catch {
        // Keep a selectable identifier available when the browser blocks copying.
        const value = document.createElement('bdi');
        value.textContent = doi;
        status.append(status.dataset.failure, value);
        window.getSelection()?.selectAllChildren(value);
      }
    });
  }

  function dismiss(event) {
    for (const status of document.querySelectorAll('.doi-status:not(:empty)')) {
      if (!status.contains(event.target)) status.replaceChildren();
    }
  }
  document.addEventListener('pointerdown', dismiss);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') dismiss(event);
  });
}

// On wide screens keep the original continuous text runs and their kerning.
function setupAuthorLines() {
  const compact = window.matchMedia('(max-width: 760px)');
  for (const line of document.querySelectorAll('.paper .authors')) {
    const grouped = Array.from(line.childNodes);
    const flat = line.cloneNode(true);
    for (const name of flat.querySelectorAll('span')) name.replaceWith(...name.childNodes);
    flat.normalize();
    const continuous = Array.from(flat.childNodes);
    const refresh = () => line.replaceChildren(...(compact.matches ? grouped : continuous));
    if (!compact.matches) refresh();
    compact.addEventListener?.('change', refresh);
  }
}

if (document.body.classList.contains('homepage')) {
  setupAuthorLines();
  setupDoiLinks();
  // Some browsers ignore download attributes for file:// URLs.
  if (location.protocol === 'file:') {
    for (const link of document.querySelectorAll('a[type="application/pdf"]')) {
      link.target = '_blank';
      link.rel = 'noopener';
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
    // The build already orders the full list newest first, including same-month ties.
    const sorted = papers.slice();
    if (order === 'oldest') sorted.reverse();
    if (priority) sorted.sort((a, b) => b.dataset[order] - a.dataset[order]);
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
  setupDividers();
}
