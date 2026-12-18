import json,re,sys
src=open(sys.argv[1]).read().split("\n")
d=json.load(open('/tmp/luprodo_rules_scripts/mi.json'))
a,b=int(sys.argv[2]),int(sys.argv[3])
for i,o in enumerate(d[a:b],a):
    s=o['line']; body=[]
    for l in src[s:s+200]:
        if l.startswith('### ') and body: break
        if l.startswith('|') or l.startswith('_') and l.strip().endswith('_') and len(body)<2: continue
        body.append(l)
    t=re.sub(r'\s+',' ',' '.join(body)).strip()
    t=t.replace('_','').replace('**','')
    print(f"{i} {o['name']}: {t[150:560]}")
