// Search complete, reusable recordings. Search hits are not playable until the
// album metadata, licence, audio files and download variants have been checked.
(() => {
  'use strict';
  const host = 'https://archive.org';
  const cc0 = /^https?:\/\/creativecommons\.org\/publicdomain\/zero\/1\.0\/?$/i;
  const publicDomain = /^https?:\/\/creativecommons\.org\/publicdomain\/mark\/1\.0\/?$/i;
  const music = 'creator:"Eyesee" AND subject:"Instrumental" AND subject:"Relaxation" AND licenseurl:(*publicdomain*zero*)';
  // Restrict fallback repertoire to recordings with a known provenance. A
  // licence field on an arbitrary user upload is not sufficient.
  const albums = {
    MusopenCollectionAsFlac:['Musopen', 'Classical · Orchestra and chamber music', '古典 · 管弦与室内乐'],
    OpenGoldbergVariations:['Kimiko Ishizaka', 'Bach · Goldberg Variations', '巴赫 · 哥德堡变奏曲'],
    'Ondrosik-Free-music-catalog':['Ondrosik', 'Ondrosik · Instrumentals', 'Ondrosik · 器乐小品'],
    RobertschumannOp15no01:['Antonio11', 'Schumann · Scenes from Childhood', '舒曼 · 童年情景'],
    Antonio11BeethovenSonatas:['Antonio11', 'Beethoven · Piano sonatas', '贝多芬 · 钢琴奏鸣曲'],
    EdvardGriegOp40:['Antonio11', 'Grieg · Holberg Suite', '格里格 · 霍尔堡组曲'],
  };
  const names = new Map(Object.entries({
    'Nature Album':'自然之声', 'Indian Summer':'秋日暖阳', 'Peacemaker':'静谧时光',
    'Aura of Light':'光晕', 'Kashmir Castle':'克什米尔城堡', 'Radiance':'流光',
    'Cosmos':'星海', 'Pilgrimage':'远行', "Heart's Vision":'心之所见',
  }));
  const words = {
    '贝多芬':'beethoven', '舒伯特':'schubert', '舒曼':'schumann', '巴赫':'bach',
    '肖邦':'chopin', '莫扎特':'mozart', '格里格':'grieg', '德彪西':'debussy',
    '柴可夫斯基':'tchaikovsky', '勃拉姆斯':'brahms', '海顿':'haydn', '维瓦尔第':'vivaldi',
    '钢琴曲':'piano', '钢琴':'piano', '小提琴':'violin', '大提琴':'cello', '吉他':'guitar',
    '交响曲':'symphony', '四重奏':'quartet', '奏鸣曲':'sonata', '夜曲':'nocturne',
    '圆舞曲':'waltz', '前奏曲':'prelude', '月光':'moonlight', '古典音乐':'classical',
    '古典':'classical', '晨景':'morning', '大海':'ocean', '海洋':'ocean', '星空':'cosmos',
    '海浪':'wave', '自然':'nature', '梦幻曲':'traumerei', '清晨':'morning', '行板':'andante', '柔板':'adagio',
  };
  const easy = /^(?:高品质|高质量|精选)?(?:轻音乐|纯音乐|舒缓|放松|学习|阅读|冥想|助眠|治愈|新世纪|relaxation|relaxing|instrumental|meditation|ambient|new age|easy listening|study|focus)(?:歌单|音乐)?$/i;
  const text = s => typeof s === 'string' ? s.trim().slice(0, 220) : '';
  const fold = s => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const memo = new Map();
  const allowed = id => typeof id === 'string' && /^[a-zA-Z0-9][\w.-]{0,119}$/.test(id);
  function check(signal) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  }

  async function request(path, signal, timeout = 7000) {
    check(signal);
    const controller = new AbortController();
    const stop = () => controller.abort();
    const timer = setTimeout(stop, timeout);
    signal?.addEventListener('abort', stop, {once:true});
    try {
      const response = await fetch(host + path, {
        credentials:'omit', referrerPolicy:'no-referrer', redirect:'error', cache:'no-store',
        signal:controller.signal,
      });
      if (!response.ok) throw new Error('Archive HTTP ' + response.status);
      return await response.json();
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
    }
  }

  function duration(s) {
    const parts = String(s).split(':');
    if (parts.length > 3 || parts.some(n => !/^\d+(\.\d+)?$/.test(n))) return 0;
    return parts.reduce((total, n) => total * 60 + Number(n), 0);
  }

  function album(data, id) {
    const m = data?.metadata;
    if (!allowed(id) || m?.identifier !== id || m.mediatype !== 'audio' ||
        m['access-restricted-item'] === 'true' || !Array.isArray(data.files)) return null;
    const known = Object.hasOwn(albums, id);
    const verified = id === 'MusopenCollectionAsFlac' ? publicDomain : cc0;
    if (!verified.test(m.licenseurl)) return null;
    if (!known && (fold(text(m.creator)) !== 'eyesee' || !/instrumental/i.test(m.subject))) return null;
    const [artist, en, zh] = known ? albums[id] : ['EyeSee', text(m.title), names.get(text(m.title)) || text(m.title)];
    if (!en) return null;
    const source = host + '/details/' + id;
    // Use the archive's advertised storage host for this exact item. Keep
    // the canonical URL as a second route if that server is slow or offline.
    const mirror = typeof data.server === 'string' && /^(dn|ia)\d+\.[a-z]{2}\.archive\.org$/.test(data.server)
      && typeof data.dir === 'string' && /^\/\d+\/items\//.test(data.dir) && data.dir.split('/').length === 4
      && data.dir.endsWith('/' + id) ? 'https://' + data.server + data.dir + '/' : '';
    const entries = new Map();
    for (const f of data.files) {
      if (!f || f.private || !Number.isSafeInteger(+f.size) || +f.size < 1 || +f.size > 210 * 1024 ** 2) continue;
      if (typeof f.name !== 'string' || f.name.length > 460 ||
          f.name.split('/').some(part => !part || /^[a-z][a-z0-9+.-]*:|[?#]/i.test(part) || /^\.{1,2}$|[\\\x00-\x1f\x7f]/.test(part))) continue;
      entries.set(f.name, f);
    }
    const tracks = [];
    for (const [name, file] of entries) {
      if (!/\.mp3$/i.test(name) || !/mp3/i.test(file.format)) continue;
      if (!known && (!/^CC0 1\.0$/i.test(file.license) || fold(text(file.creator)) !== 'eyesee')) continue;
      const length = duration(file.length);
      if (length < 20 || length > 3600) continue;
      const kbps = Math.round(+file.bitrate || +file.size * 8 / length / 1000);
      if (kbps < 96 || kbps > 340) continue;
      const variants = [];
      for (const [ext, quality] of [['mp3', 'original'], ['flac', 'lossless'], ['ogg', 'compact']]) {
        const key = name.slice(0, -3) + ext;
        const version = entries.get(key);
        if (!version || (ext === 'flac' && !/flac/i.test(version.format)) ||
            (ext === 'ogg' && !/ogg/i.test(version.format))) continue;
        const path = key.split('/').map(encodeURIComponent).join('/');
        const url = host + '/download/' + id + '/' + path;
        variants.push({url, mirror:mirror && mirror + path, format:ext.toUpperCase(), bytes:+version.size, quality,
          ...(ext === 'mp3' ? {kbps} : {})});
      }
      if (variants[0]?.format !== 'MP3') continue;
      let title = text(file.title) || name.split('/').pop().replace(/\.*\.mp3$/i,'');
      let performer = text(file.creator) || artist;
      if (id === 'MusopenCollectionAsFlac') {
        title = title.replace('AntonÃ­n DvoÅ™Ã¡k', 'Antonín Dvořák');
        const [composer, ...parts] = title.split(' - ');
        if (parts.length) {
          performer = composer;
          title = parts.filter(p => !/^\d+$/.test(p)).join(' · ');
        }
      } else if (id === 'OpenGoldbergVariations') {
        title = title.replace(/^.*\(Piano\) - \d+ /, '');
      }
      if (id === 'Antonio11BeethovenSonatas') {
        title = title.replace(/^LudwigVanBeethovenOp27N2M([1-3])$/, 'Moonlight Sonata · Op. 27 No. 2 · $1')
          .replace(/^LudwigVanBeethovenOp57M/, 'Appassionata · Op. 57 · ');
      }
      if (id === 'RobertschumannOp15no01') {
        title = title.replace(/^RobertSchumannOp15N07$/, 'Träumerei · Op. 15 No. 7')
          .replace(/^RobertSchumannOp15N/, 'Kinderszenen · Op. 15 No. ');
      }
      if (!title) continue;
      const src = variants[0].url;
      const image = entries.get(name.slice(0, -3) + 'png');
      const waveform = image?.format === 'PNG' && +image.size <= 256000
        ? (variants[0].mirror || src).slice(0, -3) + 'png' : '';
      tracks.push({key:src, title, artist:performer, album:en, provider:'archive', source, src, waveform,
        order:parseInt(file.track, 10) || 0, duration:length, kbps, downloads:variants,
        cover:['mountains','waters','moon'][tracks.length % 3]});
    }
    tracks.sort((a,b) => a.order - b.order);
    return tracks.length ? {key:id, provider:'archive', source, artist, en, zh, tracks} : null;
  }

  function calm(list) {
    const tracks = list.tracks.filter(s => {
      if (s.duration < 180 || s.duration > 720 || s.kbps < 145) return false;
      if (list.key === 'MusopenCollectionAsFlac') return /\baria\b|adagio|andante|nocturne|morning|lento|largo/i.test(s.title)
        && !/allegro|vivace|finale|da capo/i.test(s.title);
      if (list.key === 'OpenGoldbergVariations') return /aria|variatio (13|15|21|25)\b/i.test(s.title);
      if (list.key === 'Ondrosik-Free-music-catalog') return /peaceful|confession|waves|falling stars|swaying|between the lines|sweet home|sleep|memories/i.test(s.title);
      return list.artist === 'EyeSee';
    });
    if (tracks.length < 3) return null;
    return {...list, tracks, key:list.key + ':calm', zh:list.zh + ' · 轻音乐', en:list.en + ' · Easy listening'};
  }

  async function getAlbum(id, signal) {
    check(signal);
    const cached = memo.get(id);
    if (cached && Date.now() - cached.time < 300000) return cached.list;
    const list = album(await request('/metadata/' + id, signal), id);
    check(signal);
    if (list) memo.set(id, {list, time:Date.now()});
    return list;
  }

  async function discover(soft, signal) {
    const ids = Object.keys(albums).slice(0, soft ? 3 : undefined);
    const q = 'mediatype:audio AND ((' + music + ') OR identifier:(' + ids.join(' OR ') + '))';
    const params = new URLSearchParams({q, 'fl[]':'identifier,title,downloads,creator', 'sort[]':'downloads desc', rows:32, output:'json'});
    const body = await request('/advancedsearch.php?' + params, signal);
    if (!Array.isArray(body?.response?.docs)) throw new Error('Search unavailable');
    return [...new Set(body.response.docs.map(d => d?.identifier).filter(allowed))];
  }

  // Fetch a few album manifests at a time. Audio is requested only by the
  // media element or after the listener explicitly chooses Download.
  async function lists(soft, signal, opening) {
    const ids = await discover(soft, signal);
    check(signal);
    if (opening) {
      // Prefer a complete relaxation album. Change albums between visits.
      const shuffle = values => {
        for (let i = values.length - 1; i > 0; --i) {
          const j = Math.floor(Math.random() * (i + 1));
          [values[i], values[j]] = [values[j], values[i]];
        }
        return values;
      };
      const ranked = shuffle(ids.filter(id => !Object.hasOwn(albums, id)))
        .concat(shuffle(ids.filter(id => Object.hasOwn(albums, id))));
      const previous = ranked.findIndex(id => id + ':calm' === opening.previous);
      if (previous >= 0) ranked.push(...ranked.splice(previous, 1));
      for (const id of ranked.slice(0, 4)) {
        try {
          const entry = await getAlbum(id, signal);
          const choice = entry && calm(entry);
          if (choice) return [choice];
        } catch { check(signal); }
      }
      return [];
    }
    const matches = [];
    let responded = false;
    for (let i = 0; i < ids.length; i += 5) {
      const batch = await Promise.allSettled(ids.slice(i, i+5).map(id => getAlbum(id, signal)));
      check(signal);
      for (const item of batch) {
        if (item.status !== 'fulfilled') continue;
        responded = true;
        const entry = item.value && (soft ? calm(item.value) : item.value);
        if (entry) matches.push(entry);
      }
    }
    if (ids.length && !responded) throw new Error('Catalog unavailable');
    return matches;
  }

  async function search(input, kind, signal, opening = null) {
    check(signal);
    const term = text(input);
    if (!term) return [];
    if (!['songs','lists'].includes(kind)) throw new TypeError('Invalid search kind');
    const soft = easy.test(term);
    const query = fold(term.replace(new RegExp(Object.keys(words).join('|'), 'g'), w => ' ' + words[w] + ' ').trim());
    const tokens = query.split(/\s+/);
    const sources = [lists(soft, signal, opening)];
    if (!soft && window.AttuneCommons) sources.push(window.AttuneCommons.search(query, signal));
    const result = await Promise.allSettled(sources);
    check(signal);
    // If the archive search itself is unavailable, still make a live query.
    // Never replace the opening programme with a built-in playlist.
    if (soft && !result[0].value?.length && window.AttuneCommons) {
      const songs = await window.AttuneCommons.search('easy listening', signal);
      check(signal);
      const pool = songs.filter(track => track.duration >= 180 && track.duration <= 720 &&
        (track.downloads[0].format === 'FLAC' || track.downloads[0].bytes * 8 / track.duration >= 145000));
      if (pool.length >= 3) {
        const offset = Math.floor(Math.random() * pool.length);
        const tracks = pool.slice(offset).concat(pool.slice(0, offset)).slice(0, 10);
        if (kind === 'songs') return tracks;
        return [{en:'Musopen · Easy listening', zh:'Musopen · 轻音乐', key:tracks[0].key,
          provider:'commons', artist:'Musopen', tracks}];
      }
    }
    if (result.every(r => r.status === 'rejected')) throw result[0].reason;
    const output = [];
    const records = result[0].value || [];
    if (soft) records.sort((a, b) => Number(b.artist === 'EyeSee') - Number(a.artist === 'EyeSee'));
    for (const entry of records) {
      const matches = entry.tracks.filter(song => {
        if (soft) return true;
        const piano = /Goldberg|Sonata|Schumann/i.test(entry.en + song.title) ? 'piano' : '';
        const terms = fold([entry.zh, entry.en, entry.artist, song.title, song.artist, piano].join(' '));
        return tokens.every(token => terms.includes(token));
      });
      if (matches.length) {
        if (kind === 'songs') output.push(...matches);
        else output.push({...entry, tracks:matches});
      }
    }
    const commons = result[1]?.value || [];
    if (commons.length && kind === 'lists') {
      output.push({en:term + ' · Musopen', zh:term + ' · Musopen', provider:'commons', tracks:commons});
    } else output.push(...commons);
    return output;
  }
  window.AttuneOnline = {search};
})();
