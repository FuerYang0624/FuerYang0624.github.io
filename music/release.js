// The HTML links follow GitHub's latest release even if the API is unavailable.
(() => {
  'use strict';
  const repo = 'FuerYang0624/Attune';
  const releases = 'https://github.com/' + repo + '/releases';
  const api = 'https://api.github.com/repos/' + repo + '/releases/latest';
  const version = document.getElementById('release-version');
  if (!version) return;
  const platforms = [
    ['mac', 'Attune-macOS-arm64.dmg', ['application/x-apple-diskimage']],
    ['windows', 'Attune-Windows-x64.exe', ['application/x-msdownload', 'application/x-msdos-program',
      'application/vnd.microsoft.portable-executable', 'application/x-dosexec']],
    ['android', 'Attune-Android.apk', ['application/vnd.android.package-archive', 'application/zip']],
    ['linux', 'Attune-Linux-x86_64.tar.gz', ['application/gzip', 'application/x-gzip']],
  ].map(([id, name, types]) => {
    const link = document.querySelector('#downloads .platforms a.' + id);
    return {name, types, link, title:link.title};
  });
  let release = null;
  let nextCheck = 0;
  let checking = false;

  // Never use fields from an arbitrary repository or allow the updater ZIP as an installer.
  function stable(data) {
    const tag = data?.tag_name;
    return typeof tag === 'string' && /^v\d{1,5}\.\d{1,2}\.\d{1,2}$/.test(tag) &&
      data.draft === false && data.prerelease === false && Array.isArray(data.assets) &&
      data.html_url === releases + '/tag/' + tag;
  }

  function render() {
    const zh = document.documentElement.lang.startsWith('zh');
    const caption = zh ? '最新版本' : 'Latest release';
    version.textContent = release?.tag_name || caption;
    version.parentElement.title = release ? caption + ' · ' + release.tag_name : caption;
    for (const {name, types, link, title} of platforms) {
      link.title = title;
      link.href = releases + '/latest/download/' + name;
      if (!release) continue;
      const expected = releases + '/download/' + release.tag_name + '/' + name;
      const matches = release.assets.filter(item => item?.name === name);
      const asset = matches[0];
      if (matches.length !== 1 || asset.state !== 'uploaded' || asset.browser_download_url !== expected ||
          !Number.isSafeInteger(asset.size) || asset.size <= 0 ||
          !['application/octet-stream', ...types].includes(asset.content_type)) {
        // An incomplete release may temporarily lack a package. Avoid a dead or stale link.
        link.href = releases + '/latest';
        link.title = zh ? '前往 GitHub 查看可用安装包' : 'See available installers on GitHub';
      }
    }
  }

  async function refresh() {
    if (document.hidden || checking || Date.now() < nextCheck) return;
    checking = true;
    nextCheck = Date.now() + 5 * 60_000;
    release = null;
    render();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const response = await fetch(api, {
        headers:{Accept:'application/vnd.github+json'}, signal:controller.signal,
        credentials:'omit', referrerPolicy:'no-referrer', redirect:'error', cache:'no-store',
      });
      if (!response.ok) {
        if (response.headers.get('x-ratelimit-remaining') === '0') {
          const reset = Number(response.headers.get('x-ratelimit-reset')) * 1000;
          if (Number.isFinite(reset)) nextCheck = Math.max(reset, nextCheck);
        }
        return;
      }
      const data = await response.json();
      if (stable(data)) {
        release = data;
        render();
      }
    } catch { /* Direct /latest/download/ links stay usable without the API. */ }
    finally {
      clearTimeout(timer);
      checking = false;
    }
  }

  new MutationObserver(render).observe(document.documentElement, {attributes:true, attributeFilter:['lang']});
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('pageshow', refresh);
  setInterval(refresh, 5 * 60_000);
  render();
  refresh();
})();
