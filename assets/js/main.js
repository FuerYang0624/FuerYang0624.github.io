'use strict';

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

if (document.body.classList.contains('homepage')) {
  // Chrome opens local file:// links as text. Use the same citation inline offline.
  if (location.protocol === 'file:') {
    for (const link of document.querySelectorAll('a[data-bib]')) {
      link.href = 'data:application/x-bibtex;charset=utf-8,' + encodeURIComponent(link.dataset.bib + '\n');
    }
  }

  const links = Array.from(menu.querySelectorAll('a'));
  const sections = links.map(link => document.querySelector(link.hash));
  const reader = document.querySelector('.reader');
  const panels = document.querySelector('.topics');
  const topics = Array.from(panels.children);
  let active = -1;
  let scheduled = false;

  function selectSection() {
    scheduled = false;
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
      language.href = otherPage + (index ? links[index].hash : '');
    }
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
  // The original fragment links still reveal each topic without JavaScript.
  if (typeof reader.showModal === 'function') {
    let lastOpener;

    document.addEventListener('click', event => {
      if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
      const link = event.target.closest('a[href^="#"]');
      if (!link) return;
      if (link.classList.contains('dismiss') && reader.open) {
        event.preventDefault();
        reader.close();
        return;
      }
      const topic = topics.find(panel => '#' + panel.id === link.hash);
      if (!topic) return;
      event.preventDefault();
      lastOpener = link;
      panels.append(...reader.children);
      reader.append(topic);
      reader.setAttribute('aria-labelledby', topic.id + '-question');
      reader.showModal();
      reader.scrollTop = 0;
    });
    reader.addEventListener('click', event => {
      if (event.target === reader) reader.close();
    });
    reader.addEventListener('close', () => {
      if (reader.open) return;
      panels.append(...reader.children);
      lastOpener?.focus({preventScroll:true});
    });
  }
}
