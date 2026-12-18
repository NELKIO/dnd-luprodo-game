"""Build full-content catalog CSVs from next.dnd.su metadata (fetched to /tmp) + SRD 5.2.1 + bg3.wiki.
Run: python3 -I /tmp/luprodo_rules_scripts/build_catalog.py <out_dir>
Only names, facts and own-words summaries are written; no rulebook text.
"""
import csv, json, os, re, sys
sys.path.insert(0, '/tmp/luprodo_rules_scripts')
from page_text import page_text
from sum_spells_phb import SUM as SP_PHB
from sum_spells_supp import SUM as SP_SUPP
from sum_feats import FEAT
from sum_subclasses import SUB
from sum_species import SPEC

OUT = sys.argv[1]
D = '/tmp/luprodo_rules_scripts/catalog/'
SRD_SPELLS = ('/Users/luka/proga/projects/games/luprodo_dnd/docs/research/rules/sources/'
              '5e-bits_5e-srd-api/packages/5e-database/src/2024/en/5e-SRD-Spells.json')
SRC = {301: 'XPHB', 304: 'FRHoF', 306: 'EFA', 308: 'ABH', 309: 'LFL', 313: 'RHTW', 315: 'AU', 318: 'WOW'}
SRC_STR = {"Player's Handbook 2024": 'XPHB', 'Forgotten Realms: Heroes of Faerun': 'FRHoF',
           'Eberron: Forge of the Artificer': 'EFA', 'Ravenloft: The Horrors Within': 'RHTW',
           'Arcana Unleashed': 'AU', 'World of Warcraft': 'WOW'}
SCHOOL = {'Воплощение': 'Evocation', 'Иллюзия': 'Illusion', 'Некромантия': 'Necromancy',
          'Ограждение': 'Abjuration', 'Очарование': 'Enchantment', 'Преобразование': 'Transmutation',
          'Призыв': 'Conjuration', 'Прорицание': 'Divination'}
CLS = {12: 'Bard', 13: 'Cleric', 16: 'Paladin', 17: 'Ranger', 19: 'Sorcerer', 20: 'Warlock', 21: 'Wizard',
       22: 'Druid', 23: 'Artificer', 24: 'WoW:Evoker', 25: 'WoW:Death Knight', 26: 'WoW:Demon Hunter',
       27: 'WoW:Druid', 28: 'WoW:Hunter', 29: 'WoW:Paladin', 30: 'WoW:Priest', 31: 'WoW:Mage', 35: 'WoW:Warlock'}
RENAME = {"Melf's Acid Arrow": 'Acid Arrow', "Bigby's Hand": 'Arcane Hand', "Mordenkainen's Sword": 'Arcane Sword',
          "Nystul's Magic Aura": "Arcanist's Magic Aura", "Evard's Black Tentacles": 'Black Tentacles',
          "Mordenkainen's Faithful Hound": 'Faithful Hound', "Tenser's Floating Disk": 'Floating Disk',
          "Otiluke's Freezing Sphere": 'Freezing Sphere', "Tasha's Hideous Laughter": 'Hideous Laughter',
          "Drawmij's Instant Summons": 'Instant Summons', "Otto's Irresistible Dance": 'Irresistible Dance',
          "Mordenkainen's Magnificent Mansion": 'Magnificent Mansion',
          "Mordenkainen's Private Sanctum": 'Private Sanctum', "Otiluke's Resilient Sphere": 'Resilient Sphere',
          "Leomund's Secret Chest": 'Secret Chest', "Rary's Telepathic Bond": 'Telepathic Bond',
          "Leomund's Tiny Hut": 'Tiny Hut'}
PI_RE = re.compile(r"Bigby|Drawmij|Evard|Jallarzi|Leomund|Melf|Mordenkainen|Nystul|Otiluke|Otto|Rary|Tasha|"
                   r"Tenser|Yolande|Alustriel|Elminster|Laeral|Simbul|Sylun|Songal|Deryan|Mystra|Hadar|Agathys|"
                   r"Spellfire|Gul'dan|Ursoc", re.I)


def norm(s):
    s = s.replace('’', "'").replace('‘', "'").strip()
    return s


def key(s):
    s = norm(s).lower()
    for a, b in (('armour', 'armor'), ('favour', 'favor'), ('colour', 'color'), ('valour', 'valor')):
        s = s.replace(a, b)
    return re.sub(r'\s+', ' ', s)


def write(name, header, rows):
    p = os.path.join(OUT, name)
    with open(p, 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)
    print('wrote', p, len(rows))


# ---------------- spells ----------------
srd = {key(x['name']): x for x in json.load(open(SRD_SPELLS))}
bg3 = json.load(open(D + 'bg3_spells_by_section.json'))
BG3_ALIAS = {'bone chill': 'chill touch', 'enhance leap': 'jump', 'blindness': 'blindness/deafness',
             'branding smite': 'shining smite', 'grant flight': 'fly',
             'conjure minor elemental': 'conjure minor elementals',
             'conjure woodland being': 'conjure woodland beings', 'enlarge': 'enlarge/reduce',
             'reduce': 'enlarge/reduce'}
bg3_player, bg3_npc = set(), set()
for sec, names in bg3.items():
    tgt = bg3_player if (sec == 'Cantrips' or re.match(r'Level_[1-6]_spells', sec)) else bg3_npc
    for n in names:
        if n in ('Spell Slots', 'items'):
            continue
        k = key(n)
        tgt.add(BG3_ALIAS.get(k, k))


def ct_supp(ru):
    ru = ru.strip()
    if ru.startswith('Бонусное действие, соверш'):
        return 'Bonus Action (after hit)'
    if ru.startswith('Реакция'):
        return 'Reaction'
    m = {'Действие': 'Action', 'Бонусное действие': 'Bonus Action', 'Действие или Ритуал': 'Action or Ritual',
         '1 час или Ритуал': '1 hour or Ritual', '10 минут или Ритуал': '10 minutes or Ritual',
         '10 минут': '10 minutes', '1 минута': '1 minute', '1 час': '1 hour'}
    return m.get(ru, ru)


def ct_srd(s):
    if s.startswith('Bonus Action, which'):
        return 'Bonus Action (trigger)'
    if s.startswith('Reaction, which'):
        return 'Reaction'
    return s


CT_CAT = {'action': 'Action', 'bonus': 'Bonus Action', 'reaction': 'Reaction', 'minute': '1+ minute',
          'hour': '1+ hour'}
# supplement casting times from page text
files = os.listdir(D + 'pages')
cards = json.load(open(D + 'next_spells.json'))['cards']
supp_ct = {}
for c in cards:
    if c['filter_source'][0] == 301:
        continue
    slug = c['link'].strip('/').split('/')[-1]
    cand = [f for f in files if slug in f] or \
           [f for f in files if f.endswith(slug.split('-', 1)[-1] + '.html') and 'spell' in f]
    if cand:
        t = page_text(D + 'pages/' + cand[0])
        m = re.search(r'Время сотворения: (.*?) Дистанция', t)
        if m:
            supp_ct[c['link']] = ct_supp(m.group(1))

spell_rows, miss_sum, unverified = [], [], []
matched_bg3 = set()
for c in cards:
    en = norm(c['title_en'])
    src = SRC[c['filter_source'][0]]
    srd_name = RENAME.get(en, '') if src == 'XPHB' else ''
    s_entry = srd.get(key(srd_name or en)) if src == 'XPHB' else None
    in_srd = 'Y' if s_entry else 'N'
    if s_entry:
        ct = ct_srd(s_entry['casting_time'])
    elif c['link'] in supp_ct:
        ct = supp_ct[c['link']]
    else:
        ct = CT_CAT.get((c.get('filter_casttime') or [''])[0], '')
    k = key(en)
    if src == 'WOW' and k == 'find steed':
        in_bg3 = 'N'
    elif k in bg3_player:
        in_bg3 = 'Y-2014'; matched_bg3.add(k)
    elif k in bg3_npc:
        in_bg3 = 'NPC'; matched_bg3.add(k)
    else:
        in_bg3 = 'N'
    pi = 'Y' if (PI_RE.search(en) or src == 'WOW') else 'N'
    summ = (SP_PHB if src == 'XPHB' else SP_SUPP).get(en, '')
    if not summ:
        miss_sum.append(en)
    classes = ';'.join(CLS.get(i, str(i)) for i in sorted(c['filter_class'],
                                                           key=lambda i: (i >= 24, CLS.get(i, ''))))
    prio = 1 if in_bg3 == 'Y-2014' else (2 if src == 'XPHB' else 3)
    spell_rows.append([en, c['title'], srd_name, c['level'], SCHOOL.get(c['school'], c['school']), ct,
                       'Y' if c.get('filter_ritual') == ['2'] else 'N',
                       'Y' if c.get('filter_concentration') == ['2'] else 'N',
                       classes, src, in_srd, in_bg3, pi, summ, prio])
spell_rows.sort(key=lambda r: (r[3], r[0], r[9]))
write('spells_full_index.csv', ['name_en', 'name_ru', 'srd_name', 'level', 'school', 'casting_time', 'ritual',
                                'concentration', 'classes', 'source', 'in_srd', 'in_bg3', 'name_has_pi_risk',
                                'summary', 'bg3_priority'], spell_rows)
srd_hit = {key(r[2] or r[0]) for r in spell_rows if r[10] == 'Y'}
print('SRD spells not matched:', sorted(set(srd) - srd_hit))
print('BG3 player spells not in 2024 catalog:', sorted(bg3_player - matched_bg3))
print('missing spell summaries:', miss_sum)

# ---------------- feats ----------------
fcards = json.load(open(D + 'next_feats.json'))['cards']
CAT = {'origin': 'Origin', 'general': 'General', 'fighting_style': 'Fighting Style', 'epic_boon': 'Epic Boon',
       'dragonmark': 'Dragonmark', 'dark_gift': 'Dark Gift'}
SRD_FEATS = {'Alert', 'Magic Initiate', 'Savage Attacker', 'Skilled', 'Ability Score Improvement', 'Grappler',
             'Archery', 'Defense', 'Great Weapon Fighting', 'Two-Weapon Fighting', 'Boon of Combat Prowess',
             'Boon of Dimensional Travel', 'Boon of Fate', 'Boon of Irresistible Offense', 'Boon of Spell Recall',
             'Boon of the Night Spirit', 'Boon of Truesight'}
BG3_FEATS = {'Ability Score Improvement': 'BG3: Ability Improvement', 'Actor': '', 'Alert': '', 'Athlete': '',
             'Charger': '', 'Crossbow Expert': '', 'Defensive Duelist': 'BG3: Defensive Duellist',
             'Dual Wielder': '', 'Durable': '', 'Elemental Adept': '', 'Great Weapon Master': '',
             'Heavily Armored': '', 'Heavy Armor Master': '', 'Lightly Armored': '', 'Lucky': '',
             'Mage Slayer': '', 'Magic Initiate': '', 'Medium Armor Master': '', 'Moderately Armored': '',
             'Polearm Master': '', 'Resilient': '', 'Ritual Caster': '', 'Savage Attacker': '', 'Sentinel': '',
             'Sharpshooter': '', 'Shield Master': '', 'Skilled': '', 'Spell Sniper': '', 'Tavern Brawler': '',
             'Tough': '', 'War Caster': '', 'Weapon Master': '', 'Speedy': 'BG3 analog: Mobile',
             'Archery': 'BG3: class Fighting Style', 'Defense': 'BG3: class Fighting Style (Defence)',
             'Dueling': 'BG3: class Fighting Style (Duelling)',
             'Great Weapon Fighting': 'BG3: class Fighting Style', 'Protection': 'BG3: class Fighting Style',
             'Two-Weapon Fighting': 'BG3: class Fighting Style'}
FEAT_PI = re.compile(r"Dragon Initiate|Enclave|Harper|Lords|Purple Dragon|Spellfire|Gauntlet|Zhentarim|Mythal|"
                     r"Dragonscarred|Order's Resilience|Mark|Dragonmark|Siberys|Shadowmoor|Arathi", re.I)
feat_rows, miss_feat = [], []
ru2en_feat = {}
for c in fcards:
    en = norm(c['title_en'])
    ru2en_feat[c['title']] = en
    src = SRC[c['filter_source'][0]]
    cat = CAT[c['filter_category'][0]]
    pre, rep, summ = FEAT.get(en, ('', '', ''))
    if not summ:
        miss_feat.append(en)
    in_srd = 'Y' if (src == 'XPHB' and en in SRD_FEATS) else 'N'
    in_bg3 = 'Y-2014' if (src == 'XPHB' and en in BG3_FEATS) else 'N'
    note = BG3_FEATS.get(en, '') if src == 'XPHB' else ''
    if src == 'XPHB' and en == 'Musician':
        note = 'weak BG3 analog: Performer'
    if note:
        summ = f'{summ} ({note})'
    pi = 'Y' if (FEAT_PI.search(en) or src == 'WOW') else 'N'
    if en in ('Inscription Adept', 'Clearcasting', 'Fingers of Frost', 'Hot Streak', 'Elusive Brawler',
              'Enveloping Mist', 'Fists of Fury', 'Stagger and Sway'):
        pi = 'N'  # generic names even though printed in the WoW book
    prio = 1 if in_bg3 == 'Y-2014' else (2 if src == 'XPHB' else 3)
    feat_rows.append([en, c['title'], cat, pre, rep, src, in_srd, in_bg3, pi, summ, prio])
order = {'XPHB': 0, 'FRHoF': 1, 'EFA': 2, 'RHTW': 3, 'ABH': 4, 'LFL': 5, 'AU': 6, 'WOW': 7}
corder = {'Origin': 0, 'General': 1, 'Fighting Style': 2, 'Epic Boon': 3, 'Dragonmark': 4, 'Dark Gift': 5}
feat_rows.sort(key=lambda r: (order[r[5]], corder[r[2]], r[0]))
write('feats_index.csv', ['name_en', 'name_ru', 'category', 'prerequisite', 'repeatable', 'source', 'in_srd',
                          'in_bg3', 'name_has_pi_risk', 'summary', 'bg3_priority'], feat_rows)
print('missing feat data:', miss_feat)

# ---------------- subclasses ----------------
CLASS = {'artificer': ('Artificer', 'Артефактор'), 'barbarian': ('Barbarian', 'Варвар'), 'bard': ('Bard', 'Бард'),
         'cleric': ('Cleric', 'Жрец'), 'druid': ('Druid', 'Друид'), 'fighter': ('Fighter', 'Воин'),
         'monk': ('Monk', 'Монах'), 'paladin': ('Paladin', 'Паладин'), 'ranger': ('Ranger', 'Следопыт'),
         'rogue': ('Rogue', 'Плут'), 'sorcerer': ('Sorcerer', 'Чародей'), 'warlock': ('Warlock', 'Колдун'),
         'wizard': ('Wizard', 'Волшебник')}
SRD_SUB = {'Path of the Berserker', 'College of Lore', 'Life Domain', 'Circle of the Land', 'Champion',
           'Warrior of the Open Hand', 'Oath of Devotion', 'Hunter', 'Thief', 'Draconic Sorcery', 'Fiend Patron',
           'Evoker'}
raw = json.load(open(D + 'subclasses_raw.json'))
sub_rows, miss_sub = [], []
for s in raw:
    if s['homebrew'] or s['cls'] == 'pugilist' or s['code'] == 'subclass.cosmic':
        continue
    code = s['code'].replace('subclass.', '')
    d = SUB.get(code)
    if not d:
        miss_sub.append(code); continue
    src = SRC_STR.get(s['source'], s['source'])
    ce, cr = CLASS[s['cls']]
    in_srd = 'Y' if (src == 'XPHB' and d['en'] in SRD_SUB) else 'N'
    prio = 1 if d['bg3'] == 'Y-2014' else (2 if src == 'XPHB' else 3)
    summ = d['summary'] + (f" ({d['note']})" if d['note'] and d['note'] != 'WoW' else '')
    sub_rows.append([ce, cr, d['en'], s['ru'], src, in_srd, d['bg3'], d['pi'], 3, d['roles'], summ, prio])
for code, ru in (('specialization.blood', 'Кровь'), ('specialization.Frost', 'Лёд'),
                 ('specialization.unholy', 'Нечестивость')):
    d = SUB[code]
    sub_rows.append(['Death Knight (WoW class)', 'Рыцарь смерти', d['en'], ru, 'WOW', 'N', 'N', 'Y', '',
                     d['roles'], d['summary'], 3])
sub_rows.sort(key=lambda r: (r[0], order.get(r[4], 9), r[2]))
write('subclasses_index.csv', ['class_en', 'class_ru', 'subclass_en', 'subclass_ru', 'source', 'in_srd', 'in_bg3',
                               'name_has_pi_risk', 'level_gained', 'role_tags', 'key_features_summary',
                               'bg3_priority'], sub_rows)
print('missing subclass data:', miss_sub)

# ---------------- species ----------------
SIZE = {'Средний': 'Medium', 'Маленький': 'Small'}
CTYPE = {'Гуманоид': 'Humanoid', 'Фея': 'Fey', 'Аберрация': 'Aberration', 'Конструкт': 'Construct',
         'Нежить': 'Undead'}
SRD_SPECIES = {'Dragonborn', 'Dwarf', 'Elf', 'Gnome', 'Goliath', 'Halfling', 'Human', 'Orc', 'Tiefling'}
links = [l.strip() for l in open(D + 'species_links.txt') if l.strip()]
texts = [l.rstrip('\n') for l in open(D + 'species_text.txt') if l.strip()]
html_s = open(D + 'next_species.html').read()
sp_rows = []
for link, t in zip(links, texts):
    d = SPEC[link]
    m = re.search(r'href="' + re.escape(link) + r'"[^>]*>\s*(?:<[^>]+>\s*)*([^<]+?)\s*<', html_s)
    ru = m.group(1).strip() if m else ''
    ms = re.search(r'Размер: (.*?) Скорость', t)
    sizes = [SIZE[w] for w in ('Средний', 'Маленький') if ms and w in ms.group(1)]
    sp = re.search(r'Скорость: (\d+)', t)
    ctype = re.search(r'Тип существа: (\S+)', t)
    in_srd = 'Y' if (d['src'] == 'XPHB' and d['en'] in SRD_SPECIES) else 'N'
    sp_rows.append([d['en'], ru, d['src'], in_srd, d['bg3'], ' or '.join(sizes), sp.group(1) if sp else '',
                    CTYPE.get(ctype.group(1), ctype.group(1)) if ctype else '', d['lineages'], d['summary'],
                    d['pi']])
write('species_index.csv', ['name_en', 'name_ru', 'source', 'in_srd', 'in_bg3', 'size', 'speed', 'creature_type',
                            'lineages_subchoices', 'key_traits_summary', 'name_has_pi_risk'], sp_rows)

# ---------------- backgrounds ----------------
bf = json.load(open(D + 'bg_filters.json'))
items = json.load(open(D + 'bg_items.json'))
AB = {'1': 'Str', '2': 'Dex', '3': 'Con', '4': 'Int', '5': 'Wis', '6': 'Cha'}
SK = {'10': 'Acrobatics', '11': 'Investigation', '12': 'Athletics', '13': 'Perception', '14': 'Survival',
      '15': 'Performance', '16': 'Intimidation', '17': 'History', '18': 'Sleight of Hand', '19': 'Arcana',
      '20': 'Medicine', '21': 'Deception', '22': 'Nature', '23': 'Insight', '24': 'Religion', '25': 'Stealth',
      '26': 'Persuasion', '27': 'Animal Handling'}
TOOL = {'11': "Thieves' Tools", '13': 'Disguise Kit', '14': 'Gaming Set', '15': "Calligrapher's Supplies",
        '16': "Mason's Tools", '17': "Cartographer's Tools", '18': "Leatherworker's Tools", '19': "Smith's Tools",
        '20': 'Musical Instrument', '21': "Navigator's Tools", '24': "Carpenter's Tools", '25': "Cook's Utensils",
        '26': "Woodcarver's Tools", '29': "Glassblower's Tools", '30': "Weaver's Tools", '31': 'Herbalism Kit',
        '33': 'Forgery Kit', '34': "Painter's Supplies", '35': "Jeweler's Tools"}
featid = {str(x['value']): ru2en_feat.get(x['title'], x['title']) for x in bf['feat'][0]['list']}
MI = {'Acolyte': 'Magic Initiate (Cleric)', 'Guide': 'Magic Initiate (Druid)', 'Sage': 'Magic Initiate (Wizard)'}
SRD_BG = {'Acolyte', 'Criminal', 'Sage', 'Soldier'}
BG3_BG = {'Acolyte': '', 'Charlatan': '', 'Criminal': '', 'Entertainer': '', 'Noble': '', 'Sage': '',
          'Soldier': '', 'Artisan': 'BG3 analog: Guild Artisan', 'Haunted One': 'BG3: Dark Urge only'}
BG_PI = re.compile(r"Ninth Quill|Crucible|Sheltering Hands|Horizon Weaver|Covenant of the Grave|Phantasmic Circus|"
                   r"Bejeweled Conclave|Cosmic Dawn|House |Harper|Lords|Shadowmasters|Dragon Cult|Zhentarim|"
                   r"Flaming Fist|Purple Dragon|Moonwell|Spellfire|Mulhorand|Rashemi|Gauntlet|Emerald Enclave|"
                   r"Mythal|Chondath|Lorwyn|Shadowmoor")
s = open(D + 'next_backgrounds.html').read()
lst = re.findall(r'data-search=.([^\'"]*).\s+data-id="(\d+)"\s+data-source="(\d+)"', s)
bg_rows = []
for search, bid, srcid in lst:
    ru, en = [x for x in search.split(',') if x][:2]
    en = norm(en)
    it = items.get(bid, {})
    src = SRC[int(srcid)]
    feat = '; '.join(featid.get(f, f) for f in it.get('feat', []) if f != '0')
    if src == 'XPHB' and en in MI:
        feat = MI[en]
    tools = it.get('tools', [])
    tool = (' or '.join(TOOL.get(x, x) for x in tools)) if len(tools) > 1 else (TOOL.get(tools[0], tools[0]) if tools else '')
    if src == 'XPHB' and en == 'Artisan':
        tool = "Artisan's Tools (choice)"
    in_bg3 = 'Y-2014' if (src in ('XPHB', 'RHTW') and en in BG3_BG and (en != 'Haunted One' or src == 'RHTW')) else 'N'
    bg_rows.append([en, ru, src, 'Y' if (src == 'XPHB' and en in SRD_BG) else 'N', in_bg3,
                    'Y' if BG_PI.search(en) else 'N', '/'.join(AB[a] for a in it.get('abilities', [])), feat,
                    ', '.join(SK.get(x, x) for x in it.get('skills', [])), tool, BG3_BG.get(en, '') if in_bg3 != 'N' else ''])
bg_rows.sort(key=lambda r: (order[r[2]], r[0]))
write('backgrounds_index.csv', ['name_en', 'name_ru', 'source', 'in_srd', 'in_bg3', 'name_has_pi_risk',
                                'ability_scores', 'origin_feat', 'skills', 'tool', 'bg3_note'], bg_rows)
