'use strict';
// Only catalog entries with explicit download variants and files chosen by the
// visitor are eligible. Never treat a search result, preview or stream as a file.
window.createAttuneDownloads = function ({t, title}) {
  const base = new URL('.', location.href);
  const preference = 'attune-download-quality';
  const maxBytes = 224 * 1024 ** 2;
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
  const save = get('save'), cancel = get('cancel'), progress = get('progress'), status = get('status');
  const size = bytes => (bytes / 1e6).toFixed(1) + ' MB';
  let transfer;

  function archive(url) {
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      (url.hostname === 'archive.org' || url.hostname.endsWith('.archive.org'));
  }

  function variants(item) {
    if (item.file instanceof File && item.file.size) {
      const ext = item.file.name.match(/\.(mp3|m4a|m4b|flac|wav|ogg|aac|opus|oga|aiff?|webm|caf|alac)$/i);
      return ext ? [{file:item.file, quality:'original', format:ext[1].toUpperCase(), bytes:item.file.size}] : [];
    }
    if (item.provider || !Array.isArray(item.downloads)) return [];
    return item.downloads.flatMap(option => {
      if (!['MP3', 'M4A', 'OGG', 'FLAC', 'WAV'].includes(option?.format) ||
          !['standard', 'high', 'lossless', 'compact', 'original'].includes(option.quality)) return [];
      if (option.quality === 'lossless' && !['M4A', 'FLAC', 'WAV'].includes(option.format)) return [];
      let url;
      try { url = new URL(option.url, base); } catch { return []; }
      const local = url.protocol === base.protocol && url.host === base.host &&
        url.pathname.startsWith(base.pathname);
      if ((!local && !archive(url)) || url.username || url.password ||
          !url.pathname.toUpperCase().endsWith('.' + option.format)) return [];
      return [{...option, url:url.href, local}];
    });
  }

  function setBusy(active) {
    choices.disabled = remember.disabled = active;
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

  async function fetchRecording(option, controller) {
    const signal = controller.signal;
    let timer;
    function arm() {
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(), 40000);
    }
    arm();
    try {
      const response = await fetch(option.url, {signal, credentials:'omit', referrerPolicy:'no-referrer'});
      if (response.status !== 200 || !archive(new URL(response.url)) ||
          /^(?:text\/|application\/(?:json|xml|xhtml))/i.test(response.headers.get('Content-Type'))) {
        throw new Error('Invalid response');
      }
      const total = Number(response.headers.get('Content-Length')) || option.bytes;
      if (total > maxBytes) throw new RangeError();
      let received = 0;
      // Pipe into a Blob through the browser's response store rather than
      // concatenating a second copy of every chunk in JS.
      const stream = response.body.pipeThrough(new TransformStream({
        transform(chunk, sink) {
          arm();
          received += chunk.byteLength;
          if (received > maxBytes) throw new RangeError();
          if (total) progress.value = received / total;
          status.textContent = size(received) + (total ? ' / ' + size(total) : '');
          sink.enqueue(chunk);
        },
      }), {signal});
      const blob = await new Response(stream, {headers:{'Content-Type':'application/octet-stream'}}).blob();
      if (!received || (total && received !== total) || (option.bytes && received !== option.bytes) ||
          !await validAudio(blob, option.format)) throw new Error('Invalid audio');
      return blob;
    } finally {
      clearTimeout(timer);
    }
  }

  function renderChoice(option, selected) {
    const quality = {
      standard:t('Standard', '标准'), high:t('High quality', '高品质'),
      compact:t('Compact', '轻量'), lossless:t('Lossless', '无损'), original:t('Original file', '原文件'),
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
    name.textContent = quality;
    const info = document.createElement('small');
    info.textContent = [option.format === 'M4A' && option.quality === 'lossless' ? 'M4A · ALAC' : option.format, option.kbps && option.kbps + ' kbps'].filter(Boolean).join(' · ');
    const bytes = document.createElement('span');
    if (option.bytes) bytes.textContent = size(option.bytes);
    label.append(radio, name, info, bytes);
    choices.append(label);
    return radio;
  }

  function open(item) {
    const options = variants(item);
    if (!options.length || dialog.open) return;
    const track = title(item);
    const previous = (() => {
      try { return localStorage.getItem(preference); } catch { return null; }
    })();
    const selected = options.find(o => previous === o.quality + '/' + o.format) ||
      options.find(o => o.quality === 'high') || options.find(o => o.quality === 'standard') || options[0];
    get('heading').textContent = t('Download track', '下载音乐');
    get('track').textContent = [track, item.artist].filter(Boolean).join(' · ');
    get('close').setAttribute('aria-label', t('Close', '关闭'));
    save.querySelector('span').textContent = t('Download', '立即下载');
    cancel.textContent = t('Cancel download', '取消下载');
    progress.setAttribute('aria-label', t('Download progress', '下载进度'));
    status.textContent = '';
    source.hidden = true;
    if (!item.file && item.source) {
      try {
        const page = new URL(item.originalURL || item.source);
        if (archive(page)) {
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
    remember.parentElement.hidden = options.length === 1;
    remember.checked = Boolean(previous);
    remember.nextElementSibling.textContent = t('Remember my choice', '记住音质与格式');
    let changed = false;
    choices.onchange = () => { changed = true; status.textContent = ''; };
    save.onclick = async () => {
      if (transfer) return;
      const index = inputs.findIndex(input => input.checked);
      const option = options[index];
      if (options.length > 1) {
        try {
          if (!remember.checked) localStorage.removeItem(preference);
          else if (!previous || changed) localStorage.setItem(preference, inputs[index].value);
        } catch { /* Preferences are optional. */ }
      }
      const controller = transfer = new AbortController();
      try {
        const stem = [item.artist, track].filter(Boolean).join(' - ').replace(/[\\/:*?"<>|\x00-\x1F]/g, '_');
        const filename = option.file?.name || Array.from(stem).slice(0, 72).join('') + '.' + option.format.toLowerCase();
        if (option.local) download(option.url, filename);
        else {
          if (option.bytes > maxBytes && !option.file) throw new RangeError();
          setBusy(true);
          status.textContent = t('Connecting…', '正在连接…');
          const blob = option.file || await fetchRecording(option, controller);
          if (controller !== transfer) return;
          download(URL.createObjectURL(blob), filename);
        }
        status.textContent = t('Download sent to your browser.', '已交由浏览器保存。');
      } catch (error) {
        if (controller !== transfer) return;
        controller.abort();
        status.textContent = (error instanceof RangeError
          ? t('File too large. Choose a smaller file.', '文件过大，请选择较小的版本。')
          : t('Download failed. Try another format.', '下载失败，请换个格式再试。')) +
          (source.hidden ? '' : t(' You can also visit the original source.', '也可前往原站查看。'));
      } finally {
        if (controller === transfer) { transfer = null; setBusy(false); }
      }
    };
    dialog.showModal();
    dialog.scrollTop = 0;
  }

  function available(item) { return variants(item).length > 0; }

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
  return {available, open, button};
};
