'use strict';
// Inline search for the browser player. Keep local files and catalog metadata in this tab.
window.createAttuneLibrary = function ({$, t, title, clock, label, featured, suite, tracks, playlist, enqueue,
                                       showNotice, downloads, playList}) {
  const input = $('search'), results = $('results');
  const mode = $('catalog-mode');
  mode.value = 'online';
  const files = [], folders = [], classics = window.AttuneClassics;
  const collections = [
    {zh:'肖邦 · 轻音乐', en:'Chopin · Easy listening', tracks:featured},
    {zh:'高山流水 · 知音三曲', en:'Mountains and Water · The Attune Suite', tracks:suite},
    ...[
      ['夜曲', 'Nocturnes'], ['圆舞曲', 'Waltzes'], ['叙事曲', 'Ballades'],
      ['即兴曲', 'Impromptus'], ['玛祖卡', 'Mazurkas'], ['大提琴奏鸣曲', 'Cello Sonata'],
    ].map(([zh, en]) => ({
      zh:'肖邦 · ' + zh, en:'Chopin · ' + en, tracks:classics.filter(song => song.zh.includes(zh)),
    })),
    {zh:'肖邦 · 钢琴与大提琴选集', en:'Chopin · Selected works', tracks:classics},
  ];
  let kind = 'songs', remote = null, detail = null, task = null;
  const selected = new Set();
  let platformHits = [], submitted = '', importedOnly = false;
  const serviceName = key => ({
    apple:'Apple Music', kuwo:t('Kuwo','酷我音乐'), audius:'Audius',
    netease:t('NetEase','网易云音乐'), qq:t('QQ Music','QQ 音乐'),
    kugou:t('Kugou','酷狗音乐'), migu:t('Migu','咪咕音乐'),
  })[key];
  function external({provider, url, title, artist, duration, count:total, client}) {
    const link = node('a', title ? 'match' : 'service');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const source = !client && provider === 'kuwo' && title && kind === 'songs' ?
      t('Kuwo playlists','酷我歌单') : serviceName(provider);
    if (title) {
      const info = node('span', 'info');
      const fields = [artist, total && count(total), duration && clock(duration), source];
      info.append(node('strong', '', title), node('small','', fields.filter(Boolean).join(' · ')));
      link.append(info);
    } else link.append(source);
    link.append(icon('out'));
    return link;
  }
  function renderPlatforms() {
    const panel = $('platform-results');
    panel.hidden = !submitted || Boolean(detail) || mode.value === 'saved';
    if (panel.hidden) return;
    const links = window.AttunePlatforms.links(submitted, kind);
    $('external-links').replaceChildren(node('span', '', t('Search on','去平台搜')), ...links.map(external));
    const cards = $('matches');
    cards.replaceChildren(...platformHits.slice(0,16).map(external));
    if (platformHits.length > 16) {
      const more = node('button', 'more', t('Show all ', '展开全部 ') + platformHits.length);
      more.onclick = () => more.replaceWith(...platformHits.slice(16).map(external));
      cards.append(more);
    }
    panel.querySelector('p').hidden = !platformHits.length;
  }
  const status = text => { $('result-note').textContent = text; };
  const fold = value => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const terms = item => [item.zh, item.en, item.tags, item.name, item.title, item.artist, item.album].join(' ');
  const listName = list => list.name || t(list.en, list.zh);
  const count = n => t(n === 1 ? '1 track' : n + ' tracks', n + ' 首');
  const catalog = item => item.provider === 'desktop' ? t('My downloads', '我的下载') : item.provider === 'archive' ? 'Internet Archive' : 'Wikimedia Commons';

  function node(tag, css, text) {
    const el = document.createElement(tag);
    el.className = css;
    if (text) el.textContent = text;
    return el;
  }
  function icon(name) {
    const el = node('span', 'glyph');
    el.innerHTML = '<svg aria-hidden="true"><use href="#i-' + name + '"/></svg>';
    return el;
  }
  function link(item) {
    const a = node('a', 'source');
    a.href = item.source;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.append(icon('out'));
    label(a, t('Open in ', '打开来源 ') + (item.provider ? catalog(item) : 'Musopen · CC0'));
    return a;
  }
  function translate() {
    label(mode, t('Search source','搜索曲库'));
    render();
    input.placeholder = t('Song, artist or playlist', '搜歌曲、音乐人或歌单');
    input.setAttribute('aria-label', t('Song, artist or playlist', '搜歌曲、歌手或歌单'));
    $('open-folder').hidden = !('webkitdirectory' in $('folder'));
  }
  function cancel() {
    task?.abort();
    task = null;
    results.removeAttribute('aria-busy');
  }
  function clear() {
    cancel();
    selected.clear();
    detail = null;
    remote = null;
    platformHits = [];
    importedOnly = false;
    submitted = '';
    status('');
    results.scrollTop = 0;
  }
  function add(songs, now = false) {
    cancel();
    const added = enqueue(songs, now);
    if (now) {
      render();
      return status(t('Selected · ', '已选择 · ') + title(songs[0]));
    }
    render();
    status(added.length ? t('Added ' + count(added.length), '已加入 ' + count(added.length))
      : t('Already in the queue', '已在队列中'));
  }

  // Keep selection scoped to this search or playlist. Select all includes the
  // tracks behind "Show more", and archive order follows the results.
  function batchPicker(songs, parent) {
    const key = song => song.key || song;
    const eligible = new Map();
    for (const song of songs) {
      if (!eligible.has(key(song)) && downloads.available(song)) eligible.set(key(song), song);
    }
    for (const id of selected) if (!eligible.has(id)) selected.delete(id);
    if (eligible.size < 2) return;

    const bar = node('div', 'batch-tools');
    const all = node('input', 'batch-all');
    all.type = 'checkbox';
    const toggle = node('label', 'batch-toggle', t('Select all', '全选'));
    toggle.prepend(all);
    const total = node('span', 'batch-count');
    total.setAttribute('role', 'status');
    const reset = node('button', 'batch-clear', t('Clear', '清空'));
    const save = node('button', 'batch-download', t('Download ZIP', '批量下载'));
    save.setAttribute('aria-haspopup', 'dialog');
    save.prepend(icon('download'));
    bar.append(toggle, total, reset, save);
    parent.append(bar);

    const boxes = new Map();
    function update() {
      all.checked = selected.size === eligible.size;
      all.indeterminate = selected.size > 0 && !all.checked;
      total.textContent = selected.size + ' / ' + eligible.size;
      reset.hidden = save.disabled = !selected.size;
      for (const [box, id] of boxes) box.checked = selected.has(id);
    }
    all.onchange = () => {
      selected.clear();
      if (all.checked) for (const id of eligible.keys()) selected.add(id);
      update();
    };
    reset.onclick = () => { selected.clear(); update(); all.focus(); };
    save.onclick = () => downloads.openList({
      name: detail ? listName(detail) : t('Selected tracks', '已选歌曲'),
      tracks: [...eligible].filter(([id]) => selected.has(id)).map(([, song]) => song),
    });
    update();
    return (song, el) => {
      const id = key(song);
      if (!eligible.has(id)) return;
      const wrapper = node('label', 'batch-choice');
      const box = node('input', 'batch-track');
      box.type = 'checkbox';
      label(box, t('Select ', '选择 ') + title(song));
      box.checked = selected.has(id);
      boxes.set(box, id);
      box.onchange = () => {
        if (box.checked) selected.add(id);
        else selected.delete(id);
        update();
      };
      wrapper.append(box);
      el.prepend(wrapper);
    };
  }

  function row(item, list, queued, select) {
    const song = list ? null : item;
    const name = list ? listName(item) : title(song);
    const el = node('div', 'result' + (item.provider ? ' online' : ''));
    const main = node('button', 'entry');
    const info = node('span', 'info');
    const meta = [];
    if (list) {
      meta.push(count(item.tracks.length));
      if (item.provider) meta.push(item.artist, catalog(item));
      else if (item.name) meta.push(t('On this device', '本地歌单'));
      else meta.push(item.tracks === suite ? 'Attune' : 'Musopen · CC0');
      main.append(icon('list'));
      label(main, t('View ', '查看歌单 ') + name);
      main.onclick = () => openList(item);
    } else {
      if (item.cover) {
        const img = node('img', 'mini');
        img.alt = '';
        img.src = item.cover + '.svg';
        main.append(img);
      } else main.append(icon('play'));
      meta.push(item.lineZh ? t(item.lineEn, item.lineZh) : item.artist || t('Local audio', '本地音乐'));
      if (song.duration) meta.push(clock(song.duration));
      if (item.provider) meta.push(item.downloads.map(o => o.format).join(' / '));
      else if (item.source) meta.push('Musopen · CC0');
      label(main, t('Play now ', '立即播放 ') + name);
      main.onclick = () => add([song], true);
    }
    info.append(node('strong', '', name), node('small', '', meta.filter(Boolean).join(' · ')));
    main.append(info);
    el.append(main);
    if (list) {
      const start = node('button', 'play-list');
      start.append(icon('play'));
      label(start, t('Play playlist ', '播放歌单 ') + name);
      start.onclick = () => { cancel(); playList(item); render(); status(t('Selected · ', '已选择 · ') + name); };
      el.append(start);
      if (downloads.availableList(item)) {
        const save = node('button', 'song-download list-download');
        label(save, t('Download playlist ', '下载歌单 ') + name);
        save.setAttribute('aria-haspopup', 'dialog');
        save.append(icon('download'));
        save.onclick = () => downloads.openList(item);
        el.append(save);
      }
    } else {
      const save = downloads.button(item);
      if (save) el.append(save);
      select?.(item, el);
    }
    const exists = !list && (queued.has(song.key) || queued.has(song.file));
    const button = node('button', 'append', list ? t('Add all', '全部加入') :
      exists ? t('Added', '已加入') : t('Add', '加入'));
    button.disabled = exists;
    label(button, button.textContent + ' ' + name);
    button.onclick = () => add(list ? item.tracks : [item]);
    el.append(button);
    return el;
  }

  function render() {
    const lists = kind === 'lists';
    $('songs').setAttribute('aria-pressed', String(!lists));
    $('lists').setAttribute('aria-pressed', String(lists));
    $('online-search').disabled = !input.value.trim();
    const tokens = fold(input.value.trim()).split(/\s+/);
    const collection = lists ? [...folders, ...collections] : [...new Set([...files, ...featured, ...suite, ...classics])];
    renderPlatforms();
    if (!detail && !input.value.trim() && !importedOnly) {
      results.replaceChildren();
      return;
    }
    const pool = importedOnly ? (lists ? folders : files) : collection;
    const local = detail || (mode.value !== 'online' && !importedOnly) ? [] : pool.filter(item => {
      const haystack = fold(terms(item) + ' ' + (item.tracks || []).map(terms).join(' '));
      return tokens.every(token => haystack.includes(token));
    });
    const fragment = document.createDocumentFragment();
    const queued = new Set(tracks.flatMap(item => item.file ? [item.key, item.file] : [item.key]));
    const select = detail || !lists ? batchPicker(detail ? detail.tracks : [...(remote || []), ...local], fragment) : null;
    const rows = (items, isList) => {
      // Limit initial DOM size for large user libraries.
      let shown = 0;
      const more = node('button', 'more', t('Show more', '显示更多'));
      function fill() {
        const next = document.createDocumentFragment();
        for (const item of items.slice(shown, shown + 60)) next.append(row(item, isList, queued, select));
        more.before(next);
        shown += 60;
        if (shown >= items.length) more.remove();
      }
      more.onclick = fill;
      fragment.append(more);
      fill();
    };
    if (detail) {
      const back = node('button', 'back', t('Back to playlists', '返回歌单'));
      back.prepend(icon('back'));
      back.onclick = () => { selected.clear(); detail = null; status(''); render(); results.scrollTop = 0; };
      fragment.append(back, row(detail, true, queued));
      rows(detail.tracks, false);
    } else {
      if (remote?.length) {
        fragment.append(node('h3', '', mode.value === 'saved' ? t('My downloads','我的下载') : lists ? t('Online playlists', '在线歌单') : t('Online tracks', '在线歌曲')));
        rows(remote, lists);
      }
      if (local.length) {
        fragment.append(node('h3', '', lists ? t('Playlists', '可播放歌单') :
          t('Tracks', '可播放歌曲')));
        rows(local, lists);
      } else if (!remote?.length && !platformHits.length && !task && !submitted) {
        fragment.append(node('p', 'empty-results', t('Press Enter to search online.', '按回车键在线搜索。')));
      }
    }
    results.replaceChildren(fragment);
  }

  function openList(list) {
    cancel();
    selected.clear();
    status('');
    detail = list;
    render();
    results.scrollTop = 0;
  }
  // Full recordings and platform references have deliberately separate paths.
  // Return each service's results promptly, without blocking on a slow provider.
  async function search() {
    const query = input.value.trim();
    clear();
    if (!query) return render();
    submitted = query;
    const controller = task = new AbortController();
    const {signal} = controller;
    const type = kind;
    const startedAt = scrollY;
    let displayed = false;
    function reveal(items) {
      if (!items.length || displayed) return;
      displayed = true;
      if (scrollY === startedAt && $('search-form').getBoundingClientRect().bottom > innerHeight * .67)
        $('library').scrollIntoView({block:'start'});
    }
    results.setAttribute('aria-busy', 'true');
    status(t('Searching…', '正在搜索…'));
    render();
    const references = rows => {
      if (task !== controller) return;
      platformHits.push(...rows);
      renderPlatforms();
      reveal(rows);
    };
    const collect = items => {
      if (task !== controller) return;
      remote ||= [];
      const seen = new Set(remote.map(item => item.key));
      for (const item of items) {
        if (item.key && seen.has(item.key)) continue;
        if (type === 'lists' ? downloads.availableList(item) : item.src && downloads.available(item)) {
          remote.push(item);
          seen.add(item.key);
        }
      }
      render();
      reveal(items);
    };
    if (mode.value !== 'online') {
      const personal = mode.value === 'saved';
      try {
        const items = await window.AttuneClient.search(query, type, signal, personal);
        if (task !== controller) return;
        if (personal) collect(items);
        else references(items);
        status(items.length ? '' : t('No matches in Attune.', '知音客户端中没有匹配的结果。'));
      } catch {
        if (task === controller) status(t('Cannot reach Attune. Open the desktop app on port 5050 and allow local access, or choose Online.',
          '没有连上知音。请启动桌面端并允许浏览器访问本机 5050 端口，或切换到「在线曲库」。'));
      } finally {
        if (task === controller) cancel();
      }
      return;
    }
    const platforms = window.AttunePlatforms.search(query, type, signal, references);
    const jobs = [window.AttuneOnline.search(query, type, signal).then(collect),
      window.AttuneOpenverse.search(query, type, signal).then(collect), platforms];
    const responses = await Promise.allSettled(jobs);
    if (task !== controller) return;
    cancel();
    const playable = results.querySelector('.entry');
    if (playable) status('');
    else if (responses.every(r => r.status === 'rejected')) status(t('Unable to reach the catalogs. Try again.', '曲库暂时无法连接，请重试。'));
    else if (!platformHits.length) status(t('No matches. Try a different title or search a service below.', '暂无匹配，请换个关键词或到下方平台搜索。'));
    else status('');
  }
  async function importFiles(selected, directory = false) {
    const imported = await window.AttuneFiles.read(selected, files);
    // Re-selecting a file removed from the queue should insert it again.
    const selectedFiles = new Set(selected.map(window.AttuneFiles.fileKey));
    const reselected = files.filter(song => selectedFiles.has(song.key) &&
      !tracks.some(track => track.file === song.file));
    files.push(...imported.songs);
    folders.unshift(...imported.lists);
    const message = imported.unmatched ? t('Unmatched entries: ' + imported.unmatched,
      imported.unmatched + ' 项未匹配，请一并选入相应音频。') : '';
    if (imported.lists.length || directory) {
      enqueue([]);
      clear();
      input.value = '';
      kind = imported.lists.length ? 'lists' : 'songs';
      importedOnly = true;
      render();
      status(message || t('Imported ' + count(imported.songs.length), '已读取 ' + count(imported.songs.length)));
    } else if (imported.songs.length || reselected.length) {
      enqueue([...imported.songs, ...reselected], true);
      render();
      if (message) showNotice('missing');
    } else {
      status(message || (imported.duplicates ? t('Already imported.', '已经导入过这些文件。') :
        t('No supported audio found.', '未找到支持的音频。')));
    }
  }
  $('browse-list').onclick = () => {
    clear();
    input.value = '';
    kind = 'lists';
    openList(playlist());
    $('show-queue').click();
  };
  mode.onchange = () => {
    clear();
    $('desktop-note').hidden = mode.value !== 'desktop';
    $('saved-note').hidden = mode.value !== 'saved';
    document.querySelector('.suggestions').hidden = mode.value !== 'online';
    render();
    input.focus({preventScroll:true});
  };
  $('search-form').onsubmit = event => { event.preventDefault(); search(); };
  for (const button of document.querySelectorAll('[data-query]')) {
    button.onclick = () => {
      input.value = t(button.dataset.query, button.dataset.zh);
      search();
    };
  }
  input.oninput = () => { clear(); render(); };
  for (const id of ['songs', 'lists']) {
    $(id).onclick = () => {
      const online = Boolean(input.value.trim());
      kind = id;
      if (online) search();
      else { clear(); render(); }
    };
  }
  for (const id of ['files', 'folder']) {
    $('open-' + id).onclick = () => $(id).click();
    $(id).onchange = event => {
      const selected = [...event.target.files];
      event.target.value = '';
      if (selected.length) importFiles(selected, id === 'folder');
    };
  }
  return {translate, importFiles, link};
};
