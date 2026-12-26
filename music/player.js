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
  const demo = {
    duration: 40,
    // Peak envelope of the shipped recording, normalized into 120 time bins.
    peaks: [681, 401, 359, 139, 123, 56, 106, 510, 422, 338, 415, 490, 306, 108, 222, 193, 253, 427, 337, 306, 477, 298, 288, 320, 220, 189, 256, 487, 500, 526, 407, 286, 159, 89, 187, 118, 78, 74, 78, 589, 388, 243, 210, 203, 117, 102, 454, 316, 413, 434, 563, 462, 191, 188, 129, 224, 500, 411, 426, 417, 364, 186, 203, 166, 109, 101, 431, 410, 492, 387, 372, 280, 257, 227, 177, 105, 90, 2, 685, 443, 348, 344, 432, 589, 232, 157, 314, 250, 499, 556, 426, 354, 336, 200, 279, 208, 93, 499, 354, 260, 160, 181, 502, 423, 250, 101, 291, 358, 242, 117, 81, 65, 68, 63, 45, 49, 44, 41, 0, 0],
  };
  const tracks = [demo];
  let current = demo;
  let selection = 0;
  const title = item => item === demo ? t('First Light', '山湖初晓') : item.title;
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
    $('notice').textContent = ({
      empty: t('Choose a supported audio file, such as MP3 or WAV.', '请选择浏览器支持的音频，例如 MP3 或 WAV。'),
      duplicate: t('These files are already in the queue.', '这些文件已在队列中。'),
      failed: t('Unable to play this track. Try another file or the desktop app.', '这首歌无法播放，请换个文件或使用桌面版。'),
      blocked: t('Press play to start listening.', '请点击播放。')
    })[key] || '';
  }
  function renderText() {
    root.lang = zh ? 'zh-CN' : 'en';
    for (const [el, en] of bilingual) el.textContent = t(en, el.dataset.zh);
    $('lang').textContent = t('中文', 'EN');
    $('lang').lang = t('zh-CN', 'en');
    $('home').href = 'https://fueryang0624.github.io/' + t('', 'zh.html');
    $('guide').href = 'https://github.com/FuerYang0624/Attune/blob/main/' + t('README_EN.md', 'README.md');
    label($('previous'), t('Previous track', '上一首'));
    label($('next'), t('Next track', '下一首'));
    label($('repeat'), t('Repeat track', '单曲循环'));
    label($('shuffle'), t('Shuffle', '随机播放'));
    label($('seek'), t('Seek', '播放进度'));
    label($('volume'), t('Volume', '音量'));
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
    $('title').textContent = $('title').title = title(current);
    $('artist').textContent = current === demo
      ? t('Piano & cello · AI-generated sample', '钢琴与大提琴 · AI 生成试听曲')
      : current.artist || t('Local audio', '本地音乐');
    document.title = title(current) + ' · Attune 知音';
    document.querySelector('.art').style.setProperty('--hue', (current.color || 0) + 'deg');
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
      if (item !== demo) {
        const remove = document.createElement('button');
        remove.className = 'remove round';
        remove.innerHTML = '<svg aria-hidden="true"><use href="#i-close"/></svg>';
        label(remove, t('Remove ', '移除 ') + title(item));
        remove.onclick = () => {
          const resume = !audio.paused;
          tracks.splice(index, 1);
          played = played.filter(entry => entry !== item);
          if (item === current) load(tracks[index] || tracks.at(-1), resume && tracks.length > 1, false);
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
    const bars = Math.min(peaks.length, Math.floor(width / 4));
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(2, width / bars * .57);
    for (let i = 0; i < bars; i++) {
      const x = width * (i + .5) / bars;
      const amplitude = peaks[Math.floor(i * peaks.length / bars)];
      const h = Math.max(1.5, Math.pow(amplitude / max, .68) * (height / 2 - 3));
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
    audio.src = trackURL || 'first-light.mp3';
    showNotice('');
    renderTrack();
    renderQueue();
    progress();
    const row = queue.querySelector('.current');
    queue.scrollTop += row.getBoundingClientRect().top - queue.getBoundingClientRect().top - queue.clientHeight / 2 + row.offsetHeight / 2;
    if (autoplay) play();
  }
  function move(step, automatic = false) {
    if (shuffle && tracks.length > 1) {
      if (step < 0 && played.length) return load(played.pop(), true, false);
      const others = tracks.filter(t => t !== current);
      return load(others[Math.floor(Math.random() * others.length)], true);
    }
    const index = tracks.indexOf(current) + step;
    if (automatic && index >= tracks.length) { syncPlay(); return; }
    load(tracks[(index + tracks.length) % tracks.length], true);
  }
  audio.onended = () => move(1, true);
  audio.onerror = () => { showNotice('failed'); syncPlay(); };
  audio.onpause = audio.onplay = syncPlay;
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
    if (event.altKey || event.ctrlKey || event.metaKey || event.target.closest('button,a,input')) return;
    if (event.code === 'Space') { event.preventDefault(); if (!event.repeat) toggle(); }
    if (['ArrowLeft', 'ArrowRight'].includes(event.code) && Number.isFinite(audio.duration)) {
      audio.currentTime = Math.max(0, Math.min(audio.duration, audio.currentTime + (event.code === 'ArrowLeft' ? -5 : 5)));
    }
  });

  function addFiles(files) {
    const seen = new Set(tracks.map(item => item.key));
    let first, duplicate = false;
    for (const file of files) {
      if (!file.size || !(file.type.startsWith('audio/') || /\.(mp3|m4a|flac|wav|ogg|aac|opus|oga|aiff?|webm)$/i.test(file.name))) continue;
      const key = JSON.stringify([file.name, file.size, file.lastModified]);
      if (seen.has(key)) { duplicate = true; continue; }
      const base = file.name.replace(/\.[^.]+$/, '') || file.name;
      const parts = base.split(' - ');
      const artist = parts.length > 1 ? parts.shift() : '';
      const item = {file, key, artist, title:parts.join(' - ') || base, color:(tracks.length * 57) % 360};
      tracks.push(item);
      seen.add(key);
      first ||= item;
    }
    if (first) load(first, true);
    else showNotice(duplicate ? 'duplicate' : 'empty');
  }
  $('add').onclick = () => $('files').click();
  $('files').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
  window.addEventListener('dragover', e => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault(); $('drop').hidden = false;
    }
  });
  window.addEventListener('dragleave', e => { if (!e.relatedTarget) $('drop').hidden = true; });
  window.addEventListener('drop', e => {
    e.preventDefault(); $('drop').hidden = true;
    if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  });

  readTheme();
  load(demo, false);
  renderText();
})();
