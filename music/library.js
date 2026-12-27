'use strict';
// Dialog for the browser player. Keep local files and catalog metadata in this tab.
window.createAttuneLibrary = function ({$, t, title, clock, label, featured, suite, tracks, playlist, enqueue,
                                       showNotice, downloads, playList}) {
  const dialog = $('library-dialog'), input = $('search'), results = $('results');
  const files = [], folders = [], classics = window.AttuneClassics;
  const collections = [
    {zh:'地球的慢板 · 轻音乐', en:'Earth in Adagio · Easy listening', tracks:featured},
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
  const status = text => { $('result-note').textContent = text; };
  const fold = value => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const terms = item => [item.zh, item.en, item.tags, item.name, item.title, item.artist, item.album].join(' ');
  const listName = list => list.name || t(list.en, list.zh);
  const count = n => t(n === 1 ? '1 track' : n + ' tracks', n + ' 首');
  const catalog = item => item.provider === 'archive' ? 'Internet Archive' : 'Wikimedia Commons';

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
    label($('close-library'), t('Close', '关闭'));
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
    detail = null;
    remote = null;
    status('');
    results.scrollTop = 0;
  }
  function add(songs, now = false) {
    cancel();
    const added = enqueue(songs, now);
    if (now) return dialog.close();
    render();
    status(added.length ? t('Added ' + count(added.length), '已加入 ' + count(added.length))
      : t('Already in the queue', '已在队列中'));
  }

  function row(item, list, queued) {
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
      start.onclick = () => { cancel(); playList(item); dialog.close(); };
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
    const local = detail ? [] : collection.filter(item => {
      const haystack = fold(terms(item) + ' ' + (item.tracks || []).map(terms).join(' '));
      return tokens.every(token => haystack.includes(token));
    });
    const fragment = document.createDocumentFragment();
    const queued = new Set(tracks.flatMap(item => item.file ? [item.key, item.file] : [item.key]));
    const rows = (items, isList) => {
      // Limit initial DOM size for large user libraries.
      let shown = 0;
      const more = node('button', 'more', t('Show more', '显示更多'));
      function fill(parent) {
        for (const item of items.slice(shown, shown + 60)) parent.append(row(item, isList, queued));
        shown += 60;
        if (shown < items.length) parent.append(more);
      }
      more.onclick = () => { more.remove(); fill(results); };
      fill(fragment);
    };
    if (detail) {
      const back = node('button', 'back', t('Back to playlists', '返回歌单'));
      back.prepend(icon('back'));
      back.onclick = () => { detail = null; status(''); render(); results.scrollTop = 0; };
      fragment.append(back, row(detail, true, queued));
      rows(detail.tracks, false);
    } else {
      if (remote?.length) {
        fragment.append(node('h3', '', lists ? t('Online playlists', '在线歌单') : t('Online tracks', '在线歌曲')));
        rows(remote, lists);
      }
      if (local.length) {
        fragment.append(node('h3', '', lists ? t('On this site & device', '站内与本地歌单') :
          t('On this site & device', '站内与本地歌曲')));
        rows(local, lists);
      } else if (!remote?.length) {
        fragment.append(node('p', 'empty-results', task ?
          t('Looking for recordings…', '正在查找可播放的录音…') : remote ?
          t('No matching recordings. Try a different title.', '没有符合条件的录音，请换个关键词。') :
          t('Press Search online to look beyond this device.', '点击「在线搜索」查找更多音乐。')));
      }
    }
    results.replaceChildren(fragment);
  }

  async function request(run, done) {
    cancel();
    const controller = task = new AbortController();
    results.setAttribute('aria-busy', 'true');
    status(t('Searching…', '正在查询…'));
    render();
    try {
      const data = await run(controller.signal);
      if (controller !== task) return;
      status('');
      done(data);
    } catch {
      if (controller === task) {
        cancel();
        render();
        status(t('Could not reach the catalog. Try again.', '暂时无法连接曲库，请重试。'));
      }
    } finally {
      if (controller === task) cancel();
    }
  }
  function openList(list) {
    cancel();
    status('');
    detail = list;
    render();
    results.scrollTop = 0;
  }
  function search() {
    const query = input.value.trim();
    clear();
    if (!query) return render();
    request(signal => window.AttuneOnline.search(query, kind, signal), items => {
      cancel();
      // A result must have a complete stream and an approved download. Never
      // insert a pending metadata placeholder into the queue.
      remote = items.filter(item => kind === 'lists' ? downloads.availableList(item) :
        item.src && downloads.available(item));
      render();
      results.scrollTop = 0;
      if (!remote.length) status(t('No online matches.', '在线曲库暂无结果。'));
    });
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
      if (!dialog.open) dialog.showModal();
      render();
      status(message || t('Imported ' + count(imported.songs.length), '已读取 ' + count(imported.songs.length)));
    } else if (imported.songs.length || reselected.length) {
      enqueue([...imported.songs, ...reselected], true);
      dialog.close();
      if (message) showNotice('missing');
    } else {
      const key = imported.duplicates ? 'duplicate' : imported.unmatched ? 'missing' : 'empty';
      if (dialog.open) status(message || (imported.duplicates ? t('Already imported.', '已经导入过这些文件。') :
        t('No supported audio found.', '未找到支持的音频。')));
      else showNotice(key);
    }
  }
  $('add').onclick = () => {
    clear();
    input.value = '';
    kind = 'songs';
    render();
    dialog.showModal();
  };
  $('browse-list').onclick = () => {
    clear();
    input.value = '';
    kind = 'lists';
    openList(playlist());
    dialog.showModal();
  };
  $('search-form').onsubmit = event => { event.preventDefault(); search(); };
  for (const button of dialog.querySelectorAll('[data-query]')) {
    button.onclick = () => {
      input.value = t(button.dataset.query, button.dataset.zh);
      search();
    };
  }
  input.oninput = () => { clear(); render(); };
  for (const id of ['songs', 'lists']) {
    $(id).onclick = () => {
      const online = remote !== null || Boolean(task);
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
  $('close-library').onclick = $('done').onclick = () => dialog.close();
  dialog.onclick = event => { if (event.target === dialog) dialog.close(); };
  dialog.onclose = cancel;
  return {translate, importFiles, link};
};
