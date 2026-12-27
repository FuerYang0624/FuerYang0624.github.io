(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const root = document.documentElement;
  const audio = $('audio');
  const tracks = [...window.AttuneListening, ...window.AttuneSuite];
  const lang = new URLSearchParams(location.search).get('lang');
  let zh = lang ? lang === 'zh' : navigator.language.startsWith('zh');
  const t = (en, cn) => zh ? cn : en;
  const bilingual = [...document.querySelectorAll('[data-zh]')].map(el => [el, el.textContent]);
  const scheme = matchMedia('(prefers-color-scheme: dark)');
  const themeKey = 'fuer-yang-theme';
  const viz = window.createAttuneVisualizer(audio, $('wave'), $('staff'));
  const number = n => String(n).padStart(2, '0');
  const clock = n => Math.floor(n / 60) + ':' + number(Math.floor(n % 60));
  const name = song => t(song.en, song.zh);
  const artist = song => song.opus ? t('Frédéric Chopin', '肖邦') + ' · ' + song.opus : t('Attune', '知音');
  let index = 0, shuffle = false, history = [], remaining = [], generation = 0;
  let notice = '';
  const rows = tracks.map((song, i) => {
    const row = document.createElement('li');
    row.innerHTML = '<button type="button" class="select"><span class="index"></span><img alt="" width="43" height="43">' +
      '<span class="info"><span class="track"></span><span class="by"></span></span><span class="length"></span></button>';
    row.querySelector('img').src = song.cover + '.svg';
    row.querySelector('.length').textContent = clock(song.duration);
    row.querySelector('button').onclick = () => i === index ? toggle() : load(i);
    $('queue').append(row);
    return row;
  });

  function label(el, text) {
    el.title = text;
    el.setAttribute('aria-label', text);
  }
  function icon(el, key) {
    el.querySelector('use').setAttribute('href', '#i-' + key);
  }
  function setTheme(pref) {
    const dark = pref === 'dark' || (pref !== 'light' && scheme.matches);
    root.dataset.theme = dark ? 'dark' : 'light';
    document.querySelector('[name="theme-color"]').content = dark ? '#0d1824' : '#ffffff';
    icon($('theme'), dark ? 'sun' : 'moon');
    label($('theme'), dark ? t('Light mode', '切换浅色') : t('Dark mode', '切换深色'));
    viz.resize();
  }
  function readTheme() {
    let pref;
    try { pref = localStorage.getItem(themeKey); } catch { /* Optional preference. */ }
    setTheme(pref);
  }
  $('theme').onclick = () => {
    setTheme(root.dataset.theme === 'light' ? 'dark' : 'light');
    try { localStorage.setItem(themeKey, root.dataset.theme); } catch { /* Private tab. */ }
  };
  scheme.addEventListener('change', readTheme);
  window.addEventListener('storage', e => { if (e.key === themeKey) readTheme(); });

  function showNotice(key) {
    notice = key;
    $('start-listening').hidden = key !== 'blocked';
    $('notice').textContent = key === 'failed' ?
      t('Could not play this recording. Tap play to retry.', '暂时无法播放，点击播放键重试。') : '';
  }
  function renderTrack() {
    const song = tracks[index];
    root.dataset.scene = song.cover;
    $('title').textContent = name(song);
    $('position').textContent = number(index + 1) + ' / ' + number(tracks.length);
    $('artist').textContent = song.opus ? artist(song) : t(song.lineEn, song.lineZh);
    const cover = document.querySelector('.sleeve img');
    if (cover.getAttribute('src') !== song.cover + '.svg') cover.src = song.cover + '.svg';
    $('seal').textContent = song.opus ? '音' : '壹贰叁'[index - window.AttuneListening.length];
    document.title = name(song) + ' · Attune 知音';
    rows.forEach((row, i) => {
      const active = i === index, button = row.querySelector('button');
      row.classList.toggle('current', active);
      if (active) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
      const mark = row.querySelector('.index');
      if (active) mark.innerHTML = '<span class="pulse" aria-hidden="true"><i></i><i></i><i></i><i></i></span>';
      else mark.textContent = number(i + 1);
      row.querySelector('.track').textContent = name(tracks[i]);
      row.querySelector('.by').textContent = artist(tracks[i]);
      label(button, t('Play ', '播放 ') + name(tracks[i]) + ' · ' + artist(tracks[i]));
    });
    syncPlay();
  }

  function renderText() {
    root.lang = zh ? 'zh-CN' : 'en';
    for (const [el, en] of bilingual) el.textContent = t(en, el.dataset.zh);
    $('lang').textContent = t('中文', 'EN');
    $('lang').lang = t('zh-CN', 'en');
    $('home').href = 'https://fueryang0624.github.io/' + t('', 'zh.html');
    $('install').href = 'https://github.com/FuerYang0624/Attune/blob/main/' + t('README_EN.md', 'README.md');
    $('count').textContent = t(tracks.length + ' pieces', tracks.length + ' 首');
    label($('previous'), t('Previous track', '上一首'));
    label($('next'), t('Next track', '下一首'));
    label($('repeat'), t('Repeat track', '单曲循环'));
    label($('shuffle'), t('Shuffle', '随机播放'));
    label($('seek'), t('Seek', '播放进度'));
    label($('volume'), t('Volume', '音量'));
    for (const link of document.querySelectorAll('.platforms a')) {
      const platform = link.querySelector('span').firstChild.textContent;
      link.setAttribute('aria-label', t('Download Attune for ' + platform, '下载知音 ' + platform + ' 版'));
    }
    showNotice(notice);
    setTheme(root.dataset.theme);
    renderTrack();
    volumeUI();
    progress();
  }
  $('lang').onclick = () => {
    zh = !zh;
    const url = new URL(location.href);
    url.searchParams.set('lang', t('en', 'zh'));
    try { window.history.replaceState(null, '', url); } catch { /* file: preview */ }
    renderText();
  };

  function syncPlay() {
    const playing = !audio.paused && !audio.ended && !audio.error;
    const action = playing ? t('Pause', '暂停') : t('Play', '播放');
    document.body.classList.toggle('playing', playing);
    $('play').setAttribute('aria-busy', String(playing && audio.readyState < 3));
    label($('play'), action);
    icon($('play'), playing ? 'pause' : 'play');
    label($('deck-toggle'), action + ' · ' + name(tracks[index]));
    label(rows[index].querySelector('button'), action + ' ' + name(tracks[index]) + ' · ' + artist(tracks[index]));
  }
  function progress() {
    const duration = audio.duration || tracks[index].duration;
    $('elapsed').textContent = clock(audio.currentTime);
    $('duration').textContent = clock(duration);
    $('seek').value = audio.currentTime / duration * 1000;
    $('rail').style.setProperty('--played', $('seek').valueAsNumber / 10 + '%');
    $('seek').setAttribute('aria-valuetext', clock(audio.currentTime) + ' / ' + clock(duration));
  }
  $('seek').oninput = () => {
    if (Number.isFinite(audio.duration)) audio.currentTime = audio.duration * $('seek').valueAsNumber / 1000;
    progress();
  };
  audio.ontimeupdate = audio.onloadedmetadata = progress;
  function play() {
    const epoch = generation;
    showNotice('');
    if (audio.error) audio.load();
    audio.play().catch(error => {
      if (epoch !== generation || error.name === 'AbortError') return;
      showNotice(error.name === 'NotAllowedError' ? 'blocked' : 'failed');
      syncPlay();
    });
  }
  function toggle() {
    if (audio.paused || audio.ended || audio.error) play();
    else audio.pause();
  }
  function load(next, remember = true) {
    if (remember && shuffle && next !== index) {
      history.push(index);
      if (history.length > 80) history.shift();
    }
    generation++;
    audio.pause();
    index = next;
    remaining = remaining.filter(i => i !== index);
    const song = tracks[index];
    audio.src = song.key + '.mp3';
    renderTrack();
    viz.setTrack(song);
    progress();
    play();
  }
  function move(step, automatic = false) {
    if (shuffle) {
      if (step < 0 && history.length) {
        remaining.push(index);
        return load(history.pop(), false);
      }
      if (!remaining.length) remaining = tracks.map((_,i) => i).filter(i => i !== index);
      return load(remaining[Math.floor(Math.random() * remaining.length)]);
    }
    if (automatic && index === tracks.length - 1) return syncPlay();
    load((index + step + tracks.length) % tracks.length);
  }
  audio.onended = () => move(1, true);
  audio.onerror = () => {
    if (audio.error) { showNotice('failed'); syncPlay(); }
  };
  audio.onpause = audio.onplay = audio.onwaiting = audio.onplaying = syncPlay;
  $('start-listening').onclick = play;
  $('play').onclick = toggle;
  $('next').onclick = () => move(1);
  $('previous').onclick = () => move(-1);
  $('repeat').onclick = () => {
    audio.loop = !audio.loop;
    $('repeat').setAttribute('aria-pressed', String(audio.loop));
    $('repeat').classList.toggle('one', audio.loop);
  };
  $('shuffle').onclick = () => {
    shuffle = !shuffle;
    history = [];
    remaining = [];
    $('shuffle').setAttribute('aria-pressed', String(shuffle));
  };
  function volumeUI() {
    const silent = audio.muted || audio.volume === 0;
    label($('mute'), silent ? t('Unmute', '取消静音') : t('Mute', '静音'));
    icon($('mute'), silent ? 'muted' : 'volume');
    $('volume').value = silent ? 0 : Math.round(audio.volume * 100);
    $('volume').style.setProperty('--level', $('volume').value + '%');
  }
  $('mute').onclick = () => {
    if (!audio.volume) { audio.volume = .8; audio.muted = false; }
    else audio.muted = !audio.muted;
  };
  $('volume').oninput = () => {
    audio.volume = $('volume').valueAsNumber / 100;
    audio.muted = false;
  };
  audio.onvolumechange = volumeUI;
  audio.volume = .8;
  if (audio.volume === 1) $('volume').hidden = true;
  document.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.target.closest('button,a,input')) return;
    if (event.code === 'Space') { event.preventDefault(); if (!event.repeat) toggle(); }
    if (['ArrowLeft', 'ArrowRight'].includes(event.code) && Number.isFinite(audio.duration)) {
      audio.currentTime = Math.max(0, Math.min(audio.duration, audio.currentTime + (event.code === 'ArrowLeft' ? -5 : 5)));
    }
  });
  readTheme();
  renderText();
  load(0, false);
})();
