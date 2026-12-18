import json, re, sys, os, html
sys.path.insert(0, '/tmp/luprodo_rules_scripts')
from page_text import page_text
D = '/tmp/luprodo_rules_scripts/catalog/'
cards = json.load(open(D + 'next_spells.json'))['cards']
SRC = {304: 'FRHoF', 306: 'EFA', 315: 'AU', 318: 'WOW'}
files = os.listdir(D + 'pages')
for c in cards:
    s = c['filter_source'][0]
    if s == 301: continue
    slug = c['link'].strip('/').split('/')[-1]
    cand = [f for f in files if slug in f]
    if not cand:
        tail = slug.split('-', 1)[-1]
        cand = [f for f in files if f.endswith(tail + '.html') and 'spell' in f]
    t = page_text(D + 'pages/' + cand[0]) if cand else '??'
    k = t.find('Классы:')
    desc = t[k + 7:] if k >= 0 else t
    ct = re.search(r'Время сотворения: (.*?) Дистанция', t)
    print(f"{SRC[s]}|{c['title_en']}|L{c['level']}|{(ct.group(1) if ct else '')[:25]}|{desc[:210]}")
