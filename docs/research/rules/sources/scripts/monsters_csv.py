import re, sys, csv, json
md_path, bits_path, o5_path, out_path = sys.argv[1:5]
lines = open(md_path).read().split("\n")
SIZES = ["Tiny","Small","Medium","Large","Huge","Gargantuan"]
TYPES = ["Aberration","Beast","Celestial","Construct","Dragon","Elemental","Fey","Fiend","Giant","Humanoid","Monstrosity","Ooze","Plant","Undead"]
# chapter boundaries
chap = []
for i,l in enumerate(lines):
    if l.startswith("# "): chap.append((i,l[2:].strip()))
def chapter_of(i):
    c = None
    for s,n in chap:
        if s <= i: c = n
    return c
rows = []
for i,l in enumerate(lines):
    m = re.match(r"^(#{2,6}) (.+?)\s*$", l)
    if not m: continue
    name = m.group(2).strip().strip("*_ ")
    # look ahead for italic header line
    j = i+1
    while j < len(lines) and lines[j].strip()=="" : j+=1
    if j>=len(lines): continue
    hdr = lines[j].strip()
    if name in ("Actions","Bonus Actions","Reactions","Traits","Legendary Actions"): continue
    if not re.match(r"^_(Tiny|Small|Medium|Large|Huge|Gargantuan)\b", hdr): continue
    # need AC within next 8 lines
    block = lines[j+1:j+40]
    btxt = "\n".join(block)
    if "**AC**" not in btxt: continue
    h = hdr.strip("_ ")
    # e.g. "Large Aberration, Lawful Evil" or "Medium or Small Humanoid (Wizard), Neutral"
    try:
        left, align = h.rsplit(",",1)
    except ValueError:
        left, align = h, ""
    size = " or ".join([s for s in SIZES if re.search(r"\b"+s+r"\b", left)])
    typ = ""
    for t in TYPES:
        if re.search(r"\b"+t+r"s?\b", left): typ = t; break
    tags = re.findall(r"\(([^)]*)\)", left)
    def grab(key):
        mm = re.search(r"\*\*"+key+r"\*\*\s*(.+)", btxt)
        return mm.group(1).strip() if mm else ""
    ac = grab("AC"); init = grab("Initiative"); hp = grab("HP"); speed = grab("Speed"); cr = grab("CR")
    hpn = re.match(r"(\d+)\s*(?:\(([^)]*)\))?", hp)
    crm = re.match(r"([\d/]+|None)\s*\((?:XP )?([\d,]+)(?: XP)?(?:, or ([\d,]+) in lair)?; PB ([^)]*)\)", cr)
    rows.append(dict(
        name=name, size=size, type=typ, tags=";".join(tags), alignment=align.strip(),
        ac=re.match(r"(\d+)", ac).group(1) if re.match(r"(\d+)", ac) else ac, ac_note=re.sub(r"^\d+\s*","",ac),
        initiative=init, hp=hpn.group(1) if hpn else hp, hit_dice=(hpn.group(2) or "") if hpn else "",
        speed=speed, cr=crm.group(1) if crm else cr, xp=(crm.group(2).replace(",","") if crm else ""),
        xp_lair=(crm.group(3) or "").replace(",","") if crm else "", pb=crm.group(4) if crm else "",
        legendary="Y" if "Legendary Actions" in "\n".join(lines[j:j+120]).split("\n## ")[0] else "N",
        chapter=chapter_of(i), md_line=i+1))
# dedupe same name+chapter (keep first)
seen=set(); out=[]
for r in rows:
    k=(r["name"],r["chapter"])
    if k in seen: continue
    seen.add(k); out.append(r)
# legendary detection crude: recompute per block until next stat block heading
starts=[r["md_line"]-1 for r in out]+[len(lines)]
for idx,r in enumerate(out):
    seg="\n".join(lines[starts[idx]:starts[idx+1]])
    r["legendary"]="Y" if re.search(r"#### Legendary Actions|Legendary Action Uses", seg) else "N"
    r["legendary_resistance"]="Y" if "Legendary Resistance" in seg else "N"
fields=["name","size","type","tags","alignment","cr","xp","xp_lair","pb","ac","ac_note","hp","hit_dice","initiative","speed","legendary","legendary_resistance","chapter","md_line"]
with open(out_path,"w",newline="") as f:
    w=csv.DictWriter(f,fieldnames=fields); w.writeheader()
    for r in out: w.writerow({k:r.get(k,"") for k in fields})
mon=[r for r in out if r["chapter"]=="Monsters A-Z"]
print("total statblocks",len(out),"in Monsters A-Z",len(mon))
from collections import Counter
print(Counter(r["chapter"] for r in out))
bits=json.load(open(bits_path)); o5=json.load(open(o5_path))
bn={b["name"] for b in bits}; on={o["fields"]["name"] for o in o5}
mn={r["name"] for r in out}
print("in md not in 5ebits:", sorted(mn-bn)[:60])
print("in 5ebits not in md:", sorted(bn-mn)[:60])
print("in md not in open5e:", len(mn-on), sorted(mn-on)[:60])
print("in open5e not in md:", sorted(on-mn)[:60])
# compare CR/HP/AC with 5e-bits
bd={b["name"]:b for b in bits}
diff=0
for r in mon:
    b=bd.get(r["name"])
    if not b: continue
    from fractions import Fraction
    bcr=b["challenge_rating"]; 
    try: rc=float(Fraction(r["cr"]))
    except: rc=None
    bac=b["armor_class"][0]["value"] if isinstance(b["armor_class"],list) else b["armor_class"]
    if rc!=bcr or str(b["hit_points"])!=r["hp"] or str(bac)!=r["ac"]:
        diff+=1
        if diff<=15: print("DIFF",r["name"],"md",r["cr"],r["hp"],r["ac"],"bits",bcr,b["hit_points"],bac)
print("diffs",diff)
