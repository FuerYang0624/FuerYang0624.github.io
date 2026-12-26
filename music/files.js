// Local importer. Playlist paths are lookup keys only, never network addresses.
(() => {
  'use strict';

  const clean = value => typeof value === 'string' ? value.trim() : '';
  const fold = value => clean(value).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');
  const stem = name => name.replace(/\.[^.]+$/, '').trim() || name;
  const folder = file => (file.webkitRelativePath || '').split('/').slice(0, -1).join('/');
  const audio = /\.(?:mp3|m4a|m4b|flac|wav|ogg|aac|opus|oga|aiff?|webm|caf|alac)$/i;

  const fileKey = file => JSON.stringify([
    (file.webkitRelativePath || file.name).normalize('NFC'), file.size, file.lastModified,
  ]);

  function labels(name) {
    const parts = name.trim().split(/\s+[-–—]\s+/);
    const artist = parts.length > 1 ? parts.shift() : '';
    return {artist, title:parts.join(' - ')};
  }

  // Attune downloads can use either "Artist - Title" or "Title - Artist".
  function identity(track) {
    const title = fold(track?.title);
    return title && JSON.stringify([title, fold(track.artist)].sort());
  }

  function match(track, songs) {
    const key = identity(track);
    if (!key) return null;
    let found = null;
    for (const song of songs) {
      if (identity(song) !== key) continue;
      if (found && found !== song) return null;
      found = song;
    }
    return found;
  }

  // Build an index once per import so large backups do not rescan the library.
  // A null value records ambiguity, e.g. two albums with the same recording.
  function indexBy(songs, keyOf) {
    const index = new Map();
    for (const song of songs) {
      const key = keyOf(song);
      if (key) index.set(key, index.has(key) && index.get(key) !== song ? null : song);
    }
    return index;
  }

  function pathKey(path) {
    const parts = [];
    for (const part of fold(path).split('/')) {
      if (part === '..') parts.pop();
      else if (part && part !== '.') parts.push(part);
    }
    return parts.join('/');
  }

  function lookup(songs) {
    const tags = indexBy(songs, identity);
    const names = indexBy(songs, song => fold(song.file.name));
    const paths = indexBy(songs, song => pathKey(song.file.webkitRelativePath));
    const byTags = fields => tags.get(identity(fields));

    function byPath(line, dir, hint) {
      let path = line.replace(/\\/g, '/');
      if (/^file:\/\/\//i.test(path)) path = path.slice(7);
      if (/^\/\//.test(path) || (/^[a-z][\w+.-]*:/i.test(path) && !/^[a-z]:\//i.test(path))) return null;
      try { path = decodeURIComponent(path); } catch { /* Literal percent sign in a filename. */ }
      if (dir && !path.startsWith('/')) {
        const relative = pathKey(dir + '/' + path);
        if (paths.has(relative)) return paths.get(relative);
      }
      const direct = pathKey(path);
      if (paths.has(direct)) return paths.get(direct);
      const name = path.split('/').pop();
      if (names.has(fold(name))) return names.get(fold(name));
      return byTags(labels(stem(name))) || (hint && byTags(labels(hint)));
    }
    return {byTags, byPath};
  }

  async function read(files, existing = []) {
    const songs = [], lists = [], playlists = [];
    let duplicates = 0, unmatched = 0;
    const seen = new Set(existing.map(song => song.key));
    const folders = new Map();
    for (const file of files) {
      const path = file.webkitRelativePath || file.name;
      if (!file.size || path.split('/').some(part => part.startsWith('.'))) continue;
      // A folder may contain unrelated JSON. Only auto-detect playlist backups.
      if (/\.m3u8?$/i.test(file.name) ||
          (/\.json$/i.test(file.name) && (!file.webkitRelativePath || /playlist|歌单/i.test(file.name)))) {
        playlists.push(file);
        continue;
      }
      if (!audio.test(file.name) && !/^audio\/(?:mpeg|mp4|aac|flac|ogg|opus|wav|webm)$/i.test(file.type)) continue;
      const key = fileKey(file);
      if (seen.has(key)) { duplicates++; continue; }
      seen.add(key);
      const song = {key, ...labels(stem(file.name)), file};
      songs.push(song);
      const dir = folder(file);
      if (dir) {
        if (!folders.has(dir)) folders.set(dir, []);
        folders.get(dir).push(song);
      }
    }

    const leaves = new Map();
    for (const dir of folders.keys()) {
      const leaf = dir.split('/').pop();
      leaves.set(leaf, (leaves.get(leaf) || 0) + 1);
    }
    for (const [dir, tracks] of folders) {
      const leaf = dir.split('/').pop();
      lists.push({name:leaves.get(leaf) === 1 ? leaf : dir, tracks});
    }
    if (!playlists.length) return {songs, lists, unmatched, duplicates};

    const {byTags, byPath} = lookup([...existing, ...songs].filter(song => song.file));
    function append(name, entries) {
      const tracks = new Set();
      for (const song of entries) {
        if (!song) unmatched++;
        else tracks.add(song);
      }
      if (tracks.size) lists.push({name, tracks:[...tracks]});
    }

    for (const file of playlists) {
      // Bound parsing work and read one text file at a time, never audio bytes.
      if (file.size > 16 * 1024 * 1024) { unmatched++; continue; }
      try {
        const text = (await file.text()).replace(/^\uFEFF/, '');
        let name = stem(file.name);
        if (/\.json$/i.test(file.name)) {
          const data = JSON.parse(text);
          if (!Array.isArray(data?.playlists)) { unmatched++; continue; }
          for (const list of data.playlists) {
            if (!Array.isArray(list?.tracks)) continue;
            append(clean(list.name) || name, list.tracks.map(track => byTags({
              title:track?.song_name ?? track?.title, artist:track?.singers ?? track?.artist,
            })));
          }
        } else {
          const entries = [];
          let hint = '';
          for (const raw of text.split(/\r\n?|\n/)) {
            const line = raw.trim();
            if (!line) continue;
            if (/^#PLAYLIST:/i.test(line)) name = line.slice(10).trim() || name;
            if (/^#EXTINF:[^,]*,/i.test(line)) hint = line.slice(line.indexOf(',') + 1).trim();
            if (line.startsWith('#')) continue;
            entries.push(byPath(line, folder(file), hint));
            hint = '';
          }
          append(name, entries);
        }
      } catch { unmatched++; } // Unreadable playlist, keep the rest of the selection.
    }
    return {songs, lists, unmatched, duplicates};
  }

  window.AttuneFiles = {read, match, fileKey};
})();
