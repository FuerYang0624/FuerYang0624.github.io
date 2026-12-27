"""Regenerate the static site and a clean upload archive. Python 3.9+, no packages."""
import argparse
import calendar
import hashlib
import json
import re
from datetime import date, datetime, timedelta
from html import escape
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

ROOT = Path(__file__).resolve().parent
NEW_TAB = 'target="_blank" rel="noopener noreferrer"'
HOME_URL = 'https://fueryang0624.github.io/'
RECORD_MINUTES = 49
try:
    data = json.loads((ROOT / 'content.json').read_text(encoding='utf-8'))
except json.JSONDecodeError as error:
    raise SystemExit(f'请检查 content.json 第 {error.lineno} 行，第 {error.colno} 列附近的标点。{error.msg}')
files = {'.nojekyll', 'assets/css/styles.css', 'assets/js/main.js', 'assets/js/theme.js', 'assets/js/flight.js',
         'assets/images/range.webp', 'assets/images/mark.svg', 'assets/images/fuer-yang.webp',
         'assets/images/sustech.svg', 'assets/images/contours.svg'}
for family in ('inter', 'source-serif-4'):
    files.update('assets/fonts/' + family + suffix for suffix in ('.woff2', '-LICENSE.txt'))


# Committed snapshot for GitHub Pages. Only explicit local sync reads the sibling repo.
MUSIC = (
    'index.html', 'player.css', 'player.js', 'tracks.js', 'attune.png',
    'library.css', 'library.js', 'files.js', 'online.js', 'commons.js', 'openverse.js', 'platforms.js', 'client.js', 'classics.js',
    'mountains.svg', 'waters.svg', 'moon.svg',
    'mountains.mp3', 'waters.mp3', 'moon.mp3',
    'release.js', 'deck.css', 'deck.js', 'downloads.css', 'downloads.js', 'listening.js',
    'nocturne-128.mp3', 'nocturne-320.mp3', 'waltz-128.mp3', 'waltz-320.mp3',
    'largo-128.mp3', 'largo-320.mp3', 'autumn-128.mp3', 'autumn-320.mp3',
    'dusk-128.mp3', 'dusk-320.mp3',
    'nocturne.m4a', 'waltz.m4a', 'largo.m4a', 'autumn.m4a', 'dusk.m4a',
)


def include_music(sync=False):
    destination = ROOT / 'music'
    if sync:
        source = ROOT.parent / 'Attune' / 'web-player'
        resources = {}
        for name in MUSIC:
            path = source / name
            if path.resolve() != path or not path.is_file() or not path.stat().st_size:
                raise ValueError('请检查知音网页版源码 ' + str(path))
            resources[name] = path.read_bytes()
        if destination.is_symlink():
            raise ValueError('music 目录不能是符号链接')
        destination.mkdir(exist_ok=True)
        for name, content in resources.items():
            path = destination / name
            if path.resolve() != path:
                raise ValueError('目标文件不能是符号链接 ' + name)
            if not path.exists() or path.read_bytes() != content:
                path.write_bytes(content)
                print('Updated music/' + name)
    for name in MUSIC:
        path = destination / name
        if path.resolve() != path or not path.is_file() or not path.stat().st_size:
            raise ValueError('音乐页面缺少资源 ' + name)
        files.add('music/' + name)


def write(path, text):
    target = ROOT / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(text.strip() + '\n', encoding='utf-8')
    files.add(path)


ICONS = {
    'pin': '<path d="M20 10.1c0 5.8-8 12-8 12s-8-6.2-8-12a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.8"/>',
    'expand': '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',
    'group': '<circle cx="9" cy="8" r="3.6"/><path d="M2 20v-1.6c0-3 2.5-4.5 7-4.5s7 1.5 7 4.5V20M15 4.6a3.6 3.6 0 0 1 0 6.8m3 3.1c2.5.6 4 1.9 4 4.1V20"/>',
    'moon': '<path d="M20.9 14.2A9.2 9.2 0 0 1 9.8 3.1a9.2 9.2 0 1 0 11.1 11.1Z"/>',
    'sun': '<circle cx="12" cy="12" r="4.25"/><path d="M12 1.75V4m0 16v2.25M1.75 12H4m16 0h2.25M4.75 4.75l1.6 1.6m11.3 11.3 1.6 1.6M4.75 19.25l1.6-1.6m11.3-11.3 1.6-1.6"/>',
    'language': '<circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4.4" ry="9.5"/><path d="M3 12h18"/>',
    'mail': '<rect x="2" y="4.5" width="20" height="15" rx="2.5"/><path d="m3 6 9 7 9-7"/>',
    'scholar': '<path d="m1 8.5 11-6 11 6-11 6z" fill="currentColor"/><path d="M5 12v5c4 3.5 10 3.5 14 0v-5M22 9v7"/>',
    'researchgate': '<rect x="1" y="1" width="22" height="22" rx="4.5" fill="currentColor" stroke="none"/>'
                    '<path fill="white" stroke="none" fill-rule="evenodd" d="M4.4 7h5.5c5.2 0 5.6 5.3 1.2 6.3l3.4 4.8 1.5.3v.8h-3.4l-3.8-5.6h-1v4.5l1.7.3v.8H4.4v-.8l1.5-.3v-10l-1.5-.3zM7.8 8v4.6h1.5c3.4 0 3.5-4.6.1-4.6z"/>'
                    '<path stroke="white" stroke-width="1.25" d="M19.7 5.4a2.9 2.9 0 1 0 0 4.4V7.9h-1.9"/>',
    'orcid': '<circle cx="12" cy="12" r="11" fill="currentColor" stroke="none"/><g stroke="white" stroke-width="1.65"><path d="M7.3 10v6.8M10.5 8v8.8h2.8a4.4 4.4 0 0 0 0-8.8z"/><circle cx="7.3" cy="7.4" r=".4"/></g>',
    'github': '<path fill="currentColor" stroke="none" d="M12 .6a11.7 11.7 0 0 0-3.7 22.8c.58.1.8-.25.8-.57v-2.2c-3.26.7-3.94-1.39-3.94-1.39-.53-1.34-1.3-1.7-1.3-1.7-1.07-.72.08-.72.08-.72 1.18.08 1.8 1.21 1.8 1.21 1.05 1.79 2.75 1.28 3.42.98.1-.76.4-1.28.74-1.58-2.6-.3-5.33-1.3-5.33-5.79 0-1.27.46-2.32 1.2-3.14-.12-.3-.52-1.48.11-3.1 0 0 .98-.31 3.22 1.2a11.45 11.45 0 0 1 5.86 0c2.24-1.51 3.22-1.2 3.22-1.2.63 1.62.23 2.8.11 3.1a4.47 4.47 0 0 1 1.2 3.14c0 4.5-2.73 5.49-5.34 5.78.42.36.8 1.08.8 2.17v3.24c0 .32.22.67.8.57A11.7 11.7 0 0 0 12 .6Z"/>',
    'music': '<path d="M8 18V6l12-3v12M8 10l12-3"/><g fill="currentColor"><ellipse cx="5.5" cy="18.5" rx="2.6" ry="2.2"/><ellipse cx="17.5" cy="15.5" rx="2.6" ry="2.2"/></g>',
    'bilibili': '<rect x="2" y="6" width="20" height="15" rx="4" stroke-width="2.2"/><path d="m7 2 4 4m6-4-4 4M8 12v3m8-3v3" stroke-width="2.4"/>',
    'arrow': '<path d="M4 12h16m-7-7 7 7-7 7"/>',
    'out': '<path d="M5 19 19 5M6 5h13v13"/>',
    'up': '<path d="M12 20V4m-7 7 7-7 7 7"/>',
    'down': '<path d="m5 9 7 7 7-7"/>',
    'doi': ('<circle cx="16" cy="16" r="15" fill="#f3f9fd" stroke-width="1.8"/>'
            '<g transform="translate(1.6 1.6) scale(.9)" stroke-width="2.5">'
            '<path d="M11.5 8.9v12.3M25.9 14v7.2"/><circle cx="8" cy="17.65" r="3.55"/>'
            '<circle cx="18.7" cy="17.65" r="3.55"/><circle cx="25.9" cy="10.05" r="1.52" fill="currentColor" stroke="none"/></g>'),
    'pdf': ('<g stroke-width="2.1"><path d="M5 12.2V4a2 2 0 0 1 2-2h11l8 8v2.2M5 26.8V28a2 2 0 0 0 2 2h17a2 2 0 0 0 2-2v-1.2"/>'
            '<path d="M18 2v6a2 2 0 0 0 2 2h6Z" fill="#f7cdcb"/>'
            '<path d="M4.2 23.4v-7.8h2.6c3.4 0 3.4 4.8 0 4.8H4.2M13 23.4v-7.8h2.1c4.8 0 4.8 7.8 0 7.8Z'
            'M22.3 23.4v-7.8h5m-5 3.8h4.1"/></g>'),
    'menu': '<path d="M2 5h20M2 12h20M2 19h20"/>',
    'close': '<path d="M5 5l14 14M19 5 5 19"/>',
    'copy': '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    'check': '<path d="M20 6 9 17l-5-5"/>',
    'pause': '<path d="M8 5v14M16 5v14" stroke-width="3.4"/>',
    'play': '<path d="M7 4l12 8-12 8z" fill="currentColor"/>',
    'next': '<path d="m9 5 7 7-7 7" stroke-width="2.2"/>',
}


# Small field-sketch ornaments. Coordinates are centred on each section rule.
SKETCHES = {
    'ammonite': '''
      <path d="M14 5C17-6 9-15-1-15S-17-7-15 3C-13 13-3 17 5 12C12 8 12-3 5-7C-2-11-10-5-8 2C-7 8 1 9 4 4C7-1 1-6-3-2C-5 1-2 4 0 2M14 5Q11 5 9 3"/>
      <path class="etch" d="M11 .5l3-1M10-3l3-2M8-6l2-4M5-8l1-5M1-9l-1-6M-2-8l-3-6M-5-7l-5-5M-7-4l-6-4M-8-1l-7-2M-8 2l-7 .5M-7 5l-6 3M-5 7l-4 5M-2 8l-2 6M1 7l2 6M4 5l4 4M6 2l4 1M5-1l4-2M3-3l1-4M0-4l-2-4M-3-2l-4-2M-4 1l-4 1M-2 3l-2 3"/>''',
    'fold': '''
      <path d="M-22 5L-13-4l3 2L0-13l9 11 4-4L23 5M-21 5C-10 5-6-5 0-5S9 7 21 5M-18 9C-7 9-6 0 0 0S8 11 18 9M-13 12C-7 12-3 5 0 5S8 13 13 12"/>
      <path class="etch" d="M-6-6L-2-8 0-6 2-8 5-6M-13-4l3 5M13-6l2 7"/>''',
    'trilobite': '''
      <g transform="rotate(24)">
        <path d="M-12-2Q-12-16 0-16T12-2L8-4C10 5 5 16 0 16S-10 5-8-4ZM-8-4Q0-1 8-4M-4-3Q-4-13 0-13T4-3M-3-3Q-3 13 0 14Q3 13 3-3"/>
        <path class="etch" d="M-10-6Q-8-11-6-9L-7-6ZM10-6Q8-11 6-9L7-6ZM-9 0Q-5-2-3 0H3Q5-2 9 0M-9 3Q-5 1-3 3H3Q5 1 9 3M-8 6Q-6 4-2 6H2Q6 4 8 6M-7 9Q-5 7-2 9H2Q5 7 7 9M-5 12Q0 10 5 12"/>
      </g>'''
}


def divider(motif):
    return f'''<div class="section-rule" aria-hidden="true">
    <svg viewBox="-88 -20 176 40" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
      <path class="beds" d="M-88 0C-55 0-56-6-29-4M-88 0C-58 0-48 6-29 1M-64 3Q-42 10-29 6M88 0C55 0 56 6 29 4M88 0C58 0 48-6 29-1M64-3Q42-10 29-6"/>
      {SKETCHES[motif]}
    </svg>
  </div>'''


def asset(path):
    # A changed stylesheet, script or plot must also refresh for returning visitors.
    fingerprint = hashlib.sha256((ROOT / path).read_bytes()).hexdigest()[:10]
    return f'{path}?v={fingerprint}'


def icon(name):
    size = 32 if name in ('doi', 'pdf') else 24
    return f'<svg class="icon {name}" viewBox="0 0 {size} {size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{ICONS[name]}</svg>'


def valid_id(item):
    key = item['id']
    if not re.fullmatch(r'[a-zA-Z][a-zA-Z0-9-]*', key):
        raise ValueError('Invalid id: ' + key)
    return key


def author_roles(p):
    return p.get('firstAuthor', p['authors'][0] == data['name']['en']), p.get('corresponding', False)


def paper_date(p):
    return int(p['year']) * 100 + int(p.get('month', 0))


def grant_start(item):
    # Periods such as 2022–2025 and 2022.01–2025.12 sort by their start.
    period = item['period']
    start = re.search(r'(\d{4})(?:[./年-](\d{1,2})(?!\d))?', period['en'] if isinstance(period, dict) else str(period))
    return int(start[1]) * 100 + int(start[2] or 0) if start else 0


def numbered_rows(items, render):
    # Assign numbers before filtering or sorting in the browser.
    return [render(item, len(items) - i) for i, item in enumerate(items)]


class Page:
    def __init__(self, lang):
        self.lang = lang
        self.home = self.t('index.html', 'zh.html')
        self.path = self.home
        self.other = self.t('zh.html', 'index.html')
        self.name = self.field('name')
        self.scholar = escape(data['scholar'] + self.t('&hl=en', '&hl=zh-CN'))
        self.nav = {
            'home': self.t('Home', '首页'), 'research': self.t('Research', '研究方向'),
            'news': self.t('News', '动态'), 'publications': self.t('Publications &amp; Grants', '科研成果'),
            'experience': self.t('Experience', '学术经历'), 'contact': self.t('Contact', '联系')
        }

    def t(self, en, zh):
        return en if self.lang == 'en' else zh

    def field(self, key, obj=None):
        value = (obj if obj is not None else data)[key]
        return escape(str(value[self.lang] if isinstance(value, dict) else value))

    def header(self):
        links = ''.join(f'<a href="#{key}">{label}</a>' for key, label in self.nav.items())
        music = self.t('Music', '音乐')
        hint = self.t('Personal interests · Attune music player (opens in a new tab)', '个人爱好 · 知音音乐播放器（在新标签页打开）')
        links += (f'<a class="music-link" href="music/index.html?lang={self.lang}" {NEW_TAB} '
                  f'title="{hint}" aria-label="{music} · {hint}">{icon("music")}{music}</a>')
        return f'''
<a class="skip" href="#main">{self.t('Skip to content', '跳至正文')}</a>
<header class="bar">
  <div class="shell headinner">
    <a class="brand" href="#home"><img src="{asset('assets/images/mark.svg')}" width="52" height="40" alt="">{self.name}</a>
    <nav id="nav" aria-label="{self.t('Main navigation', '主导航')}">{links}</nav>
    <a class="language" href="{self.other}" lang="{self.t('zh-CN','en')}" hreflang="{self.t('zh-CN','en')}">{icon('language')}{self.t('中文', 'English')}</a>
    <button type="button" class="theme-toggle" hidden
      data-dark="{self.t('Switch to dark mode', '切换到深色模式')}"
      data-light="{self.t('Switch to light mode', '切换到浅色模式')}">{icon('moon')}{icon('sun')}</button>
    <button class="menu-toggle" aria-label="{self.t('Toggle menu', '切换菜单')}" aria-controls="nav" aria-expanded="false">{icon('menu')}{icon('close')}</button>
  </div>
</header>'''

    def title(self, text):
        return f'<h2 class="heading">{text}</h2>'

    def identity(self):
        return f'<h1>{self.name} <span lang="{self.t("zh-CN","en")}">{escape(data["name"][self.t("zh", "en")])}</span></h1>'

    def institution(self, key, show_logo=False):
        inst = data['institutions'][key]
        mark = ''
        if show_logo and inst.get('logo'):
            filename = inst['logo']
            if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]*\.(?:png|svg|webp)', filename):
                raise ValueError('请检查单位标志文件名 ' + filename)
            path = 'assets/images/' + filename
            files.add(path)
            mark = f'<span class="institution-mark mark-{escape(key)}"><img src="{asset(path)}" alt=""></span>'
        return f'<a class="institution" href="{self.field("url", inst)}" {NEW_TAB}>{mark}{self.field("name", inst)}</a>'

    def waveforms(self):
        images, credits, choices, records = [], [], [], []
        component = self.t('Vertical component', '竖直分量')
        for i, record in enumerate(data['waveforms']):
            path = f"assets/images/{valid_id(record)}.svg"
            files.add(path)
            hidden = ' hidden' if i else ''
            images.append(f'<img src="{asset(path)}" alt=""{hidden}>')
            station = self.field('station', record)
            event = self.field('event', record)
            magnitude = f'M<sub>w</sub> {self.field("mw", record)}'
            start = datetime.fromisoformat(record['startUTC'])
            end = start + timedelta(minutes=RECORD_MINUTES)
            finish = end.strftime('%H:%M' if start.date() == end.date() else '%m-%d %H:%M')
            times = f'{start:%Y-%m-%d %H:%M} – {finish} UTC'
            title = f'{start:%Y-%m-%d}'
            detail = ''
            if 'detail' in record:
                title += ' · ' + self.field('detail', record)
                detail = f'<p class="record-detail">{self.field("detail", record)}</p>'
            usgs = f'https://earthquake.usgs.gov/earthquakes/eventpage/{self.field("usgs", record)}/executive'
            site = f'https://earthquake.usgs.gov/monitoring/operations/stations/IU/{station}/'
            description = self.t(f'{RECORD_MINUTES}-minute vertical seismogram of the {event} earthquake at {station}.',
                                 f'{event}在 {station} 台站的 {RECORD_MINUTES} 分钟竖直分量记录。')
            raw = ('https://service.earthscope.org/fdsnws/dataselect/1/query?net=IU'
                   f'&amp;sta={station}&amp;loc=00&amp;cha=BHZ&amp;starttime={start.isoformat()}&amp;endtime={end.isoformat()}')
            credits.append(f'''
    <span class="trace-source"{hidden}>
      <a href="{usgs}" {NEW_TAB} title="{title}">{start.year} {event} {magnitude}</a>
      <span aria-hidden="true">·</span>
      <a href="{site}" {NEW_TAB} title="{self.field('site', record)} · {component} · {times} · 300×">IU.{station}.00.BHZ</a>
    </span>''')
            choices.append(f'<button type="button" aria-controls="record-{i}">{event}</button>')
            records.append(f'''
    <section class="record" id="record-{i}" data-start="{start.isoformat()}Z"{hidden}>
      <div class="record-heading">
        <h3>{event} · {magnitude}</h3>
        <a href="{site}" {NEW_TAB}>{self.field('site', record)} · IU.{station}.00.BHZ {icon("out")}</a>
      </div>
      {detail}
      <div class="record-window">
        <div class="record-time"><span>{component} · 40 Hz</span><bdi>{start:%Y-%m-%d %H:%M:%S} UTC</bdi></div>
        <div class="record-plot" style="--duration:{RECORD_MINUTES}">
          <img alt="{description}" src="{asset(path)}">
          <input type="range" min="0" max="{RECORD_MINUTES * 60}" value="0" step="1"
                 aria-label="{self.t('Time within the recording', '记录中的时刻')}" aria-describedby="record-help">
        </div>
        <div class="record-ticks" aria-hidden="true"><span>0</span><span>10</span><span>20</span><span>30</span><span>40</span><span>{RECORD_MINUTES} {self.t('min', '分')}</span></div>
      </div>
      <div class="record-sources">
        <a href="{usgs}" {NEW_TAB}>{self.t("USGS event", "USGS 地震信息")} {icon("out")}</a>
        <a href="{raw}" {NEW_TAB}>EarthScope · MiniSEED {icon("out")}</a>
      </div>
    </section>''')
        viewer = f'''
<dialog id="record-view" aria-labelledby="record-title">
  <div class="record-top">
    <h2 id="record-title">{self.t("Seismograms", "地震记录")}</h2>
    <form method="dialog"><button aria-label="{self.t('Close', '关闭')}" autofocus>{icon('close')}</button></form>
  </div>
  <div class="record-choices" role="group" aria-label="{self.t('Earthquake', '选择地震')}">{''.join(choices)}</div>
  {''.join(records)}
  <p id="record-help">{self.t("Drag across the trace or use the arrow keys to read the time in UTC. Each 49-minute record is scaled to its own peak. Heights cannot be compared between events.", "拖动波形上的标线或使用方向键查看 UTC 时刻。每段记录长 49 分钟，按各自的峰值缩放，波形高度不能跨事件比较。")}</p>
</dialog>'''
        return ''.join(images), ''.join(credits), viewer

    def hero(self):
        label = self.t('Email', '邮箱')
        hint = self.t('Email — go to Contact and copy my university address', '邮箱，前往联系方式并复制学校邮箱')
        scholar = self.t('<span><span class="scholar-prefix">Google </span>Scholar</span>', '谷歌学术')
        traces, credits, viewer = self.waveforms()
        inspect = self.t("Explore the seismograms", "查看完整地震记录")
        prev_label = self.t('Previous earthquake', '切换到上一场地震')
        next_label = self.t('Next earthquake', '切换到下一场地震')
        email = f'<a class="primary" href="#contact" data-email-jump aria-label="{hint}" title="{hint}">{icon("mail")}{label}</a>' if data['email'] else ''
        return f'''
<section id="home" class="hero">
  <div class="landscape" aria-hidden="true">
    <img class="range" src="{asset('assets/images/range.webp')}" fetchpriority="high" alt="">
    <canvas class="sky" aria-hidden="true"></canvas>
    <div class="trace"><div class="trace-plot">{traces}</div></div>
  </div>
  <div class="shell">
    <div class="intro">
      <div class="identity">
        <div class="headshot"><img class="portrait" src="{asset('assets/images/fuer-yang.webp')}" width="128" height="128" alt="{self.name}" fetchpriority="high"></div>
        <div class="identity-text">{self.identity()}
          <p class="role">{self.field('role')}</p>
        </div>
      </div>
      <div class="affiliation">
        <p>{self.institution("ess")}</p>
        <p>{self.institution("sustech")}</p>
        <p class="lab"><span>{icon("group")}{self.institution("chen")}</span><span>{icon("pin")}{self.field("location")}</span></p>
      </div>
      <p class="bio">{self.field('intro')}</p>
      <div class="actions">
        {email}
        <a href="{self.scholar}" {NEW_TAB} aria-label="{self.t('Google Scholar','谷歌学术')}">{icon('scholar')}{scholar}</a>
        <a href="{self.field('researchgate')}" {NEW_TAB}>{icon('researchgate')}ResearchGate</a>
        <a href="{self.field('orcid')}" {NEW_TAB} aria-label="ORCID" title="ORCID">{icon('orcid')}ORCID</a>
        <a href="{self.field('github')}" {NEW_TAB}>{icon('github')}GitHub</a>
        <a href="{self.field('bilibili')}" {NEW_TAB}>{icon('bilibili')}{self.t('Bilibili','哔哩哔哩')}</a>
      </div>
    </div>
  </div>
  <div class="trace-strip">
    <div class="trace-credit" id="trace-credit">{credits}</div>
    <div class="trace-controls">
      <button class="trace-prev" type="button" hidden aria-label="{prev_label}"
            title="{prev_label}" aria-describedby="trace-credit">{icon('next')}</button>
      <button class="trace-toggle" type="button" hidden
            data-pause="{self.t('Pause waveform and flight', '暂停地震波和翼龙动画')}"
            data-play="{self.t('Play waveform and flight', '播放地震波和翼龙动画')}">{icon('pause')}{icon('play')}</button>
      <button class="trace-next" type="button" hidden aria-label="{next_label}"
            title="{next_label}" aria-describedby="trace-credit">{icon('next')}</button>
    </div>
    <button class="trace-inspect" type="button" hidden aria-label="{inspect}" title="{inspect}" aria-haspopup="dialog" aria-controls="record-view">{icon('expand')}</button>
  </div>
</section>
{viewer}'''

    def research(self):
        rows = []
        traces = {row['id']: i for i, row in enumerate(data['waveforms'])}
        for number, topic in enumerate(data['research'], start=1):
            key = valid_id(topic)
            text = self.field('text', topic)
            # Match references against plain text before inserting any markup.
            references = {}
            method = topic.get('methodLink')
            if method:
                label = self.field('label', method)
                if not method['url'].startswith('https://'):
                    raise ValueError('请检查研究方法名称与官网链接 ' + key)
                references[label] = f'<a class="method" href="{self.field("url", method)}" {NEW_TAB}>{label}</a>'
            paper = topic.get('paperLink')
            if paper:
                label = self.field('label', paper)
                references[label] = f'<a class="research-paper" href="#{valid_id(paper)}">{label}</a>'
            for ref in topic.get('recordLinks', []):
                if ref['id'] not in traces:
                    raise ValueError('研究介绍中的地震记录不存在 ' + ref['id'])
                label = self.field('label', ref)
                hint = self.t('View seismogram', '查看地震记录') + ' · ' + label
                references[label] = (f'<button type="button" class="record-link" disabled data-record="{traces[ref["id"]]}" '
                                     f'aria-label="{hint}" aria-haspopup="dialog" aria-controls="record-view">{label}</button>')
            if references:
                for label in references:
                    if not label or label not in text:
                        raise ValueError(f'请核对研究介绍 {key} 的链接文字 {label}（{self.lang}）')
                pattern = '|'.join(re.escape(label) for label in references)
                text = re.sub(pattern, lambda match: references[match.group()], text)
            note = f'<p>{self.field("note", topic)}</p>' if topic.get('note') else ''
            if note and topic.get('noteTitle'):
                note = f'<details><summary>{self.field("noteTitle", topic)}{icon("down")}</summary>{note}</details>'
            rows.append(f'''
    <article id="{key}" class="interest">
      <span class="interest-index" aria-hidden="true">{number:02d}</span>
      <h3>{self.field("title", topic)}</h3>
      <div class="interest-body"><p>{text}</p>{note}</div>
    </article>''')
        return f'''
<section id="research" class="topics">
  {self.title(self.t("Research Interests", "研究兴趣"))}
  <div class="interests">{"".join(rows)}</div>
</section>'''

    def publication(self, p, number):
        f = lambda k: self.field(k, p)
        # Keep each name and its trailing comma together on narrow screens.
        names = []
        for i, author in enumerate(p['authors']):
            name = escape(author)
            if author == data['name']['en']:
                name = f'<strong>{name}</strong>'
            comma = ',' if i + 1 < len(p['authors']) else ''
            names.append(f'<span>{name}{comma}</span>')
        authors = ' '.join(names)
        issue = '(' + f('issue') + ')' if p.get('issue') else ''
        url = 'https://doi.org/' + f('doi')
        pdf = ''
        if p.get('pdf'):
            filename = f('pdf')
            size = (ROOT / 'papers' / filename).stat().st_size / 1_000_000
            hint = self.t('Download PDF', '下载 PDF') + f' · {size:.1f} MB'
            pdf = f'<a class="pdf-link" href="papers/{filename}" download="{filename}" type="application/pdf" title="{hint}" aria-label="{hint} · {f("title")}">{icon("pdf")}</a>'
        doi_label = self.t('Open DOI in a new tab', '在新标签页打开 DOI')
        copy_hint = self.t('Copy DOI and open in a new tab', '复制 DOI 并在新标签页打开') + ' · ' + f('doi')
        month_html = ''
        if p.get('month'):
            m = int(p['month'])
            month_html = f'<span class="month">{self.t(calendar.month_abbr[m], f".{m:02d}")}</span>'
        first, corresponding = author_roles(p)
        badges = ''
        if first:
            badges += f'<span class="byline">{self.t("First author", "第一作者")}</span>'
        if corresponding:
            badges += f'<span class="byline">{self.t("Corresponding", "通讯作者")}</span>'
        badges_html = f'<div class="badges">{badges}</div>' if badges else ''
        return f'''
    <article class="paper" id="{f("id")}" aria-label="{self.t('Publication', '论文')} {number:02d}" data-date="{paper_date(p)}" data-first="{int(first)}" data-corresponding="{int(corresponding)}">
      <div class="year">
        <span class="output-index" aria-hidden="true">{number:02d}</span>
        <span class="year-num">{f('year')}{month_html}</span>{badges_html}
      </div>
      <div class="citation">
        <h3 lang="en"><a href="{url}" {NEW_TAB} title="{doi_label}">{f("title")}</a></h3>
        <p lang="en" class="authors">{authors}</p>
        <div class="paper-meta">
          <p lang="en" class="journal"><em>{f("journal")}</em> <span>{f("volume")}{issue}, {f("pages")}</span></p>
          <div class="paper-links paper-actions">
            <a class="doi-link" href="{url}" {NEW_TAB} data-doi="{f("doi")}" data-copy-hint="{copy_hint}" title="{doi_label} · {f("doi")}" aria-label="{doi_label} · {f("doi")}">{icon("doi")}</a>
            {pdf}
            <span class="doi-status" role="status" aria-atomic="true"
                  data-success="{self.t('DOI copied', 'DOI 已复制')}"
                  data-failure="{self.t('Copy DOI manually', '请手动复制 DOI')}"></span>
          </div>
        </div>
      </div>
    </article>'''

    def project(self, item, number):
        f = lambda k: self.field(k, item)
        program = f('program')
        if item.get('programUrl'):
            program = f'<a href="{f("programUrl")}" {NEW_TAB}>{program}</a>'
        paper_actions = ''
        if item.get('paper'):
            paper = next(p for p in data['publications'] if p['id'] == item['paper'])
            paper_actions = f'<div class="grant-actions"><a class="chip grant-paper" href="#{valid_id(paper)}"><span>{self.t("Related paper", "相关论文")} · <em>{self.field("journal", paper)}</em></span>{icon("arrow")}</a></div>'
        return f'''
    <article class="project grant" id="{valid_id(item)}" aria-label="{self.t('Grant', '基金项目')} {number:02d}">
      <div class="grant-dates">
        <span class="output-index" aria-hidden="true">{number:02d}</span>
        <strong title="{self.t("Grant period", "项目周期")}">{f("period")}</strong>
        <span class="grant-number">{self.t("No.", "编号")} {f("number")}</span>
      </div>
      <div class="citation">
        <p class="program">{program}</p>
        <h3>{f("title")}</h3>
        <div class="grant-meta">
          <span class="meta-item"><span class="meta-label">{f("leadLabel")}</span><b>{f("lead")}</b></span>
          <span class="meta-item"><span class="meta-label">{self.t("My role", "本人角色")}</span><b>{f("role")}</b></span>
          {paper_actions}
        </div>
      </div>
    </article>'''

    def patent(self, item):
        f = lambda k: self.field(k, item)
        links = []
        for link in item.get('links', []):
            arrow = icon('arrow' if link['url'].startswith('#') else 'out')
            links.append(f'<a class="chip" href="{self.field("url", link)}">{self.field("label", link)}{arrow}</a>')
        links_html = f'<div class="paper-links">{"".join(links)}</div>' if links else ''
        return f'''
    <article class="project" id="{f("id")}">
      <span class="status">{f("status")}</span>
      <div class="citation">
        <h3>{f("title")}</h3>
        <p class="project-desc">{f("description")}</p>
        {links_html}
      </div>
    </article>'''

    def publications(self):
        papers = sorted(data['publications'], key=paper_date, reverse=True)
        grants = sorted(data.get('projects', []), key=grant_start, reverse=True)
        first = sum(author_roles(p)[0] for p in papers)
        corresponding = sum(author_roles(p)[1] for p in papers)
        groups = [('publications', self.t('Publications', '论文'), numbered_rows(papers, self.publication)),
                  ('projects', self.t('Grants', '基金项目'), numbered_rows(grants, self.project)),
                  ('patents', self.t('Patents', '专利'), [self.patent(p) for p in data.get('patents', [])])]
        tabs, panels = [], []
        for key, label, rows in groups:
            if key != 'publications':
                if not rows:
                    continue
                panels.append(f'<span class="output-anchor" id="{key}"></span>')
            tabs.append(f'<a id="{key}-label" href="#{key}" aria-controls="{key}-list"><span class="tab-name">{label}</span> <span class="tab-count">{len(rows)}</span></a>')
            title = '' if key == 'publications' else f'<noscript><h2>{label}</h2></noscript>'
            panels.append(f'<div class="output-list" id="{key}-list" aria-labelledby="{key}-label" role="region">{title}{"".join(rows)}</div>')
        return f'''
<section class="block shell" id="publications">
  {divider('ammonite')}
  <div class="output-head">
    <h2 class="output-tabs">{"".join(tabs)}</h2>
    <div class="tools" hidden>
      <label><select id="role-filter" aria-label="{self.t('Filter by author role', '按作者身份筛选')}">
        <option value="all">{self.t("All roles", "全部署名")}</option>
        <option value="first">{self.t("First author", "第一作者")} ({first})</option>
        <option value="corresponding">{self.t("Corresponding", "通讯作者")} ({corresponding})</option>
      </select>{icon("down")}</label>
      <label><select id="paper-sort" aria-label="{self.t('Sort publications', '论文排序')}">
        <option value="newest">{self.t("Newest first", "年份从新到旧")}</option>
        <option value="oldest">{self.t("Oldest first", "年份从旧到新")}</option>
        <option value="first">{self.t("First author ↑", "一作优先")}</option>
        <option value="corresponding">{self.t("Corresponding ↑", "通讯优先")}</option>
      </select>{icon("down")}</label>
    </div>
  </div>
  <div class="results-note" role="status" hidden>
    <span hidden>{self.t("No publications match this author role.", "目前没有符合该署名条件的论文。")}</span>
    <span hidden>{self.t("No matching authorship in this selection. Sorted by date.", "当前列表中没有这类署名，已按年份从新到旧排列。")}</span>
    <button type="button">{self.t("Reset", "恢复默认")}</button>
  </div>
  {"".join(panels)}
</section>'''

    def advisor_names(self, job):
        if job.get('advisors'):
            names = []
            for advisor in job['advisors']:
                name = self.field('name', advisor)
                if advisor.get('url'):
                    url = self.field('url', advisor)
                    if not url.startswith('https://'):
                        raise ValueError('请检查导师主页链接 ' + name)
                    name = f'<a href="{url}" {NEW_TAB}>{name}</a>'
                names.append(name)
            if self.lang == 'en' and len(names) > 1:
                return ', '.join(names[:-1]) + ' and ' + names[-1]
            return '、'.join(names)

        name = self.field('advisor', job)
        if job.get('group'):
            group = data['institutions'][job['group']]
            return f'<a href="{self.field("url", group)}" {NEW_TAB} title="{self.field("name", group)}">{name}</a>'
        return name

    def experience(self):
        items = []
        for job in data['experience']:
            f = lambda k: self.field(k, job)
            unit = ''
            if job.get('unit'):
                unit = self.institution(job['unit'])
            elif job.get('unitName'):
                unit = f('unitName')
            items.append(f'''
      <li>
        <span class="period">{f("period")}</span>
        <div class="exp-body">
          <div class="entry">
            <h3>{self.institution(job["institution"], show_logo=True)}</h3>
            <div class="unit">{unit}</div>
          </div>
          <div class="appointment">
            <div class="position">{f("position")}</div>
            <div class="advisor"><span class="meta-label">{f("advisorLabel")}</span>{self.advisor_names(job)}</div>
          </div>
        </div>
      </li>''')
        return f'''
<section class="block shell" id="experience">
  {divider('fold')}
  {self.title(self.t("Academic Experience", "学术经历"))}
  <ol class="timeline">{"".join(items)}</ol>
</section>'''

    def news(self):
        items = []
        for item in sorted(data['news'], key=lambda n: n['date'], reverse=True):
            stamp = item['date']
            when = date.fromisoformat(stamp + '-01')
            label = self.t(f'{calendar.month_abbr[when.month]} {when.year}', f'{when.year}.{when.month:02d}')
            sentence = self.field('text', item)
            if item.get('link'):
                arrow = icon('arrow' if item['link'].startswith('#') else 'out')
                target = NEW_TAB if item['link'].startswith('https://') else ''
                sentence = f'<a class="news-link" href="{self.field("link", item)}" {target}><span>{sentence}</span>{arrow}</a>'
            items.append(f'<li><time datetime="{stamp}">{label}</time><div class="news-body">{sentence}</div></li>')
        return f'''
<section id="news">
  <div class="news-heading">{self.title(self.t("Recent News", "近期动态"))}{divider('trilobite')}</div>
  <ol class="news">{"".join(items[:4])}</ol>
  {self.older_news(items[4:])}
</section>'''

    def older_news(self, items):
        if not items:
            return ''
        return f'''<details class="news-archive">
    <summary>{self.t("Earlier news", "更早的动态")} ({len(items)}) {icon("down")}</summary>
    <ol class="news">{''.join(items)}</ol>
  </details>'''

    def contact(self):
        emails = ''
        if data['email']:
            addr = self.field('email')
            copy_hint = self.t('Copy university email address', '复制学校邮箱')
            emails = f'''
        <div class="email-row">
          <span class="address-label">{self.t("University", "学校邮箱")}</span>
          <a class="primary" href="mailto:{addr}"><span class="email-address">{addr}</span></a>
          <button type="button" class="copy-btn" aria-label="{copy_hint}" title="{copy_hint}">
            {icon("copy")}{icon("check")}
          </button>
          <span class="copy-status" role="status" aria-atomic="true"
                data-success="{self.t('Email address copied', '已复制学校邮箱')}"
                data-failure="{self.t('Copy manually', '请手动复制')}"></span>
        </div>'''
        if data.get('personalEmail'):
            personal = self.field('personalEmail')
            emails += f'<p class="personal-email"><span class="address-label">{self.t("Personal", "个人邮箱")}</span><a href="mailto:{personal}">{personal}</a></p>'
        links = [(self.t('Google Scholar', '谷歌学术'), self.scholar), ('ORCID', self.field('orcid')),
                 ('GitHub', self.field('github')), (self.t('Bilibili', '哔哩哔哩'), self.field('bilibili'))]
        profiles = ''.join(f'<a href="{url}" {NEW_TAB}>{name}</a>' for name, url in links)
        return f'''
<footer id="contact" aria-labelledby="contact-title">
  <div class="shell">
    <div class="contact-inner">
      <div class="contact-emails">
        <h2 id="contact-title">{self.t("Contact", "联系方式")}</h2>{emails}
      </div>
      <div class="contact-meta">
        <img class="university-seal" src="{asset('assets/images/sustech.svg')}" width="72" height="72" alt="">
        {self.institution("ess")}
        {self.institution("sustech")}
        <span>{self.field("location")}</span>
      </div>
    </div>
    <div class="footer-base">
      <span class="copyright">© {date.today().year} {self.name}</span>
      <div class="links contact-profiles">{profiles}</div>
      <a class="back-top" href="#top">{self.t('Back to top', '返回顶部')}{icon('up')}</a>
    </div>
  </div>
</footer>'''

    def render(self):
        lang = self.t('en', 'zh-CN')
        title = self.t('Earthquake Geodesy & Seismology', '地震大地测量与地震学')
        person = {
            '@context': 'https://schema.org', '@type': 'Person', 'name': data['name'][self.lang],
            'alternateName': data['name'][self.t('zh', 'en')], 'jobTitle': data['role'][self.lang],
            'affiliation': {'@type': 'CollegeOrUniversity', 'name': data['institutions']['sustech']['name'][self.lang],
                            'url': data['institutions']['sustech']['url'][self.lang]},
            'email': data['email'], 'sameAs': [data[k] for k in ['scholar', 'researchgate', 'orcid', 'github', 'bilibili']],
            'knowsAbout': [item['title'][self.lang] for item in data['research']]
        }
        overview = f'<div class="shell block overview">{self.research()}{self.news()}</div>'
        body = self.hero() + overview + self.publications() + self.experience()
        url = HOME_URL + ('' if self.lang == 'en' else self.path)
        description = f'{self.name} · {self.field("role")} · {self.field("name", data["institutions"]["sustech"])}. {self.field("intro")}'
        return f'''<!doctype html>
<!-- Generated by build.py. Edit content.json to update both languages. -->
<html lang="{lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{self.name} | {title}</title>
  <meta name="description" content="{description}">
  <link rel="canonical" href="{url}">
  <meta property="og:type" content="profile">
  <meta property="og:title" content="{self.name} | {title}">
  <meta property="og:description" content="{description}">
  <meta property="og:url" content="{url}">
  <meta property="og:image" content="{HOME_URL}assets/images/range.webp">
  <meta name="theme-color" content="#ffffff">
  <script src="{asset('assets/js/theme.js')}"></script>
  <link rel="icon" type="image/svg+xml" href="{asset('assets/images/mark.svg')}">
  <link rel="alternate" hreflang="en" href="{HOME_URL}">
  <link rel="alternate" hreflang="zh-CN" href="{HOME_URL}zh.html">
  <link rel="alternate" hreflang="x-default" href="{HOME_URL}">
  <link rel="stylesheet" href="{asset('assets/css/styles.css')}">
  <script type="application/ld+json">{json.dumps(person, ensure_ascii=False).replace('<', '&lt;')}</script>
  <script defer src="{asset('assets/js/flight.js')}"></script>
  <script defer src="{asset('assets/js/main.js')}"></script>
  <noscript><style>.menu-toggle,.copy-btn{{display:none}}.output-anchor{{position:static;display:block}}.output-list h2{{padding-top:32px}}@media(max-width:980px){{.bar{{position:static}}.headinner{{height:auto;flex-wrap:wrap;padding:12px 0}}#nav{{display:flex;flex-direction:row;flex-wrap:wrap;position:static;order:3;padding:4px 0 0;box-shadow:none;border:0;gap:0 18px;width:100%}}#nav a{{height:40px;border:0}}}}</style></noscript>
</head>
<body class="homepage" id="top">
{self.header()}
<main id="main">
{body}
</main>
{self.contact()}
</body>
</html>'''


def main(sync_music=False):
    include_music(sync_music)
    traces = [valid_id(record) for record in data['waveforms']]
    if not traces or len(set(traces)) != len(traces):
        raise ValueError('请至少保留一条地震记录，且每条记录的 id 必须唯一')
    records = data.get('projects', []) + data.get('patents', [])
    keys = [valid_id(o) for o in data['research'] + data['publications'] + records]
    keys.extend(Page('en').nav)
    keys.extend(key for key in ('projects', 'patents') if data.get(key))
    if len(keys) != len(set(keys)):
        raise ValueError('Duplicate id in content.json')
    targets = set(keys)
    links = [news.get('link', '') for news in data['news']]
    links.extend(link['url'] for item in records for link in item.get('links', []))
    for inst in data['institutions'].values():
        url = inst['url']
        links.extend(url.values() if isinstance(url, dict) else [url])
    paper_ids = {paper['id'] for paper in data['publications']}
    for topic in data['research']:
        ref = topic.get('paperLink')
        if ref and ref['id'] not in paper_ids:
            raise ValueError('研究介绍中的关联论文不存在 ' + ref['id'])
    for item in data.get('projects', []):
        if item.get('paper') and item['paper'] not in paper_ids:
            raise ValueError('关联论文不存在 ' + item['paper'])
        if item.get('programUrl'):
            links.append(item['programUrl'])
    for link in links:
        if link and not (link.startswith('https://') or (link.startswith('#') and link[1:] in targets)):
            raise ValueError('请检查站内或外部链接 ' + link)
    attached = set()
    pdf_dir = ROOT / 'papers'
    pdf_names = {p.name for p in pdf_dir.iterdir()} if pdf_dir.is_dir() else set()
    for paper in data['publications']:
        if 'month' in paper and not 1 <= int(paper['month']) <= 12:
            raise ValueError('请检查论文发表月份 ' + paper['id'])
        if not all(isinstance(role, bool) for role in author_roles(paper)):
            raise ValueError('论文署名标记应为 true 或 false ' + paper['id'])
        if not paper['doi'].startswith('10.') or '/' not in paper['doi']:
            raise ValueError('请填写 DOI 编号 ' + paper['id'])
        filename = paper.get('pdf')
        if filename:
            if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_-]*\.pdf', filename):
                raise ValueError('PDF 文件名只可使用英文字母、数字、短横线或下划线 ' + filename)
            if filename.casefold() in attached:
                raise ValueError('多篇论文使用了同一 PDF，请核对 ' + filename)
            attached.add(filename.casefold())
            path = pdf_dir / filename
            if filename not in pdf_names or not path.is_file() or path.resolve() != path:
                raise ValueError('请检查论文 PDF 是否存在及文件名大小写 ' + str(path))
            with path.open('rb') as stream:
                if stream.read(5) != b'%PDF-':
                    raise ValueError('无法识别 PDF ' + filename)
            files.add('papers/' + filename)
    pages = [Page(lang) for lang in ('en', 'zh')]
    rendered = {page.path: page.render() for page in pages}
    for name in files:
        if not (ROOT / name).is_file():
            raise FileNotFoundError(name)
    for path, html in rendered.items():
        write(path, html)
    files.add('404.html')
    for name in files:
        if not (ROOT / name).is_file():
            raise FileNotFoundError(name)
    upload = ROOT / 'Fuer-Yang-website.zip'
    with ZipFile(upload.with_suffix('.tmp'), 'w', compression=ZIP_DEFLATED) as package:
        for name in sorted(files):
            # MP3s and journal PDFs are compressed. Keep audio seekable in the preview.
            compression = ZIP_STORED if name.endswith(('.pdf', '.mp3')) else ZIP_DEFLATED
            package.write(ROOT / name, name, compress_type=compression)
    upload.with_suffix('.tmp').replace(upload)
    print(f'Updated {len(files)} files. Upload archive: {upload.name}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--sync-music', action='store_true', help='先从 ../Attune/web-player 同步清单中的公开文件')
    main(parser.parse_args().sync_music)
