// Search the public Musopen catalogue rather than a general upload search.
// The category index is small and works when Commons' full-text search is busy.
(() => {
  'use strict';
  const api = 'https://commons.wikimedia.org/w/api.php';
  const composers = /\b(albinoni|bach|beethoven|borodin|brahms|byrd|chopin|clementi|corelli|debussy|dvorak|faure|grieg|handel|haydn|liszt|mahler|mendelssohn|mozart|mussorgsky|pachelbel|saint saens|scarlatti|schubert|schumann|scriabin|tchaikovsky|vivaldi)\b/i;
  const soft = /\b(adagio|andante|andantino|aria|largo|lento|nocturne|romance|serenade|siciliano)\b/;
  const fast = /\b(allegro|vivace|presto|scherzo|fortissimo)\b/;
  const fold = s => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();
  const audio = typeof document === 'undefined' ? null : document.createElement('audio');
  let directory, expires = 0;

  async function query(params, signal) {
    const qs = new URLSearchParams({action:'query', origin:'*', format:'json', formatversion:2, ...params});
    const response = await fetch(api + '?' + qs, {
      credentials:'omit', redirect:'error', referrerPolicy:'no-referrer', mode:'cors', cache:'no-store', signal,
    });
    if (!response.ok) throw new Error('Commons HTTP ' + response.status);
    const data = await response.json();
    if (data.error || !data.query) throw new Error('Commons lookup failed');
    return data;
  }

  async function index(signal) {
    if (directory && Date.now() < expires) return directory;
    const entries = [];
    let cursor = {};
    for (let page = 0; page < 3; page++) {
      const data = await query({
        list:'categorymembers', cmtype:'file', cmtitle:'Category:Musopen', cmlimit:500, ...cursor,
      }, signal);
      for (const file of data.query.categorymembers) {
        if (file.ns !== 6 || !Number.isSafeInteger(file.pageid) || file.pageid <= 0 ||
            !/^File:.+\.(ogg|flac|mp3)$/i.test(file.title)) continue;
        entries.push({id:file.pageid, title:file.title, text:fold(file.title.slice(5).replace(/\.\w+$/, ''))});
      }
      if (!data.continue?.cmcontinue) break;
      cursor = {cmcontinue:data.continue.cmcontinue, continue:'-||'};
    }
    expires = Date.now() + 15 * 60_000;
    directory = entries;
    return entries;
  }

  function publicRecording(meta) {
    const field = key => meta?.[key]?.value;
    const categories = new Set((field('Categories') || '').split('|'));
    if (!categories.has('Musopen') || field('Restrictions') || field('AttributionRequired') !== 'false') return false;
    // A work's age alone does not clear the recording. Check the dedication,
    // excluding region-only public domain markers and ordinary CC licences.
    if (field('License') === 'cc0' && field('LicenseShortName') === 'CC0') {
      return categories.has('CC-Zero') &&
        /^https?:\/\/creativecommons\.org\/publicdomain\/zero\/1\.0\/(?:deed\.\w+)?$/.test(field('LicenseUrl'));
    }
    return field('License') === 'pd' && field('LicenseShortName') === 'Public domain' &&
      field('Copyrighted') === 'False' && (categories.has('PD-author') || categories.has('CC-Zero'));
  }

  function song(page, entry) {
    const info = page?.imageinfo?.[0];
    if (!info || page.ns !== 6 || page.title !== entry.title || page.imagerepository !== 'local' ||
        info.mediatype !== 'AUDIO' || !publicRecording(info.extmetadata) ||
        !Number.isSafeInteger(info.size) || info.size < 1024 || info.size > 210 * 1024 ** 2 ||
        !Number.isFinite(info.duration) || info.duration < 30 || info.duration > 3600) return;
    const name = page.title.slice(5);
    const format = name.split('.').pop().toUpperCase();
    const types = {OGG:['audio/ogg','application/ogg'], FLAC:['audio/flac','audio/x-flac'], MP3:['audio/mpeg']};
    if (!types[format]?.includes(info.mime) || (audio?.canPlayType && !audio.canPlayType(types[format][0]))) return;
    const stem = name.replace(/\.\w+$/, '');
    const composer = fold(stem + ' ' + info.extmetadata.Categories.value).match(composers)?.[1];
    if (!composer) return;
    const artist = composer[0].toUpperCase() + composer.slice(1);
    const file = new URL(info.url), link = new URL(info.descriptionurl);
    if (file.origin !== 'https://upload.wikimedia.org' || link.origin !== 'https://commons.wikimedia.org' ||
        file.username || file.password || link.username || link.password || /[\\/\x00-\x1f]/.test(name) ||
        !/^\/wikipedia\/commons\/([a-f0-9])\/\1[a-f0-9]\/[^/]+$/.test(file.pathname) ||
        decodeURIComponent(file.pathname.split('/').pop()).replaceAll('_', ' ') !== name ||
        decodeURIComponent(link.pathname).replaceAll('_', ' ') !== '/wiki/' + page.title) return;
    file.search = file.hash = link.search = link.hash = '';
    const quality = format === 'FLAC' ? 'lossless' : 'original';
    return {
      key:'commons:' + page.pageid, title:stem, artist, provider:'commons', src:file.href, source:link.href,
      duration:info.duration, downloads:[{url:file.href, format, bytes:info.size, quality}],
    };
  }

  async function lookup(text, signal) {
    signal?.throwIfAborted?.();
    const terms = fold(String(text || '').slice(0, 120));
    if (!terms) return [];
    const gentle = /^(easy listening|light music|relaxing|gentle|calm|classical|instrumental|ambient|study|focus)( music)?$/.test(terms);
    const groups = terms.split(' or ').map(group => group.split(' '));
    const files = (await index(signal)).filter(file => gentle
      ? soft.test(file.text) && !fast.test(file.text)
      : groups.some(group => group.every(word => file.text.includes(word))));
    if (!files.length) return [];
    const chosen = files.slice(0, 50);
    const data = await query({
      pageids:chosen.map(file => file.id).join('|'), prop:'imageinfo', iiprop:'url|size|mime|mediatype|extmetadata',
      iiextmetadatafilter:'Categories|License|LicenseShortName|LicenseUrl|Copyrighted|Restrictions|AttributionRequired',
    }, signal);
    const pages = new Map(data.query.pages.map(page => [page.pageid, page]));
    const unique = new Map();
    for (const entry of chosen) {
      try {
        const item = song(pages.get(entry.id), entry);
        if (item && !unique.has(entry.text)) unique.set(entry.text, item);
      } catch { /* Skip malformed records without losing other search results. */ }
    }
    return [...unique.values()];
  }
  async function search(text, signal) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const controller = new AbortController();
    const abort = () => controller.abort();
    const timeout = setTimeout(abort, 8500);
    signal?.addEventListener('abort', abort, {once:true});
    try { return await lookup(text, controller.signal); }
    finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
    }
  }
  window.AttuneCommons = {search};
})();
