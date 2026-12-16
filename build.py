"""Regenerate the static site and a clean upload archive. Python 3.9+, no packages."""
import calendar
import json
import math
import random
import re
from datetime import date
from html import escape
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parent
try:
    data = json.loads((ROOT / 'content.json').read_text(encoding='utf-8'))
except json.JSONDecodeError as error:
    raise SystemExit(f'请检查 content.json 第 {error.lineno} 行，第 {error.colno} 列附近的标点。{error.msg}')
files = {'.nojekyll', 'assets/css/styles.css', 'assets/js/main.js',
         'assets/images/range.webp', 'assets/images/mark.svg', 'assets/images/fuer-yang.webp'}
for family in ('inter', 'source-serif-4'):
    files.update('assets/fonts/' + family + suffix for suffix in ('.woff2', '-LICENSE.txt'))


def write(path, text):
    target = ROOT / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(text.strip() + '\n', encoding='utf-8')
    files.add(path)


# An illustrative, deterministic trace. It is not a recording from a station.
def waveform():
    rand = random.Random(470)
    values = []
    for i in range(1350):
        x = i / 1350
        envelope = 1.8
        for t, amplitude, decay in [(0.187, 18, 30), (0.276, 57, 14), (0.35, 31, 9),
                                     (0.424, 21, 7), (0.59, 14, 11), (0.708, 6, 12)]:
            if x > t:
                envelope += amplitude * math.exp(-(x - t) * decay)
        signal = (math.sin(i * .47 + math.sin(i * .31)) * .4 + math.sin(i * .87)
                  * .2 + math.sin(i * .134) * .35 + rand.gauss(0, .36))
        values.append(f'{i},{82 + max(-80, min(80, envelope * signal)):.1f}')
    write('assets/images/trace.svg', f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1350 164" preserveAspectRatio="none">
<polyline fill="none" stroke="#fff" stroke-width="1.55" stroke-linejoin="round" points="{' '.join(values)}"/></svg>''')


ICONS = {
    'language': '<circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4.4" ry="9.5"/><path d="M3 12h18"/>',
    'mail': '<rect x="2" y="4.5" width="20" height="15" rx="2.5"/><path d="m3 6 9 7 9-7"/>',
    'scholar': '<path d="m1 8.5 11-6 11 6-11 6z" fill="currentColor"/><path d="M5 12v5c4 3.5 10 3.5 14 0v-5M22 9v7"/>',
    'orcid': '<circle cx="12" cy="12" r="11" fill="currentColor" stroke="none"/><g stroke="white" stroke-width="1.65"><path d="M7.3 10v6.8M10.5 8v8.8h2.8a4.4 4.4 0 0 0 0-8.8z"/><circle cx="7.3" cy="7.4" r=".4"/></g>',
    'arrow': '<path d="M4 12h16m-7-7 7 7-7 7"/>',
    'out': '<path d="M5 19 19 5M6 5h13v13"/>',
    'up': '<path d="M12 20V4m-7 7 7-7 7 7"/>',
    'down': '<path d="m5 9 7 7 7-7"/>',
    'download': '<path d="M12 2v13m-5-5 5 5 5-5M3 16v5h18v-5"/>',
    'menu': '<path d="M2 5h20M2 12h20M2 19h20"/>',
    'close': '<path d="M5 5l14 14M19 5 5 19"/>',
}


def icon(name):
    return f'<svg class="icon {name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{ICONS[name]}</svg>'


def valid_id(item):
    key = item['id']
    if not re.fullmatch(r'[a-zA-Z][a-zA-Z0-9-]*', key):
        raise ValueError('Invalid id: ' + key)
    return key


def bibtex(p):
    fields = {'author': ' and '.join(p['authors']), 'title': '{' + p['title'] + '}',
              'journal': p['journal'], 'year': str(p['year']), 'volume': p['volume'],
              'number': p.get('issue'), 'pages': p['pages'], 'doi': p['doi']}
    rows = [f"  {k} = {{{v.replace('–', '--')}}}" for k, v in fields.items() if v]
    return '@article{' + valid_id(p) + ',\n' + ',\n'.join(rows) + '\n}'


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
            'publications': self.t('Publications', '发表论文'), 'experience': self.t('Experience', '学术经历'),
            'news': self.t('News', '动态'), 'contact': self.t('Contact', '联系')
        }

    def t(self, en, zh):
        return en if self.lang == 'en' else zh

    def field(self, key, obj=None):
        value = (obj if obj is not None else data)[key]
        return escape(str(value[self.lang] if isinstance(value, dict) else value))

    def header(self):
        links = ''.join(f'<a href="#{key}">{label}</a>' for key, label in self.nav.items())
        return f'''
<a class="skip" href="#main">{self.t('Skip to content', '跳至正文')}</a>
<header class="bar">
  <div class="shell headinner">
    <a class="brand" href="#home"><img src="assets/images/mark.svg" width="52" height="40" alt="">{self.name}</a>
    <nav id="nav" aria-label="{self.t('Main navigation', '主导航')}">{links}</nav>
    <a class="language" href="{self.other}" lang="{self.t('zh-CN','en')}" hreflang="{self.t('zh-CN','en')}">{icon('language')}{self.t('中文', 'English')}</a>
    <button class="menu-toggle" aria-label="{self.t('Toggle menu', '切换菜单')}" aria-controls="nav" aria-expanded="false">{icon('menu')}{icon('close')}</button>
  </div>
</header>'''

    def title(self, text, link=''):
        return f'<div class="heading"><h2>{text}</h2><span class="rule"></span>{link}</div>'

    def identity(self):
        return f'<h1>{self.name} <span lang="{self.t("zh-CN","en")}">{escape(data["name"][self.t("zh", "en")])}</span></h1>'

    def hero(self):
        email = f'<a class="primary" href="mailto:{self.field("email")}">{icon("mail")}{self.t("Email", "邮件")}</a>' if data['email'] else ''
        return f'''
<section id="home" class="hero">
  <div class="landscape" aria-hidden="true"><img class="range" src="assets/images/range.webp" fetchpriority="high" alt=""><img class="trace" src="assets/images/trace.svg" alt=""></div>
  <div class="shell">
    <div class="intro">
      {self.identity()}
      <p class="role">{self.field('role')}</p>
      <p class="affiliation">{self.field('department')}<br>{self.field('university')}</p>
      <p class="bio">{self.field('intro')}</p>
      <div class="actions">
        {email}
        <a href="{self.scholar}">{icon('scholar')}{self.t('Google Scholar','谷歌学术')}</a>
        <a href="{self.field('orcid')}" aria-label="ORCID" title="ORCID">{icon('orcid')}ORCID</a>
      </div>
    </div>
  </div>
</section>'''

    def research(self):
        cards, panels = [], []
        for r in data['research']:
            key = valid_id(r)
            field = lambda k: self.field(k, r)
            files.add(f'assets/images/{key}-{self.lang}.svg')
            image = f'<img src="assets/images/{key}-{self.lang}.svg" width="480" height="218" alt="{field("alt")}">'
            cards.append(f'''
    <article><a class="card" href="#{key}">
      <div class="art">{image}</div>
      <h3>{field("title")}{icon("arrow")}</h3>
      <p>{field("summary")}</p>
    </a></article>''')
            panels.append(f'''
    <article class="topic" id="{key}">
      {image}
      <div class="topic-text">
        <a class="dismiss" href="#research" aria-label="{self.t("Close", "关闭")}">{icon("close")}</a>
        <span class="kicker">{field("title")}</span>
        <h3 id="{key}-question">{field("question")}</h3>
        <p>{field("details")}</p>
        <small><a href="{field("source")}">{field("credit")} {icon("out")}</a></small>
      </div>
    </article>''')
        return f'''
<section id="research" class="shell block">
  {self.title(self.t("Research Interests", "研究方向"))}
  <div class="cards">{"".join(cards)}</div>
  <div class="topics">{"".join(panels)}</div>
  <dialog class="reader"></dialog>
</section>'''

    def publication(self, p):
        f = lambda k: self.field(k, p)
        authors = ', '.join(f'<strong>{escape(a)}</strong>' if a == data['name']['en'] else escape(a) for a in p['authors'])
        issue = '(' + f('issue') + ')' if p.get('issue') else ''
        url = 'https://doi.org/' + f('doi')
        edu = f'<a href="{f("feature")}">{self.t("University feature", "中大报道")}{icon("out")}</a>' if p.get('feature') else ''
        label = self.t('Summary', '中文导读')
        actions = f'''
        <div class="paper-links">
          <details><summary>{label}{icon('down')}</summary><p>{f("summary")}</p></details>
          <a href="{url}" aria-label="DOI {f("doi")}">DOI{icon("out")}</a>
          <a download="{f("id")}.bib" href="citations/{f("id")}.bib" data-bib="{escape(bibtex(p))}">BibTeX{icon("download")}</a>{edu}
        </div>'''
        return f'''
    <article class="paper" id="{f("id")}">
      <div class="year">{f('year')}</div>
      <div class="citation">
        <h3 lang="en"><a href="{url}">{f("title")}</a></h3>
        <p lang="en" class="authors">{authors}</p>
        <p lang="en"><em>{f("journal")}</em> {f("volume")}{issue}, {f("pages")}</p>{actions}
      </div>
    </article>'''

    def publications(self):
        link = f'<a class="inline" href="{self.scholar}">Google Scholar {icon("out")}</a>'
        title = self.title(self.nav['publications'], link)
        papers = ''.join(self.publication(p) for p in data['publications'])
        return f'<section class="block shell" id="publications">{title}{papers}</section>'

    def experience(self):
        items = []
        for job in data['experience']:
            f = lambda k: self.field(k, job)
            items.append(f'''
      <li>
        <span class="period">{f("period")}</span>
        <div class="entry">
          <h3>{f("place")}</h3>
          <p class="position">{f("position")}</p>
          <p>{f("text")}</p>
        </div>
      </li>''')
        return f'''
<section class="block shell" id="experience">
  {self.title(self.t("Academic Journey", "学术经历"))}
  <ol class="timeline">{"".join(items)}</ol>
</section>'''

    def news(self):
        items = []
        for item in sorted(data['news'], key=lambda n: n['date'], reverse=True):
            stamp = item['date']
            when = date.fromisoformat(stamp + '-01')
            label = self.t(f'{calendar.month_abbr[when.month]} {when.year}', f'{when.year} 年 {when.month} 月')
            sentence = self.field('text', item)
            if item.get('link'):
                arrow = icon('arrow' if item['link'].startswith('#') else 'out')
                sentence = f'<a href="{self.field("link", item)}"><span>{sentence}</span>{arrow}</a>'
            items.append(f'<li><time datetime="{stamp}">{label}</time><div>{sentence}</div></li>')
        return f'''
<section class="block shell" id="news">
  {self.title(self.nav["news"])}
  <ol class="news">{"".join(items)}</ol>
</section>'''

    def contact_links(self):
        email = f'<a href="mailto:{self.field("email")}">{icon("mail")}{self.field("email")}</a>' if data['email'] else ''
        links = [('Google Scholar', self.scholar), ('ORCID', self.field('orcid')), ('GitHub', self.field('github'))]
        return '<div class="links">' + email + ''.join(f'<a href="{url}">{name}{icon("out")}</a>' for name, url in links) + '</div>'

    def contact(self):
        return f'''
<section id="contact">
  <div class="shell contact-inner">
    <img class="portrait" src="assets/images/fuer-yang.webp" width="120" height="120" alt="{self.name}">
    <div><h2>{self.nav["contact"]}</h2>
      <p>{self.field("department")} · {self.field("university")} · {self.field("location")}</p>
      {self.contact_links()}
    </div>
  </div>
</section>'''

    def render(self):
        alt = self.t('zh-CN', 'en')
        lang = self.t('en', 'zh-CN')
        title = self.t('Earthquake Geodesy & Seismology', '地震大地测量与地震学')
        person = {
            '@context': 'https://schema.org', '@type': 'Person', 'name': data['name'][self.lang],
            'alternateName': data['name'][alt[:2]], 'jobTitle': data['role'][self.lang],
            'affiliation': {'@type': 'CollegeOrUniversity', 'name': data['university'][self.lang]},
            'sameAs': [data[k] for k in ['scholar', 'orcid', 'github']],
            'knowsAbout': [item['title'][self.lang] for item in data['research']]
        }
        body = self.hero() + self.research() + self.publications() + self.experience() + self.news() + self.contact()
        return f'''<!doctype html>
<!-- Generated by build.py. Edit content.json to update both languages. -->
<html lang="{lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{self.name} | {title}</title>
  <meta name="description" content="{self.name} · {self.field('role')} · {self.field('university')}. {self.field('intro')}">
  <meta name="theme-color" content="#ffffff">
  <link rel="icon" type="image/svg+xml" href="assets/images/mark.svg">
  <link rel="alternate" hreflang="{lang}" href="{self.path}">
  <link rel="alternate" hreflang="{alt}" href="{self.other}">
  <link rel="stylesheet" href="assets/css/styles.css">
  <script type="application/ld+json">{json.dumps(person, ensure_ascii=False).replace('<', '&lt;')}</script>
  <script defer src="assets/js/main.js"></script>
  <noscript><style>.menu-toggle{{display:none}}@media(max-width:900px){{.bar{{position:static}}.headinner{{height:auto;flex-wrap:wrap;padding:12px 0}}#nav{{display:flex;flex-wrap:wrap;position:static;order:3;padding:0;box-shadow:none;gap:0 14px}}}}</style></noscript>
</head>
<body class="homepage" id="top">
{self.header()}
<main id="main">
{body}
</main>
<footer><div class="shell"><span>© {date.today().year} {self.name}</span>
  <a class="inline" href="#top">{self.t('Back to top', '返回顶部')}{icon('up')}</a>
</div></footer>
</body>
</html>'''


def main():
    keys = [valid_id(o) for o in data['research'] + data['publications']]
    if len(keys) != len(set(keys)):
        raise ValueError('Duplicate id in content.json')
    targets = {valid_id(o) for o in data['research']} | set(Page('en').nav) | set(keys)
    for news in data['news']:
        link = news.get('link', '')
        if link and not (link.startswith('https://') or (link.startswith('#') and link[1:] in targets)):
            raise ValueError('请检查动态中的链接 ' + link)
    for paper in data['publications']:
        if not paper['doi'].startswith('10.') or '/' not in paper['doi']:
            raise ValueError('请填写 DOI 编号 ' + paper['id'])
    pages = [Page(lang) for lang in ('en', 'zh')]
    rendered = {page.path: page.render() for page in pages}
    for name in files - {'assets/images/trace.svg'}:
        if not (ROOT / name).is_file():
            raise FileNotFoundError(name)
    waveform()
    for p in data['publications']:
        write('citations/' + valid_id(p) + '.bib', bibtex(p))
    for path, html in rendered.items():
        write(path, html)
    files.add('404.html')
    for name in files:
        if not (ROOT / name).is_file():
            raise FileNotFoundError(name)
    upload = ROOT / 'Fuer-Yang-website.zip'
    with ZipFile(upload.with_suffix('.tmp'), 'w', compression=ZIP_DEFLATED) as package:
        for name in sorted(files):
            package.write(ROOT / name, name)
    upload.with_suffix('.tmp').replace(upload)
    print(f'Updated {len(files)} files. Upload archive: {upload.name}')


if __name__ == '__main__':
    main()
