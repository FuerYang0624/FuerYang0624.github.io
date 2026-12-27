// Openverse indexes recordings. Verify each hit with the original collection
// before offering the browser any audio URL.
(() => {
  'use strict';
  const terms = {'巴赫':'Bach', '平均律':'Well-Tempered Clavier', '赋格':'fugue', '前奏曲':'prelude',
    '钢琴曲':'piano', '钢琴':'piano', '小提琴':'violin', '奏鸣曲':'sonata', '交响曲':'symphony',
    '贝多芬':'Beethoven', '莫扎特':'Mozart', '肖邦':'Chopin', '舒伯特':'Schubert', '勃拉姆斯':'Brahms'};
  const audio = typeof document === 'undefined' ? null : document.createElement('audio');
  const cache = new Map();
  let retryAfter = 0;

  async function metadata(url, params, signal) {
    const response = await fetch(url + '?' + new URLSearchParams(params), {
      signal, credentials:'omit', referrerPolicy:'no-referrer', redirect:'error',
    });
    if (response.status === 429) retryAfter = Date.now() + 60_000;
    if (!response.ok) throw Error('Catalogue HTTP ' + response.status);
    return response.json();
  }

  function verified(page, row) {
    const info = page.imageinfo?.[0], value = key => info?.extmetadata?.[key]?.value;
    const cats = (value('Categories') || '').split('|');
    if (!row || page.ns !== 6 || page.imagerepository !== 'local' || info?.mediatype !== 'AUDIO' ||
        value('License') !== 'cc0' || value('LicenseShortName') !== 'CC0' || !cats.includes('CC-Zero') ||
        !/^https?:\/\/creativecommons\.org\/publicdomain\/zero\/1\.0\/(?:deed\.\w+)?$/.test(value('LicenseUrl')) ||
        value('AttributionRequired') !== 'false' || value('Restrictions') ||
        !Number.isSafeInteger(info.size) || info.size !== row.filesize || info.size < 1024 || info.size > 210 * 1024 ** 2 ||
        !Number.isFinite(info.duration) || info.duration < 30 || info.duration > 3600) return;

    const clavier = cats.includes('Audio files of Open Well-Tempered Clavier, Book 1') &&
      info.user === 'Buxtehude' && /href="https?:\/\/welltemperedclavier\.org\/?"/.test(value('Credit')) &&
      value('Artist') === 'Composed by Johann Sebastian Bach, performed by Kimiko Ishizaka';
    if (!clavier && !(cats.includes('Musopen') && info.user === 'Morn')) return;
    const name = page.title.slice(5), format = name.split('.').pop().toUpperCase();
    const types = {OGG:['audio/ogg','application/ogg'], MP3:['audio/mpeg'], FLAC:['audio/flac','audio/x-flac']};
    if (!types[format]?.includes(info.mime) || (audio?.canPlayType && !audio.canPlayType(types[format][0]))) return;
    const file = new URL(info.url);
    file.search = file.hash = '';
    if (file.href !== row.url || file.origin !== 'https://upload.wikimedia.org' || file.username || file.password ||
        /[\\/\x00-\x1f]/.test(name) || !/^\/wikipedia\/commons\/([a-f0-9])\/\1[a-f0-9]\/[^/]+$/.test(file.pathname) ||
        decodeURIComponent(file.pathname.split('/').pop()).replaceAll('_',' ') !== name) return;
    const source = 'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(name.replaceAll(' ','_'));
    const title = name.replace(/\.\w+$/, '').replace(/^Kimiko Ishizaka - Bach - Well-Tempered Clavier, Book 1 - /, '');
    return {key:'commons:' + page.pageid, title, provider:'commons', source, src:file.href,
      artist:clavier ? 'J. S. Bach · Kimiko Ishizaka' : 'Musopen', duration:info.duration,
      downloads:[{url:file.href, format, bytes:info.size, quality:format === 'FLAC' ? 'lossless' : 'original'}]};
  }

  async function lookup(q, signal) {
    if (cache.has(q)) return cache.get(q);
    if (Date.now() < retryAfter) return [];
    const response = await metadata('https://api.openverse.org/v1/audio/',
      {q, source:'wikimedia_audio', license:'cc0', page_size:20}, signal);
    const hits = new Map();
    for (const row of response.results || []) {
      const id = /^https:\/\/commons\.wikimedia\.org\/w\/index\.php\?curid=(\d+)$/.exec(row.foreign_landing_url)?.[1];
      if (id && row.source === 'wikimedia_audio' && !row.mature && row.license === 'cc0' && row.license_version === '1.0')
        hits.set(Number(id), row);
    }
    if (!hits.size) return [];
    const data = await metadata('https://commons.wikimedia.org/w/api.php', {
      action:'query', origin:'*', format:'json', formatversion:2, pageids:[...hits.keys()].join('|'),
      prop:'imageinfo', iiprop:'url|user|size|mime|mediatype|extmetadata',
      iiextmetadatafilter:'Categories|License|LicenseShortName|LicenseUrl|Restrictions|AttributionRequired|Artist|Credit',
    }, signal);
    const tracks = [];
    for (const page of data.query?.pages || []) {
      try {
        const item = verified(page, hits.get(page.pageid));
        if (item) tracks.push(item);
      } catch { /* Ignore malformed metadata. */ }
    }
    tracks.sort((a,b) => a.title.localeCompare(b.title, 'en', {numeric:true}));
    if (cache.size >= 20) cache.delete(cache.keys().next().value);
    cache.set(q, tracks);
    return tracks;
  }

  async function search(input, kind, signal) {
    signal?.throwIfAborted?.();
    const label = String(input || '').trim().slice(0,120);
    const q = label.replace(new RegExp(Object.keys(terms).join('|'),'g'), key => ' ' + terms[key] + ' ')
      .trim().replace(/\s+/g,' ').toLowerCase();
    if (!q || /[\u3400-\u9fff]/.test(q)) return [];
    const controller = new AbortController(), abort = () => controller.abort();
    const timer = setTimeout(abort, 6500);
    signal?.addEventListener('abort', abort, {once:true});
    try {
      const tracks = await lookup(q, controller.signal);
      if (kind !== 'lists' || !tracks.length) return tracks;
      const name = label + ' · Openverse';
      return [{en:name, zh:name, key:'openverse:' + q, provider:'commons', artist:'Openverse', tracks}];
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }
  window.AttuneOpenverse = {search};
})();
