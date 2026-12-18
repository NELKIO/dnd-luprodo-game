import sys, glob, yaml, re, collections, csv
S, CSV = sys.argv[1], sys.argv[2]
def norm(n): return re.sub(r'[^a-z0-9]', '', n.lower())
names = {}
acts = collections.Counter()
per = {}
for f in glob.glob(S + '/**/*.yml', recursive=True):
    if f.endswith('_folder.yml'): continue
    d = yaml.safe_load(open(f))
    if d.get('type') != 'spell': continue
    names[norm(d['name'])] = d['name']
    al = [a['type'] for a in (d['system'].get('activities') or {}).values()]
    for a in al: acts[a] += 1
    per[d['name']] = al
srd = {norm(r['name']): r['name'] for r in csv.DictReader(open(CSV))}
print('foundry spells', len(names))
print('only foundry', sorted(names[k] for k in set(names) - set(srd)))
print('only srd', sorted(srd[k] for k in set(srd) - set(names)))
print('activity types', acts)
print('no activities', sum(1 for v in per.values() if not v))
for n in ['Fireball', 'Hex', 'Polymorph', 'Find Familiar', 'Wish', 'Counterspell', 'Haste', 'Spirit Guardians']:
    print(n, per.get(n))
