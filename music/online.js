// Metadata only. These functions run on a search or playlist selection, never at startup.
// https://performance-partners.apple.com/search-api • https://docs.audius.co/api/
(() => {
  'use strict';

  const apple = 'https://itunes.apple.com';
  const audius = 'https://api.audius.co/v1/playlists';
  const text = value => typeof value === 'string' ? value.trim() : '';
  const number = value => Number.isFinite(value) && value > 0 ? value : 0;
  const appleID = value => (typeof value === 'string' || typeof value === 'number') &&
    /^[1-9][0-9]{0,14}$/.test(value);
  const audiusID = value => typeof value === 'string' && /^[a-zA-Z0-9]{1,24}$/.test(value);

  async function request(endpoint, params, field, signal) {
    if (signal?.aborted) throw new DOMException('Request cancelled', 'AbortError');
    const controller = new AbortController();
    const cancel = () => controller.abort();
    signal?.addEventListener('abort', cancel, {once:true});
    const timer = setTimeout(cancel, 8000);
    try {
      const response = await fetch(endpoint + '?' + new URLSearchParams(params), {
        credentials:'omit', referrer:'', referrerPolicy:'no-referrer', redirect:'error',
        cache:'no-store', mode:'cors', signal:controller.signal,
      });
      if (!response.ok) throw new Error('Catalog HTTP ' + response.status);
      const rows = (await response.json())?.[field];
      if (!Array.isArray(rows)) throw new Error('Unexpected catalog data');
      return rows;
    } catch (error) {
      if (controller.signal.aborted && !signal?.aborted) throw new Error('Catalog timed out');
      throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
    }
  }

  // Construct Apple web links from IDs. Never forward arbitrary URLs or raw API objects.
  function appleSong(row) {
    const id = row?.trackId;
    const title = text(row?.trackName);
    if (!appleID(id) || !title || (row.kind && row.kind !== 'song')) return null;
    const page = appleID(row.collectionId) ? 'album/' + row.collectionId + '?i=' + id : 'song/' + id;
    return {
      key:'itunes:' + id, provider:'itunes', title, artist:text(row.artistName),
      album:text(row.collectionName), duration:number(row.trackTimeMillis) / 1000,
      source:'https://music.apple.com/tw/' + page,
    };
  }

  function appleAlbum(row) {
    const id = row?.collectionId;
    const name = text(row?.collectionName);
    if (!appleID(id) || !name || (row.collectionType && row.collectionType !== 'Album')) return null;
    return {
      key:'itunes:' + id, provider:'itunes', name, artist:text(row.artistName),
      count:number(row.trackCount), source:'https://music.apple.com/tw/album/' + id,
    };
  }

  function audiusItem(row, isList) {
    const id = row?.id;
    const name = text(isList ? row?.playlist_name : row?.title);
    const path = text(row?.permalink);
    if (!audiusID(id) || !name || !/^\/[\w.-]+\/(?:(?:playlist|album)\/)?[^/\\?#\u0000-\u001f]+$/.test(path)) return null;
    const page = new URL('https://audius.co' + path);
    if (page.origin !== 'https://audius.co' || page.pathname.split('/').length !== path.split('/').length ||
        page.pathname.endsWith('/') || /\.(mp3|m4a|aac|wav|ogg|flac|opus|m3u8?)$/i.test(page.pathname)) return null;
    const base = {
      key:'audius:' + id, provider:'audius', artist:text(row.user?.name) || text(row.user?.handle),
      source:page.href,
    };
    if (isList) return {...base, name, count:number(row.track_count)};
    return {...base, title:name, album:text(row.album_name), duration:number(row.duration)};
  }

  function unique(rows) {
    const items = new Map();
    for (const item of rows) if (item && !items.has(item.key)) items.set(item.key, item);
    return [...items.values()];
  }

  async function search(query, kind, signal) {
    const term = text(query);
    if (!term) return [];
    if (kind !== 'songs' && kind !== 'lists') throw new TypeError('Invalid search kind');
    const entity = kind === 'songs' ? 'song' : 'album';
    const catalog = request(apple + '/search', {country:'tw', entity, limit:16, term}, 'results', signal);
    if (kind === 'songs') return unique((await catalog).slice(0, 16).map(appleSong));

    // One catalog may be blocked or unavailable. Keep results from the other.
    const [albums, playlists] = await Promise.allSettled([
      catalog, request(audius + '/search', {query:term, limit:10}, 'data', signal),
    ]);
    if (signal?.aborted) throw new DOMException('Search cancelled', 'AbortError');
    if (albums.status === 'rejected' && playlists.status === 'rejected') throw albums.reason;
    const rows = [];
    for (let i = 0; i < 16; i++) {
      if (i < 10) rows.push(audiusItem(playlists.value?.[i], true));
      rows.push(appleAlbum(albums.value?.[i]));
    }
    return unique(rows);
  }

  async function expand(list, signal) {
    const [provider, id, extra] = text(list?.key).split(':');
    if (provider !== list?.provider || extra !== undefined) throw new TypeError('Invalid list');
    if (provider === 'itunes' && appleID(id)) {
      const rows = await request(apple + '/lookup', {id, country:'tw', entity:'song', limit:200}, 'results', signal);
      // Lookup includes the album header as the first row.
      return unique(rows.filter(row => String(row?.collectionId) === id).map(appleSong)).slice(0, 200);
    }
    if (provider === 'audius' && audiusID(id)) {
      const songs = [];
      for (let offset = 0; offset < 300; offset += 100) {
        const rows = await request(audius + '/' + id + '/tracks', {limit:100, offset}, 'data', signal);
        for (const row of rows.slice(0, 100)) songs.push(audiusItem(row, false));
        if (rows.length < 100 || (number(list.count) && offset + 100 >= list.count)) break;
      }
      return unique(songs);
    }
    throw new TypeError('Invalid list identifier');
  }

  window.AttuneOnline = {search, expand};
})();
