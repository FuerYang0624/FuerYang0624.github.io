'use strict';
// Only catalog entries with explicit download variants and files chosen by the
// visitor are eligible. Never treat a search result, preview or stream as a file.
window.createAttuneDownloads = function ({t, title}) {
  const base = new URL('.', location.href);
  const preference = 'attune-download-quality';
  const maxBytes = 224 * 1024 ** 2;
  const zipLimit = 192 * 1024 ** 2, maxTracks = 30;
  const dialog = document.createElement('dialog');
  dialog.id = 'download-dialog';
  dialog.setAttribute('aria-labelledby', 'download-heading');
  dialog.setAttribute('aria-describedby', 'download-track');
  dialog.innerHTML = `
    <div class="download-pane">
      <div class="heading">
        <h2 id="download-heading"></h2>
        <button type="button" class="round" id="download-close"><svg aria-hidden="true"><use href="#i-close"/></svg></button>
      </div>
      <p id="download-track"></p>
      <fieldset id="download-choices"></fieldset>
      <label id="download-parts" hidden><span></span><select id="download-part"></select></label>
      <div class="download-options">
        <label><input type="checkbox" id="download-remember"><span></span></label>
        <a id="download-source" target="_blank" rel="noopener noreferrer" hidden>
          <span></span><svg aria-hidden="true"><use href="#i-out"/></svg>
        </a>
      </div>
      <progress id="download-progress" hidden></progress>
      <p id="download-status" role="status"></p>
      <button type="button" id="download-cancel" hidden></button>
      <button type="button" id="download-save"><svg aria-hidden="true"><use href="#i-download"/></svg><span></span></button>
    </div>`;
  document.body.append(dialog);
  const get = key => dialog.querySelector('#download-' + key);
  const choices = get('choices'), remember = get('remember'), source = get('source');
  const parts = get('parts'), part = get('part');
  const save = get('save'), cancel = get('cancel'), progress = get('progress'), status = get('status');
  const size = bytes => bytes < 1e5 ? Math.ceil(bytes / 1000) + ' KB' : (bytes / 1e6).toFixed(1) + ' MB';
  let transfer;

  function archive(url) {
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      (url.hostname === 'archive.org' || url.hostname.endsWith('.archive.org'));
  }

  function commons(url) {
    return url.origin === 'https://commons.wikimedia.org' && !url.username && !url.password &&
      url.pathname.startsWith('/wiki/File:');
  }

  function commonsRecording(url, source) {
    try {
      const page = new URL(source);
      const file = /^\/wikipedia\/commons\/([a-f0-9])\/\1[a-f0-9]\/([^/]+)$/.exec(url.pathname);
      if (!commons(page) || url.origin !== 'https://upload.wikimedia.org' || !file) return false;
      const normalize = s => decodeURIComponent(s).replace(/ /g, '_').normalize('NFC');
      const name = normalize(file[2]);
      return !/[/\\\x00-\x1f\x7f]/.test(name) && name === normalize(page.pathname.slice('/wiki/File:'.length));
    } catch { return false; }
  }

  function sameRecordingSet(url, source) {
    try {
      const page = new URL(source);
      const id = /^\/details\/([\w.-]+)\/?$/.exec(page.pathname)?.[1];
      if (!id || page.origin !== 'https://archive.org' || !archive(page) ||
          url.origin !== page.origin || !url.pathname.startsWith('/download/' + id + '/')) return false;
      return url.pathname.split('/').slice(3).every(path => {
        const name = decodeURIComponent(path);
        return name && name !== '.' && name !== '..' && !/[/\\\x00-\x1f\x7f]/.test(name);
      });
    } catch { return false; }
  }

  function variants(item) {
    if (item.provider === 'desktop') {
      const variant = window.AttuneClient?.variant(item);
      return variant ? [variant] : [];
    }
    if (item.file instanceof File && item.file.size) {
      const ext = item.file.name.match(/\.(mp3|m4a|m4b|flac|wav|ogg|aac|opus|oga|aiff?|webm|caf|alac)$/i);
      return ext ? [{file:item.file, quality:'original', format:ext[1].toUpperCase(), bytes:item.file.size}] : [];
    }
    if ((item.provider && !['archive','commons'].includes(item.provider)) || !Array.isArray(item.downloads)) return [];
    return item.downloads.flatMap(option => {
      if (!['MP3', 'M4A', 'OGG', 'FLAC', 'WAV'].includes(option?.format) ||
          !['standard', 'high', 'lossless', 'compact', 'original'].includes(option.quality)) return [];
      if (option.quality === 'lossless' && !['M4A', 'FLAC', 'WAV'].includes(option.format)) return [];
      let url;
      try { url = new URL(option.url, base); } catch { return []; }
      const local = url.protocol === base.protocol && url.host === base.host &&
        url.pathname.startsWith(base.pathname);
      const wiki = item.provider === 'commons';
      const approved = wiki ? ['MP3','OGG','FLAC'].includes(option.format) && commonsRecording(url, item.source)
        : local ? !item.provider : sameRecordingSet(url, item.source);
      if (!approved || url.username || url.password ||
          !url.pathname.toUpperCase().endsWith('.' + option.format)) return [];
      const {format, quality, kbps, bytes} = option;
      let mirror = '';
      if (!local && !wiki && option.mirror) {
        const route = new URL(option.mirror);
        if (archive(route) && /^(dn|ia)\d+\.[a-z]{2}\.archive\.org$/.test(route.hostname)
            && route.pathname.replace(/^\/\d+\/items\//, '/download/') === url.pathname &&
            !route.search && !route.hash) mirror = route.href;
      }
      return [{format, quality, kbps, bytes:Number.isSafeInteger(bytes) && bytes > 0 ? bytes : 0,
        url:url.href, mirror, local, wiki}];
    });
  }

  function setBusy(active) {
    choices.disabled = remember.disabled = part.disabled = active;
    save.hidden = active;
    cancel.hidden = progress.hidden = !active;
    progress.removeAttribute('value');
  }

  function stop() {
    transfer?.abort();
    transfer = null;
    setBusy(false);
  }

  function download(href, name) {
    const a = document.createElement('a');
    a.href = href;
    a.download = name;
    a.rel = 'noreferrer';
    dialog.append(a);
    a.click();
    a.remove();
    if (href.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(href), 60000);
  }

  // Validate the first bytes even when a mirror answers with HTTP 200 and
  // incorrect content type. A failed web page must never be saved as audio.
  async function validAudio(blob, format) {
    const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    const text = String.fromCharCode(...header);
    switch (format) {
      case 'MP3': return text.startsWith('ID3') || (header[0] === 255 && (header[1] & 224) === 224);
      case 'M4A': return text.startsWith('ftyp', 4);
      case 'OGG': return text.startsWith('OggS');
      case 'FLAC': return text.startsWith('fLaC');
      case 'WAV': return text.startsWith('RIFF') && text.startsWith('WAVE', 8);
    }
  }

  function report(received, total) {
    if (total) progress.value = received / total;
    status.textContent = size(received) + (total ? ' / ' + size(total) : '');
  }

  async function fetchRecording(option, parent, limit = maxBytes, onData = report, caption = '') {
    if (option.file) return option.file;
    if (option.bytes > limit) throw new RangeError();
    for (let attempt = 0; ; attempt++) {
      try {
        const route = !attempt && option.mirror ? {...option, url:option.mirror, quick:true} : option;
        return await fetchAudio(route, parent, limit, onData);
      } catch (error) {
        if (parent.signal.aborted || error instanceof RangeError) throw error;
        if (attempt) throw new Error(caption);
        status.textContent = t('Retrying… ', '正在重试… ') + caption;
      }
    }
  }

  async function fetchAudio(option, parent, limit, onData) {
    const controller = new AbortController(), signal = controller.signal;
    const abort = () => controller.abort();
    if (parent.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    parent.signal.addEventListener('abort', abort, {once:true});
    let timer;
    function arm(delay = 40000) {
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(), delay);
    }
    arm(option.quick ? 9000 : 40000);
    try {
      const response = await fetch(option.url, {signal, credentials:'omit', referrerPolicy:'no-referrer',
        ...(option.desktop ? {redirect:'error', cache:'no-store'} : {})});
      const finalURL = new URL(response.url);
      if (response.status !== 200 || (option.local || option.wiki || option.desktop ? finalURL.href !== option.url : !archive(finalURL)) ||
          /^(?:text\/|application\/(?:json|xml|xhtml))/i.test(response.headers.get('Content-Type'))) {
        throw new Error('Invalid response');
      }
      const total = Number(response.headers.get('Content-Length')) || option.bytes;
      if (total > limit) throw new RangeError();
      let received = 0;
      // Pipe into a Blob through the browser's response store rather than
      // concatenating a second copy of every chunk in JS.
      const stream = response.body.pipeThrough(new TransformStream({
        transform(chunk, sink) {
          arm();
          received += chunk.byteLength;
          if (received > limit) throw new RangeError();
          onData(received, total);
          sink.enqueue(chunk);
        },
      }), {signal});
      const blob = await new Response(stream, {headers:{'Content-Type':'application/octet-stream'}}).blob();
      if (!received || (total && received !== total) || (option.bytes && received !== option.bytes) ||
          !await validAudio(blob, option.format)) throw new Error('Invalid audio');
      return blob;
    } finally {
      clearTimeout(timer);
      parent.signal.removeEventListener('abort', abort);
      controller.abort();
    }
  }

  function safeStem(value) {
    const clean = value.normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '_')
      .replace(/\.{2,}/g, '_').replace(/^[. ]+/, '');
    // Keep even a name composed of four-byte characters below a 255-byte filename.
    const name = Array.from(clean).slice(0, 56).join('').replace(/[. ]+$/, '') || 'Attune';
    return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) ? '_' + name : name;
  }

  // Audio files are already compressed. ZIP "store" keeps the exact bytes and
  // allows the result to reference each Blob without copying a whole playlist.
  const crcTable = Uint32Array.from({length:256}, (_, n) => {
    for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
    return n;
  });
  async function checksum(blob, signal) {
    let crc = -1;
    const step = 512 * 1024;
    for (let offset = 0; offset < blob.size; offset += step) {
      if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      const data = new Uint8Array(await blob.slice(offset, offset + step).arrayBuffer());
      for (let j = 0; j < data.length; j++) crc = (crc >>> 8) ^ crcTable[(crc ^ data[j]) & 255];
    }
    return ~crc;
  }
  function zip(files) {
    const body = [], directory = [], encoder = new TextEncoder();
    let offset = 0, directoryLength = 0;
    for (const {filename, blob, crc} of files) {
      const name = encoder.encode(filename);
      const header = new DataView(new ArrayBuffer(30));
      header.setUint32(0, 0x04034b50, true);
      header.setUint16(4, 20, true);
      header.setUint16(6, 0x800, true); // UTF-8
      header.setUint16(12, 33, true); // 1980-01-01
      header.setUint32(14, crc, true);
      header.setUint32(18, blob.size, true);
      header.setUint32(22, blob.size, true);
      header.setUint16(26, name.length, true);
      body.push(header, name, blob);
      const entry = new DataView(new ArrayBuffer(46));
      entry.setUint32(0, 0x02014b50, true);
      entry.setUint16(4, 20, true);
      new Uint8Array(entry.buffer, 6, 26).set(new Uint8Array(header.buffer, 4));
      entry.setUint32(42, offset, true);
      directory.push(entry, name);
      directoryLength += 46 + name.length;
      offset += 30 + name.length + blob.size;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, directoryLength, true);
    end.setUint32(16, offset, true);
    return new Blob([...body, ...directory, end], {type:'application/zip'});
  }

  function playlistChoices(list) {
    const all = list.tracks.map(variants);
    if (!all.length || all.some(options => !options.length)) return [];
    const groups = [];
    function group(options, format, quality) {
      const bytes = options.every(o => o.bytes) ? options.reduce((sum, o) => sum + o.bytes, 0) : 0;
      const kbps = options.every(o => o.kbps === options[0].kbps) ? options[0].kbps : null;
      const batches = [];
      let batch, used = 0;
      options.forEach((option, i) => {
        const estimate = option.bytes || 16 * 1024 ** 2;
        if (!batch || batch.length >= maxTracks || used + estimate > zipLimit) {
          batch = [];
          batches.push(batch);
          used = 0;
        }
        batch.push({option, item:list.tracks[i], i});
        used += estimate;
      });
      groups.push({format, quality, kbps, bytes, batches});
    }
    const best = options => options.find(o => o.quality === 'high') || options[0];
    for (const format of new Set(all[0].map(o => o.format))) {
      const matches = all.map(options => options.filter(o => o.format === format));
      if (matches.some(options => !options.length)) continue;
      const common = matches[0].filter(o => matches.every(options => options.some(v => v.quality === o.quality)));
      for (const {quality} of common) {
        group(matches.map(options => options.find(o => o.quality === quality)), format, quality);
      }
      if (!common.length) group(matches.map(best), format, 'mixed');
    }
    // A visitor's own playlist may contain MP3, FLAC, etc. together.
    if (!groups.length) group(all.map(options => options[0]), 'ZIP', 'original');
    return groups;
  }

  async function saveBatch(batch, name, controller) {
    const files = [], total = batch.length;
    let bytes = 0;
    for (const [index, {item, i, option}] of batch.entries()) {
      const caption = (index + 1) + ' / ' + total + ' · ' + title(item);
      const reportBatch = (received, length) => {
        progress.value = (index + (length ? received / length : 0)) / total;
        status.textContent = caption + ' · ' + size(bytes + received);
      };
      reportBatch(0);
      if (option.bytes > zipLimit - bytes) throw new RangeError();
      const blob = await fetchRecording(option, controller, zipLimit - bytes, reportBatch, caption);
      const crc = await checksum(blob, controller.signal);
      if (controller.signal.aborted) return;
      const stem = safeStem([item.artist, title(item)].filter(Boolean).join(' - '));
      const filename = String(i + 1).padStart(2, '0') + ' - ' + stem + '.' + option.format.toLowerCase();
      files.push({filename, blob, crc});
      bytes += blob.size;
    }
    download(URL.createObjectURL(zip(files)), name + '.zip');
  }

  function renderChoice(option, selected) {
    const quality = {
      standard:t('Standard', '标准'), high:t('High quality', '高品质'),
      compact:t('Compact', '轻量'), lossless:t('Lossless', '无损'), original:t('Original file', '原文件'),
      mixed:t('Best available per track', '逐曲选择可用音质'),
    }[option.quality];
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'download-format';
    radio.dataset.format = option.format;
    radio.dataset.quality = option.quality;
    radio.value = option.quality + '/' + option.format;
    radio.checked = selected;
    const name = document.createElement('strong');
    name.textContent = option.format === 'ZIP' ? t('Original formats', '原始格式') : quality;
    const info = document.createElement('small');
    info.textContent = [option.format === 'M4A' && option.quality === 'lossless' ? 'M4A · ALAC' : option.format, option.kbps && option.kbps + ' kbps'].filter(Boolean).join(' · ');
    const bytes = document.createElement('span');
    if (option.bytes) bytes.textContent = size(option.bytes);
    label.append(radio, name, info, bytes);
    choices.append(label);
    return radio;
  }

  function open(item, list = false) {
    const options = list ? playlistChoices(item) : variants(item);
    if (!options.length || dialog.open) return false;
    const track = list ? item.name || t(item.en, item.zh) || 'Attune' : title(item);
    const previous = (() => {
      try { return localStorage.getItem(preference); } catch { return null; }
    })();
    const selected = options.find(o => previous === o.quality + '/' + o.format) ||
      options.find(o => o.quality === 'high') || options.find(o => o.quality === 'standard') || options[0];
    get('heading').textContent = list ? t('Download playlist', '下载歌单') : t('Download track', '下载音乐');
    get('track').textContent = list ? track + ' · ' + item.tracks.length + t(item.tracks.length === 1 ? ' track' : ' tracks', ' 首')
      : [track, item.artist].filter(Boolean).join(' · ');
    get('close').setAttribute('aria-label', t('Close', '关闭'));
    save.querySelector('span').textContent = list ? t('Download ZIP', '下载 ZIP') : t('Download', '立即下载');
    cancel.textContent = t('Cancel download', '取消下载');
    progress.setAttribute('aria-label', t('Download progress', '下载进度'));
    status.textContent = '';
    source.hidden = true;
    if (!item.file && item.source) {
      try {
        const page = new URL(item.originalURL || item.source);
        if (archive(page) || commons(page)) {
          source.hidden = false;
          source.href = page.href;
          source.querySelector('span').textContent = item.originalURL
            ? t('Open lossless M4A', '打开无损原件 M4A') : t('Original source', '查看原站');
          source.title = item.originalURL ? t('Open the original and use Save As', '在原站打开后可另存为') : '';
        }
      } catch { /* No source link for invalid addresses. */ }
    }
    choices.replaceChildren();
    const legend = document.createElement('legend');
    legend.textContent = item.file ? t('Save a copy on this device', '在本机另存一份') :
      t('Quality and format', '选择音质与格式');
    choices.append(legend);
    const inputs = options.map(option => renderChoice(option, option === selected));
    const current = () => inputs.findIndex(input => input.checked);
    function showParts() {
      const batches = options[current()].batches;
      parts.hidden = !batches || batches.length < 2;
      part.replaceChildren();
      if (parts.hidden) return;
      parts.firstElementChild.textContent = t('Choose a batch to download', '歌单较大，请选择一批下载');
      for (const [i, batch] of batches.entries()) {
        const n = (batch[0].i + 1) + (batch.length === 1 ? '' : '–' + (batch.at(-1).i + 1));
        const total = batch.every(row => row.option.bytes) ?
          ' · ' + size(batch.reduce((sum, row) => sum + row.option.bytes, 0)) : '';
        const range = t((batch.length === 1 ? 'Track ' : 'Tracks ') + n, '第 ' + n + ' 首');
        part.add(new Option((i + 1) + '/' + batches.length + ' · ' + range + total, i));
      }
    }
    showParts();
    remember.parentElement.hidden = options.length === 1;
    remember.checked = Boolean(previous);
    remember.nextElementSibling.textContent = t('Remember my choice', '记住音质与格式');
    let changed = false;
    choices.onchange = () => { changed = true; status.textContent = ''; showParts(); };
    part.onchange = () => { status.textContent = ''; };
    save.onclick = async () => {
      if (transfer) return;
      const index = current();
      const option = options[index];
      if (options.length > 1) {
        try {
          if (!remember.checked) localStorage.removeItem(preference);
          else if (!previous || changed) localStorage.setItem(preference, inputs[index].value);
        } catch { /* Preferences are optional. */ }
      }
      const controller = transfer = new AbortController();
      try {
        const stem = safeStem([item.artist, track].filter(Boolean).join(' - '));
        const filename = option.file?.name || stem + '.' + option.format.toLowerCase();
        if (list) {
          setBusy(true);
          const i = Number(part.value);
          await saveBatch(option.batches[i], stem + (parts.hidden ? '' : ' - ' + (i + 1)), controller);
          if (controller !== transfer) return;
        } else if (option.local) download(option.url, filename);
        else {
          setBusy(true);
          status.textContent = t('Connecting…', '正在连接…');
          const blob = await fetchRecording(option, controller);
          if (controller !== transfer) return;
          download(URL.createObjectURL(blob), filename);
        }
        status.textContent = t('Download sent to your browser.', '已交由浏览器保存。');
      } catch (error) {
        if (controller !== transfer) return;
        controller.abort();
        status.textContent = (error instanceof RangeError
          ? t('Too large. Choose a smaller version or save individual tracks.', '文件过大，请选较小版本或逐首下载。')
          : list ? t('Unable to package this track. Retry or choose another format. ', '此曲打包失败，请重试或换个格式。') + error.message
            : t('Download failed. Try another format.', '下载失败，请换个格式再试。')) +
          (source.hidden ? '' : t(' You can also visit the original source.', '也可前往原站查看。'));
      } finally {
        if (controller === transfer) { transfer = null; setBusy(false); }
      }
    };
    dialog.showModal();
    dialog.scrollTop = 0;
    return true;
  }

  function available(item) { return variants(item).length > 0; }
  function availableList(list) { return Boolean(list?.tracks?.length && list.tracks.every(available)); }
  function openList(list) { return Array.isArray(list?.tracks) && open(list, true); }

  function button(item) {
    if (!available(item)) return null;
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'song-download';
    el.title = t('Download ', '下载 ') + title(item);
    el.setAttribute('aria-label', el.title);
    el.setAttribute('aria-haspopup', 'dialog');
    el.innerHTML = '<svg aria-hidden="true"><use href="#i-download"/></svg>';
    el.onclick = () => open(item);
    return el;
  }

  cancel.onclick = () => { stop(); status.textContent = t('Download cancelled.', '已取消下载。'); };
  get('close').onclick = () => { stop(); dialog.close(); };
  dialog.onclick = e => { if (e.target === dialog) get('close').click(); };
  dialog.oncancel = stop;
  dialog.onclose = () => { if (!dialog.open) stop(); };
  return {available, open, button, availableList, openList};
};
