(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const audio = $('audio');
  const queue = $('queue');
  const root = document.documentElement;
  const requested = new URLSearchParams(location.search).get('lang');
  let zh = requested ? requested === 'zh' : navigator.language.startsWith('zh');
  const t = (en, cn) => zh ? cn : en;
  const bilingual = [...document.querySelectorAll('[data-zh]')].map(el => [el, el.textContent]);
  const scheme = matchMedia('(prefers-color-scheme: dark)');
  const themeKey = 'fuer-yang-theme';
  let shuffle = false;
  let played = [];
  let trackURL = '';
  let notice = '';
  const suite = window.AttuneSuite.map((s, i) => ({
    ...s, src:s.key + '.mp3?v=river3', cover:s.key, seal:'壹贰叁'[i],
    downloads:[{url:s.key + '.mp3', format:'MP3', quality:'original'}],
  }));
  // Resolve the selected recordings by stable catalog ID, sharing one entry across
  // playlists, search and the queue. No third-party request is needed to start.
  const catalog = new Map(window.AttuneClassics.map(item => [item.key, item]));
  const featured = window.AttuneListening.map((mix, i) => {
    const recording = catalog.get(mix.key);
    const otherFormats = recording.downloads.filter(option => option.format === 'OGG');
    return Object.assign(recording, mix, {
      src:mix.downloads.find(option => option.quality === 'high').url,
      downloads:[...mix.downloads, ...otherFormats], originalURL:null,
      tags:recording.tags + ' 地球的慢板 轻音乐 纯音乐 学习 阅读 Earth in Adagio easy listening focus',
      seal:'壹贰叁肆伍'[i],
    });
  });
  const tracks = featured.slice();
  let current = tracks[0];
  let selection = 0;
  const title = item => item.zh ? t(item.en, item.zh) : item.title;
  const playable = item => Boolean(item.file || item.src);
  const clock = n => Number.isFinite(n) ? Math.floor(n / 60) + ':' +
    String(Math.floor(n % 60)).padStart(2, '0') : '–:––';
  const label = (el, text) => {
    el.title = text;
    el.setAttribute('aria-label', text);
  };
  const icon = (el, name) => el.querySelector('use').setAttribute('href', '#i-' + name);

  function setTheme(pref) {
    const dark = pref === 'dark' || (pref !== 'light' && scheme.matches);
    root.dataset.theme = dark ? 'dark' : 'light';
    document.querySelector('[name="theme-color"]').content = dark ? '#101e22' : '#faf9f5';
    icon($('theme'), dark ? 'sun' : 'moon');
    label($('theme'), dark ? t('Light mode', '切换浅色') : t('Dark mode', '切换深色'));
  }
  function readTheme() {
    let pref;
    try { pref = localStorage.getItem(themeKey); } catch { /* Optional preference. */ }
    setTheme(pref);
    drawWave();
  }
  $('theme').onclick = () => {
    setTheme(root.dataset.theme === 'light' ? 'dark' : 'light');
    try { localStorage.setItem(themeKey, root.dataset.theme); } catch { /* Private tab. */ }
    drawWave();
  };
  scheme.addEventListener('change', readTheme);
  window.addEventListener('storage', e => { if (e.key === themeKey) readTheme(); });

  function showNotice(key) {
    notice = key;
    $('start-listening').hidden = key !== 'blocked';
    $('notice').textContent = ({
      empty: t('Choose a supported audio file, such as MP3 or WAV.', '请选择浏览器支持的音频，例如 MP3 或 WAV。'),
      duplicate: t('These files are already in the queue.', '这些文件已在队列中。'),
      failed: t('Unable to play this track. Try another file or the desktop app.', '这首歌无法播放，请换个文件或使用桌面版。'),
      missing: t('Select the audio files along with the playlist.', '请同时选入歌单和对应的音频文件。')
    })[key] || '';
  }
  function renderText() {
    root.lang = zh ? 'zh-CN' : 'en';
    for (const [el, en] of bilingual) el.textContent = t(en, el.dataset.zh);
    $('lang').textContent = t('中文', 'EN');
    $('lang').lang = t('zh-CN', 'en');
    $('home').href = 'https://fueryang0624.github.io/' + t('', 'zh.html');
    $('traces').href = $('home').href + '#record-0';
    $('research').href = $('home').href + '#research';
    $('install').href = 'https://github.com/FuerYang0624/Attune/blob/main/' + t('README_EN.md', 'README.md');
    label($('previous'), t('Previous track', '上一首'));
    label($('next'), t('Next track', '下一首'));
    label($('repeat'), t('Repeat track', '单曲循环'));
    label($('shuffle'), t('Shuffle', '随机播放'));
    label($('seek'), t('Seek', '播放进度'));
    label($('volume'), t('Volume', '音量'));
    library.translate();
    showNotice(notice);
    setTheme(root.dataset.theme);
    renderTrack();
    renderQueue();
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

  function renderTrack() {
    const name = title(current);
    const heading = $('title');
    heading.textContent = heading.title = name;
    const opus = current.key?.startsWith('musopen:') && name.match(/,? Op\. .+$/);
    heading.parentElement.classList.toggle('classical', Boolean(opus));
    if (opus) {
      const work = document.createElement('span');
      work.textContent = name.slice(0, opus.index);
      const number = document.createElement('small');
      number.textContent = opus[0].replace(/^,/, '');
      if (opus[0].startsWith(',')) {
        const punctuation = document.createElement('span');
        punctuation.hidden = true;
        punctuation.textContent = ',';
        number.prepend(punctuation);
      }
      heading.replaceChildren(work, number);
    }
    $('artist').textContent = current.lineZh ? t(current.lineEn, current.lineZh)
      : opus ? t(current.artist, '肖邦') : current.artist || t('Local audio', '本地音乐');
    $('now-download').hidden = !downloads.available(current);
    document.title = title(current) + ' · Attune 知音';
    root.dataset.scene = current.cover || 'guest';
    const image = (current.cover || 'moon') + '.svg';
    const cover = document.querySelector('.sleeve img');
    if (cover.getAttribute('src') !== image) cover.src = image;
    $('seal').textContent = current.seal || '音';
  }
  function syncPlay() {
    const playing = !audio.paused && !audio.ended;
    const action = playing ? t('Pause', '暂停') : t('Play', '播放');
    document.body.classList.toggle('playing', playing);
    label($('play'), action);
    icon($('play'), playing ? 'pause' : 'play');
    const active = queue.querySelector('.current .select');
    if (active) {
      label(active, action + ' ' + title(current));
      icon(active, playing ? 'pause' : 'play');
    }
  }
  function renderQueue() {
    const fragment = document.createDocumentFragment();
    for (const [index, item] of tracks.entries()) {
      const li = document.createElement('li');
      const choose = document.createElement('button');
      choose.className = 'select';
      choose.innerHTML = '<span class="index"></span><span class="track"></span><span class="length"></span>';
      if (item.cover) {
        const art = document.createElement('img');
        art.alt = '';
        art.src = item.cover + '.svg';
        choose.querySelector('.index').after(art);
      }
      choose.querySelector('.track').textContent = title(item);
      choose.querySelector('.length').textContent = clock(item.duration);
      label(choose, t('Play ', '播放 ') + title(item));
      if (item === current) {
        li.className = 'current';
        choose.setAttribute('aria-current', 'true');
        choose.querySelector('.index').innerHTML = '<svg aria-hidden="true"><use href="#i-play"/></svg>';
      } else {
        choose.querySelector('.index').textContent = String(index + 1).padStart(2, '0');
      }
      if (!playable(item)) {
        choose.classList.add('pending');
        choose.querySelector('.length').textContent = t('Link audio', '关联音频');
        label(choose, t('Link local audio to ', '关联本地音频 ') + title(item));
      }
      choose.onclick = () => {
        if (!playable(item)) return library.attach(item);
        if (current === item) toggle();
        else {
          load(item, true);
          queue.querySelector('.current .select').focus({preventScroll:true});
        }
      };
      li.append(choose);
      const save = downloads.button(item);
      if (save) li.append(save);
      else if (item.source) li.append(library.link(item));
      // Keep a playable item selected even when only unmatched listings remain.
      if (item !== current || tracks.some(entry => entry !== item && playable(entry))) {
        const remove = document.createElement('button');
        remove.className = 'remove round';
        remove.innerHTML = '<svg aria-hidden="true"><use href="#i-close"/></svg>';
        label(remove, t('Remove ', '移除 ') + title(item));
        remove.onclick = () => {
          const resume = !audio.paused;
          tracks.splice(index, 1);
          played = played.filter(entry => entry !== item);
          if (item === current) {
            const next = tracks.slice(index).find(playable) || tracks.filter(playable).at(-1);
            load(next, resume, false);
          }
          else renderQueue();
          (queue.children[index] || queue.lastElementChild).querySelector('.select').focus({preventScroll:true});
        };
        li.append(remove);
      }
      fragment.append(li);
    }
    queue.replaceChildren(fragment);
    $('count').textContent = String(tracks.length).padStart(2, '0');
    syncPlay();
  }

  // Playback works without waveform decoding. Limit extra memory on mobile.
  async function localPeaks(track, epoch) {
    if (!track.file || track.peaks || track.file.size > 16 * 1024 ** 2 ||
        !(track.duration <= 480) || !window.OfflineAudioContext) return;
    try {
      const bytes = await track.file.arrayBuffer();
      if (epoch !== selection) return;
      const decoded = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(bytes);
      if (epoch !== selection) return;
      const data = decoded.getChannelData(0);
      track.peaks = Array.from({length:120}, (_, i) => {
        let peak = 0;
        const end = (i + 1) * data.length / 120;
        for (let n = Math.floor(i * data.length / 120); n < end; n++) peak = Math.max(peak, Math.abs(data[n]));
        return peak;
      });
      drawWave();
    } catch { /* Use the ordinary seek bar for unsupported codecs. */ }
  }
  function drawWave() {
    const canvas = $('wave');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    const scale = Math.min(3, window.devicePixelRatio || 1);
    if (!width || !height) return;
    if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
    }
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const style = getComputedStyle(root);
    const accent = style.getPropertyValue('--accent'), rest = style.getPropertyValue('--subtle');
    const now = width * $('seek').valueAsNumber / 1000;
    const peaks = current.peaks;
    if (!peaks) {
      ctx.fillStyle = rest;
      ctx.fillRect(0, height / 2 - 2, width, 4);
      ctx.fillStyle = accent;
      ctx.fillRect(0, height / 2 - 2, now, 4);
      ctx.beginPath(); ctx.arc(Math.max(6, Math.min(now, width - 6)), height / 2, 6, 0, 2 * Math.PI); ctx.fill();
      return;
    }
    const max = Math.max(...peaks, .0001);
    // The three orchestral tracks sustain high peaks. Expand their visual contrast.
    const exponent = suite.includes(current) ? 3.9 : .76;
    const bars = Math.min(peaks.length, Math.floor(width / 4));
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(2, width / bars * .57);
    for (let i = 0; i < bars; i++) {
      const x = width * (i + .5) / bars;
      const amplitude = peaks[Math.floor(i * peaks.length / bars)];
      const h = Math.max(1.5, Math.pow(amplitude / max, exponent) * (height / 2 - 3));
      ctx.strokeStyle = x <= now ? accent : rest;
      ctx.beginPath(); ctx.moveTo(x, height / 2 - h); ctx.lineTo(x, height / 2 + h); ctx.stroke();
    }
  }
  function progress() {
    const d = audio.duration || current.duration;
    $('elapsed').textContent = clock(audio.currentTime);
    $('duration').textContent = clock(d);
    $('seek').value = d ? audio.currentTime / d * 1000 : 0;
    $('seek').setAttribute('aria-valuetext', clock(audio.currentTime) + ' / ' + clock(d));
    drawWave();
  }
  $('seek').oninput = () => {
    if (Number.isFinite(audio.duration)) audio.currentTime = audio.duration * $('seek').valueAsNumber / 1000;
    progress();
  };
  new ResizeObserver(drawWave).observe($('wave'));
  audio.ontimeupdate = progress;
  audio.onloadedmetadata = () => {
    current.duration = audio.duration;
    queue.querySelector('.current .length').textContent = clock(current.duration);
    progress();
    localPeaks(current, selection);
  };

  function play() {
    const epoch = selection;
    showNotice('');
    if (audio.error) audio.load();
    audio.play().catch(err => {
      if (epoch !== selection || err.name === 'AbortError') return;
      showNotice(err.name === 'NotAllowedError' ? 'blocked' : 'failed');
      syncPlay();
    });
  }
  function toggle() { if (audio.paused) play(); else audio.pause(); }
  function load(item, autoplay, remember = true) {
    if (remember && item !== current) {
      played.push(current);
      if (played.length > 100) played.shift();
    }
    selection++;
    audio.pause();
    if (trackURL) URL.revokeObjectURL(trackURL);
    current = item;
    trackURL = item.file ? URL.createObjectURL(item.file) : '';
    audio.src = trackURL || item.src;
    showNotice('');
    renderTrack();
    renderQueue();
    progress();
    const row = queue.querySelector('.current');
    queue.scrollTop += row.getBoundingClientRect().top - queue.getBoundingClientRect().top - queue.clientHeight / 2 + row.offsetHeight / 2;
    if (autoplay) play();
  }
  function move(step, automatic = false) {
    const ready = tracks.filter(playable);
    if (shuffle && ready.length > 1) {
      if (step < 0 && played.length) return load(played.pop(), true, false);
      const others = ready.filter(item => item !== current);
      return load(others[Math.floor(Math.random() * others.length)], true);
    }
    const index = ready.indexOf(current) + step;
    if (automatic && index >= ready.length) { syncPlay(); return; }
    load(ready[(index + ready.length) % ready.length], true);
  }
  audio.onended = () => move(1, true);
  audio.onerror = () => { showNotice('failed'); syncPlay(); };
  audio.onpause = audio.onplay = syncPlay;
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
    played = [];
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
  if (audio.volume === 1) $('volume').hidden = true; // System volume only, e.g. iOS.
  document.addEventListener('keydown', event => {
    if (document.querySelector('dialog[open]')) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.target.closest('button,a,input')) return;
    if (event.code === 'Space') { event.preventDefault(); if (!event.repeat) toggle(); }
    if (['ArrowLeft', 'ArrowRight'].includes(event.code) && Number.isFinite(audio.duration)) {
      audio.currentTime = Math.max(0, Math.min(audio.duration, audio.currentTime + (event.code === 'ArrowLeft' ? -5 : 5)));
    }
  });

  function enqueue(items, immediate = false) {
    const byKey = new Map(tracks.map(item => [item.key, item]));
    const byFile = new Map(tracks.filter(item => item.file).map(item => [item.file, item]));
    const added = [];
    let first;
    for (const item of items) {
      const existing = byKey.get(item.key) || byFile.get(item.file);
      if (!existing) {
        tracks.push(item);
        added.push(item);
        byKey.set(item.key, item);
        if (item.file) byFile.set(item.file, item);
      }
      if (playable(existing || item)) first ||= existing || item;
    }
    if (immediate && first) load(first, true);
    else {
      renderQueue();
      if (added.length) queue.scrollTop = queue.scrollHeight;
    }
    return added;
  }

  const downloads = window.createAttuneDownloads({t, title});
  $('now-download').onclick = () => downloads.open(current);
  function playList(items) {
    // Keep the rest of the visitor's queue behind the requested playlist.
    const keys = new Set(items.map(item => item.key));
    const rest = tracks.filter(item => !keys.has(item.key));
    tracks.length = 0;
    played = [];
    enqueue([...items, ...rest], true);
  }
  const library = window.createAttuneLibrary({
    $, t, title, clock, label, featured, suite, tracks, playable, enqueue, showNotice, downloads, playList,
  });
  window.addEventListener('dragover', e => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault(); $('drop').hidden = false;
    }
  });
  window.addEventListener('dragleave', e => { if (!e.relatedTarget) $('drop').hidden = true; });
  window.addEventListener('drop', e => {
    e.preventDefault(); $('drop').hidden = true;
    if (e.dataTransfer.files.length) library.importFiles([...e.dataTransfer.files]);
  });

  readTheme();
  load(featured[0], true);
  renderText();
})();
