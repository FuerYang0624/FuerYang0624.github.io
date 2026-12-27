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
  // the optional Chopin collection, search and the queue.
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
  const tracks = [];
  let current = null, selectedList = null, radio = null;
  const lastMixKey = 'attune-last-online-playlist';
  const failed = new Set();
  let alternate = false, pendingPlay = false, retryTimer;
  const nameOf = list => list?.name || (list && t(list.en, list.zh));
  function syncList() {
    const loading = Boolean(radio);
    const text = loading ? t('Finding a playlist…', '正在搜索轻音乐…') :
      nameOf(selectedList) || t('Current queue', '当前队列');
    $('list-name').textContent = text;
    $('browse-list').title = text;
    $('browse-list').disabled = !selectedList && !tracks.length;
    $('refresh-list').disabled = loading;
    $('refresh-list').setAttribute('aria-busy', String(loading));
    $('save-list').disabled = !tracks.length;
    for (const id of ['play','deck-toggle','previous','next','seek']) $(id).disabled = !current && loading;
    $('queue').setAttribute('aria-busy', String(loading));
  }
  function cancelRadio() {
    if (radio) {
      radio.abort();
      radio = null;
      syncList();
    }
  }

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
      unavailable:t('Could not load an online playlist. Try New mix or search for music.', '暂时无法获取在线歌单，请点「换一张」重试，或打开搜索。'),
      empty: t('Choose a supported audio file, such as MP3 or WAV.', '请选择浏览器支持的音频，例如 MP3 或 WAV。'),
      duplicate: t('These files are already in the queue.', '这些文件已在队列中。'),
      failed: t('Recording unavailable. Retry or choose another track.', '音源暂时无法播放，请重试或切换曲目。'),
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
    syncList();
    if (!current) {
      $('title').textContent = radio ? t('Easy listening', '在线轻音乐') : t('Choose a playlist', '选择歌单');
      $('artist').textContent = radio ? t('Searching online…', '正在搜索适合此刻的歌单…') : t('Try New mix or Search', '点击换一张或搜索与下载');
      $('now-download').hidden = true;
      return;
    }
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
    if (current.provider) {
      $('artist').textContent = [current.artist, current.album, current.kbps && current.kbps + ' kbps'].filter(Boolean).join(' · ');
    }
    $('now-download').hidden = !downloads.available(current);
    document.title = title(current) + ' · Attune 知音';
    root.dataset.scene = current.cover || 'guest';
    root.classList.toggle('online-track', Boolean(current.provider));
    const image = (current.cover || 'moon') + '.svg';
    const cover = document.querySelector('.sleeve img');
    if (cover.getAttribute('src') !== image) cover.src = image;
    $('seal').textContent = current.seal || '音';
  }
  function syncPlay() {
    const playing = !audio.paused && !audio.ended;
    const action = playing ? t('Pause', '暂停') : t('Play', '播放');
    document.body.classList.toggle('playing', playing);
    $('play').setAttribute('aria-busy', String(playing && audio.readyState < 3));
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
      choose.onclick = () => {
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
      // Keep the active track when it is the last one in the queue.
      if (item !== current || tracks.some(entry => entry !== item && playable(entry))) {
        const remove = document.createElement('button');
        remove.className = 'remove round';
        remove.innerHTML = '<svg aria-hidden="true"><use href="#i-close"/></svg>';
        label(remove, t('Remove ', '移除 ') + title(item));
        remove.onclick = () => {
          const resume = !audio.paused;
          cancelRadio();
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
    syncList();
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
  // Archive waveform previews are transparent through the waveform and
  // opaque outside it. Sample the mask without downloading another audio file.
  async function archivePeaks(track, epoch) {
    if (!track.waveform || track.peaks || !window.createImageBitmap) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    try {
      const response = await fetch(track.waveform, {credentials:'omit', referrerPolicy:'no-referrer',
        signal:controller.signal});
      if (!response.ok || epoch !== selection || !response.headers.get('Content-Type')?.startsWith('image/png')) return;
      const data = await response.blob();
      if (data.size > 256000 || epoch !== selection) return;
      const bitmap = await createImageBitmap(data);
      const preview = document.createElement('canvas');
      preview.width = 120;
      preview.height = 60;
      const ctx = preview.getContext('2d');
      ctx.drawImage(bitmap, 0, 0, 120, 60);
      bitmap.close();
      const pixels = ctx.getImageData(0, 0, 120, 60).data;
      const peaks = Array.from({length:120}, (_, x) => {
        let total = 0;
        for (let y = 0; y < 60; y++) total += 255 - pixels[4 * (y * 120 + x) + 3];
        return total;
      });
      if (epoch !== selection || Math.max(...peaks) === Math.min(...peaks)) return;
      track.peaks = peaks;
      drawWave();
    } catch { /* The ordinary seek bar remains available. */ }
    finally { clearTimeout(timeout); }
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
    const peaks = current?.peaks;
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
    const d = audio.duration || current?.duration;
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
    if (!current) return;
    current.duration = audio.duration;
    queue.querySelector('.current .length').textContent = clock(current.duration);
    progress();
    localPeaks(current, selection);
  };

  function play() {
    if (!current) { if (!radio) findPlaylist(); return; }
    const epoch = selection;
    showNotice('');
    pendingPlay = true;
    if (audio.error) audio.load();
    if (current.provider && audio.readyState === 0) {
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => {
        if (selection === epoch && pendingPlay && !audio.paused && audio.readyState === 0) recover();
      }, 11000);
    }
    audio.play().catch(err => {
      if (epoch !== selection || err.name === 'AbortError') return;
      if (err.name === 'NotAllowedError') { pendingPlay = false; showNotice('blocked'); }
      else if (!audio.error) showNotice('failed');
      syncPlay();
    });
  }
  function toggle() {
    if (current) cancelRadio();
    if (audio.paused) { failed.clear(); play(); }
    else { pendingPlay = false; audio.pause(); }
  }
  function load(item, autoplay, remember = true, recovering = false) {
    cancelRadio();
    if (!recovering) failed.clear();
    clearTimeout(retryTimer);
    pendingPlay = false;
    alternate = false;
    if (remember && current && tracks.includes(current) && item !== current) {
      played.push(current);
      if (played.length > 100) played.shift();
    }
    selection++;
    audio.pause();
    if (trackURL) URL.revokeObjectURL(trackURL);
    current = item;
    trackURL = item.file ? URL.createObjectURL(item.file) : '';
    audio.src = trackURL || item.downloads?.find(d => d.url === item.src)?.mirror || item.src;
    showNotice('');
    renderTrack();
    renderQueue();
    progress();
    const row = queue.querySelector('.current');
    queue.scrollTop += row.getBoundingClientRect().top - queue.getBoundingClientRect().top - queue.clientHeight / 2 + row.offsetHeight / 2;
    if (autoplay) play();
    archivePeaks(item, selection);
  }
  function move(step, automatic = false) {
    const ready = tracks.filter(playable);
    if (!ready.length) return play();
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
  audio.onerror = () => { if (audio.error && current) recover(); };
  function recover() {
    if (!pendingPlay) return;
    const fallback = current.provider && (audio.src !== current.src ? current.src :
      current.downloads.find(d => d.format === 'OGG' && audio.canPlayType('audio/ogg'))?.url);
    if (!alternate && fallback) {
      alternate = true;
      selection++;
      audio.src = fallback;
      play();
      return;
    }
    if (current.provider && !audio.loop) {
      failed.add(current.key);
      const next = tracks.slice(tracks.indexOf(current) + 1).find(song => !failed.has(song.key));
      if (next && failed.size < 3) return load(next, true, false, true);
    }
    pendingPlay = false;
    audio.pause();
    showNotice('failed');
    syncPlay();
  }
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
    if (items.length) cancelRadio();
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
    if (first && (immediate || !current)) load(first, immediate);
    else {
      renderQueue();
      if (added.length) queue.scrollTop = queue.scrollHeight;
    }
    return added;
  }

  const downloads = window.createAttuneDownloads({t, title});
  $('now-download').onclick = () => downloads.open(current);
  function playlist() {
    return selectedList || {zh:'播放队列', en:'Queue', tracks:tracks.slice()};
  }
  $('save-list').onclick = () => downloads.openList(playlist());
  $('refresh-list').onclick = () => findPlaylist();
  async function findPlaylist() {
    cancelRadio();
    const task = radio = new AbortController();
    const timer = setTimeout(() => task.abort(), 17500);
    if (!current) showNotice('');
    renderTrack();
    let previous = selectedList?.key;
    try { previous ||= localStorage.getItem(lastMixKey); } catch { /* optional */ }
    try {
      const candidates = await window.AttuneOnline.search('轻音乐', 'lists', task.signal, {previous});
      if (task !== radio) return;
      const mix = candidates.find(list => list.tracks?.length && list.tracks.every(downloads.available));
      if (!mix) throw new Error('No playable album');
      try { localStorage.setItem(lastMixKey, mix.key); } catch { /* optional */ }
      // Swapping a recommendation should not discard manually added tracks.
      const old = new Set(selectedList?.recommended ? selectedList.tracks.map(song => song.key) : []);
      const kept = tracks.filter(song => !old.has(song.key));
      tracks.splice(0, tracks.length, ...kept);
      playList({...mix, recommended:true});
    } catch {
      if (task !== radio) return;
      radio = null;
      renderTrack();
      showNotice('unavailable');
    } finally {
      clearTimeout(timer);
    }
  }
  function playList(list) {
    cancelRadio();
    selectedList = list;
    const items = list.tracks;
    // Keep the rest of the visitor's queue behind the requested playlist.
    const keys = new Set(items.map(item => item.key));
    const rest = tracks.filter(item => !keys.has(item.key));
    tracks.length = 0;
    played = [];
    enqueue([...items, ...rest], true);
  }
  const library = window.createAttuneLibrary({
    $, t, title, clock, label, featured, suite, tracks, enqueue, showNotice, downloads, playList, playlist,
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
  renderText();
  findPlaylist();
})();
