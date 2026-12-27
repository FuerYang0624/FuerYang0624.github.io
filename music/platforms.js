// Public catalogue metadata only. These rows open on the named platform and
// deliberately have no media, artwork, preview or download fields.
(() => {
  'use strict';
  const limit = 8;
  const kuwo = 'https://m.kuwo.cn/newh5app/wapi/api/www/';
  const text = s => typeof s === 'string' ? s.trim().slice(0, 200) : '';
  const rows = data => Array.isArray(data) ? data.filter(item => item && typeof item === 'object') : [];
  const id = n => (typeof n === 'string' || Number.isSafeInteger(n)) && /^[1-9]\d{0,17}$/.test(n) ? String(n) : '';
  const number = n => Number.isFinite(+n) && +n > 0 ? Math.round(+n) : 0;
  const fold = s => s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]+/gu, '');

  function links(query, kind) {
    const key = encodeURIComponent(text(query).replace(/[\uD800-\uDFFF]/gu, ''));
    if (!key) return [];
    const lists = kind === 'lists';
    return [
      {provider:'netease', url:'https://music.163.com/#/search/m/?s=' + key + '&type=' + (lists ? '1000' : '1')},
      {provider:'qq', url:'https://y.qq.com/n/ryqq/search?w=' + key + '&t=' + (lists ? 'playlist' : 'song')},
      {provider:'kugou', url:'https://www.kugou.com/yy/html/search.html#searchType=' + (lists ? 'special' : 'song') + '&searchKeyWord=' + key},
      {provider:'kuwo', url:'https://www.kuwo.cn/search/' + (lists ? 'playlist' : 'list') + '?key=' + key},
      {provider:'migu', url:'https://music.migu.cn/v5/#/playlist?search=' + key + '&playlistType=ordinary'},
    ];
  }

  async function get(endpoint, params, signal) {
    if (signal?.aborted) return null;
    const controller = new AbortController();
    const abort = () => controller.abort();
    const timer = setTimeout(abort, 4500);
    signal?.addEventListener('abort', abort, {once:true});
    try {
      const response = await fetch(endpoint + '?' + new URLSearchParams(params), {
        signal:controller.signal, credentials:'omit', referrerPolicy:'no-referrer', redirect:'error',
      });
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }

  // Same public playlist search and detail feeds as attune/discovery.py.
  async function kuwoLists(key, signal) {
    const data = await get(kuwo + 'search/searchPlayListBykeyWord', {key, pn:1, rn:limit}, signal);
    return rows(data?.data?.list).filter(p => id(p.id) && text(p.name)).slice(0, limit);
  }

  async function kuwoSearch(query, lists, signal) {
    const results = await kuwoLists(query, signal);
    if (lists) return results.map(p => ({
      provider:'kuwo', title:text(p.name), artist:text(p.uname), count:number(p.total),
      url:'https://www.kuwo.cn/playlist_detail/' + id(p.id),
    }));

    // The desktop song endpoint doesn't support cross-origin requests. Only
    // return actual title or artist matches in the first few playlist pages.
    const terms = query.split(/\s+/).map(fold).filter(Boolean);
    if (!terms.length) return [];
    const pages = await Promise.all(results.slice(0, 3).map(p =>
      get(kuwo + 'playlist/playListInfo', {pid:id(p.id), pn:1, rn:100}, signal)));
    const matches = new Map();
    for (const page of pages) {
      for (const song of rows(page?.data?.musicList)) {
        const rid = id(song.rid || text(song.musicrid).replace(/^MUSIC_/, ''));
        const title = text(song.name), artist = text(song.artist);
        if (!rid || !title || matches.has(rid)) continue;
        const name = fold(title), performer = fold(artist);
        if (!terms.every(term => name.includes(term) || performer.includes(term))) continue;
        matches.set(rid, {
          provider:'kuwo', title, artist, duration:number(song.duration),
          url:'https://www.kuwo.cn/play_detail/' + rid,
        });
      }
    }
    const target = fold(query);
    const exact = song => fold(song.title) === target;
    return [...matches.values()].sort((a, b) => exact(b) - exact(a)).slice(0, limit);
  }

  async function appleSongs(term, signal) {
    const data = await get('https://itunes.apple.com/search', {country:'tw', entity:'song', limit, term}, signal);
    const items = [];
    for (const song of rows(data?.results)) {
      if (!id(song.trackId) || !text(song.trackName)) continue;
      let link;
      try { link = new URL(song.trackViewUrl); } catch { continue; }
      if (link.origin !== 'https://music.apple.com' || link.username || link.password ||
          !/^\/tw\/album\/(?:[^/]+\/)?\d+$/.test(link.pathname) || link.searchParams.get('i') !== id(song.trackId)) continue;
      items.push({
        provider:'apple', title:text(song.trackName), artist:text(song.artistName),
        duration:number(song.trackTimeMillis / 1000), url:link.origin + link.pathname + '?i=' + id(song.trackId),
      });
    }
    return items.slice(0, limit);
  }

  async function audiusLists(query, signal) {
    const data = await get('https://api.audius.co/v1/playlists/search', {query, limit}, signal);
    const items = [];
    const chinese = query.match(/\p{Script=Han}+/gu) || [];
    for (const p of rows(data?.data)) {
      const path = text(p.permalink);
      if (!/^[a-zA-Z0-9]{1,24}$/.test(text(p.id)) || !text(p.playlist_name) ||
          !/^\/[\w.-]+\/playlist\/[^/?#\\]+$/u.test(path)) continue;
      // Audius can return unrelated titles matching just one Chinese character.
      if (!chinese.every(word => p.playlist_name.includes(word) || text(p.user?.name).includes(word))) continue;
      const link = new URL(path, 'https://audius.co');
      if (link.origin !== 'https://audius.co' || !/^\/[\w.-]+\/playlist\/[^/]+$/.test(link.pathname)) continue;
      items.push({
        provider:'audius', title:text(p.playlist_name), artist:text(p.user?.name),
        count:number(p.track_count), url:link.href,
      });
    }
    return items.slice(0, limit);
  }

  async function search(query, kind, signal, onBatch) {
    const term = text(query), lists = kind === 'lists';
    if (!term || signal?.aborted) return;
    const providers = [kuwoSearch(term, lists, signal), lists ? audiusLists(term, signal) : appleSongs(term, signal)];
    await Promise.all(providers.map(async request => {
      const batch = await request;
      if (!signal?.aborted && batch.length) onBatch(batch);
    }));
  }

  window.AttunePlatforms = {links, search};
})();
