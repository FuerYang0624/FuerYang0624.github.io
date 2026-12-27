// Desktop mode is opt-in for this page only. Talk only to the default loopback
// service. No port scan, credentials, remote resolver or write endpoints.
(() => {
  'use strict';
  const base = 'http://127.0.0.1:5050/api/';
  const sources = {
    NeteaseMusicClient:'netease', QQMusicClient:'qq', KugouMusicClient:'kugou',
    KuwoMusicClient:'kuwo', MiguMusicClient:'migu',
  };
  const text = s => typeof s === 'string' ? s.trim().slice(0, 250) : '';
  const number = n => Number.isSafeInteger(n) && n > 0 ? n : 0;
  const files = new WeakMap();

  async function get(endpoint, params, parent) {
    const controller = new AbortController();
    if (parent.aborted) throw parent.reason;
    const abort = () => controller.abort();
    const timer = setTimeout(abort, endpoint === 'health' ? 7500 : 14000);
    parent.addEventListener('abort', abort, {once:true});
    try {
      const response = await fetch(base + endpoint + '?' + new URLSearchParams(params), {
        signal:controller.signal, mode:'cors', credentials:'omit', cache:'no-store',
        redirect:'error', referrerPolicy:'no-referrer',
      });
      if (!response.ok || !response.headers.get('Content-Type')?.includes('application/json')) {
        throw Error('Attune unavailable');
      }
      return await response.json();
    } finally {
      parent.removeEventListener('abort', abort);
      clearTimeout(timer);
    }
  }

  function references(data, lists) {
    const items = lists ? data.playlists : data.tracks;
    if (!Array.isArray(items)) throw Error('Unexpected catalogue');
    const found = [];
    for (const item of items) {
      const provider = lists ? item?.platform : sources[item?.source_id];
      const key = lists ? item?.raw_id : item?.identifier;
      const id = Number.isSafeInteger(key) ? String(key) : text(key);
      const title = text(lists ? item?.name : item?.song_name);
      if (!title || !/^[a-zA-Z0-9_-]{1,80}$/.test(id)) continue;
      // Never follow media URLs, page URLs or cover art from a local response.
      const page = lists ? {
        netease:'https://music.163.com/#/playlist?id=' + id,
        qq:'https://y.qq.com/n/ryqq/playlist/' + id,
        kugou:'https://www.kugou.com/yy/special/single/' + id + '.html',
        kuwo:'https://www.kuwo.cn/playlist_detail/' + id,
        migu:'https://music.migu.cn/v5/#/playlist/' + id,
      } : {
        netease:'https://music.163.com/#/song?id=' + id,
        qq:'https://y.qq.com/n/ryqq/songDetail/' + id,
        kugou:'https://www.kugou.com/song/#hash=' + id,
        kuwo:'https://www.kuwo.cn/play_detail/' + id,
        migu:'https://music.migu.cn/v5/#/song/' + id,
      };
      if (typeof provider !== 'string' || !Object.hasOwn(page, provider)) continue;
      found.push({title, provider, client:true, url:page[provider],
        artist:text(lists ? item.creator : item.singers), duration:number(item.duration_sec),
        count:number(item.track_count)});
    }
    // Keep the first page balanced across the providers returned by the app.
    const groups = Object.values(sources).map(s => found.filter(r => r.provider === s));
    return Array.from({length:Math.max(...groups.map(g => g.length))}, (_, i) => groups.map(g => g[i]).filter(Boolean)).flat();
  }

  function saved(data, query, lists) {
    if (!Array.isArray(data.tracks)) throw Error('Unexpected library');
    const words = query.toLowerCase().split(/\s+/);
    const songs = [], seen = new Set();
    for (const raw of data.tracks) {
      const path = raw?.local_path, bytes = number(raw?.size_bytes);
      if (!raw?.is_local || raw.source_id !== 'LocalLibrary' || !bytes || bytes > 192 * 1024 ** 2 ||
          typeof path !== 'string' || path.length > 1400 || seen.has(path) ||
          /[\\\x00-\x1f\x7f]|%[0-9a-f]{2}|[\uD800-\uDFFF]/iu.test(path) ||
          path.split('/').some(part => !part || part === '.' || part === '..')) continue;
      const format = path.match(/\.(mp3|m4a|flac|wav|ogg)$/i)?.[1].toUpperCase();
      const title = text(raw.song_name), artist = text(raw.singers), album = text(raw.album);
      const terms = [title, artist, album, path].join(' ').toLowerCase();
      if (!title || !format || !words.every(word => terms.includes(word))) continue;
      seen.add(path);
      const src = base + 'downloads/stream/' + path.split('/').map(encodeURIComponent).join('/');
      const variant = {url:src, format, quality:'original', bytes, desktop:true};
      const song = {title, artist, album, duration:number(raw.duration_sec), key:src, src,
        provider:'desktop', downloads:[variant]};
      files.set(song, variant);
      songs.push(song);
    }
    if (!lists) return songs;
    const groups = new Map();
    for (const item of songs) {
      const name = item.album || item.artist || 'Attune';
      if (!groups.has(name)) groups.set(name, {name, provider:'desktop', tracks:[]});
      groups.get(name).tracks.push(item);
    }
    return [...groups.values()];
  }

  async function search(query, kind, signal, personal) {
    const app = await get('health', {}, signal);
    if (app?.ok !== true || app.name !== 'Attune' || app.zh_name !== '知音') throw Error('No desktop client');
    const lists = kind === 'lists';
    if (personal) return saved(await get('downloads/local', {}, signal), query, lists);
    const response = lists ?
      await get('plaza/browse', {platform:'all', q:query, page:1, limit:30}, signal) :
      await get('search/page', {q:query, page:1, sources:Object.keys(sources).join(',')}, signal);
    return references(response, lists);
  }
  window.AttuneClient = {search, variant:item => files.get(item)};
})();
