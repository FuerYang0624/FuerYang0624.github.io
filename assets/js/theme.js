// Set the palette before the stylesheet paints, including on a language change.
(() => {
  'use strict';
  const key = 'fuer-yang-theme';
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  const chromeColor = document.querySelector('meta[name="theme-color"]');
  let button;
  let preference;

  function apply() {
    const dark = preference === 'dark' || (preference !== 'light' && system.matches);
    root.dataset.theme = dark ? 'dark' : 'light';
    chromeColor.content = dark ? '#0d1824' : '#ffffff';
    if (button) {
      const label = dark ? button.dataset.light : button.dataset.dark;
      button.setAttribute('aria-label', label);
      button.title = label;
    }
  }

  function restore() {
    try { preference = localStorage.getItem(key); } catch { /* Storage is optional. */ }
    apply();
  }

  restore();
  system.addEventListener('change', apply);
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) restore();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) restore();
  });
  document.addEventListener('DOMContentLoaded', () => {
    button = document.querySelector('.theme-toggle');
    if (!button) return;
    apply();
    button.hidden = false;
    button.addEventListener('click', () => {
      preference = root.dataset.theme === 'dark' ? 'light' : 'dark';
      apply();
      try { localStorage.setItem(key, preference); } catch { /* Use it on this page only. */ }
    });
  });
})();
