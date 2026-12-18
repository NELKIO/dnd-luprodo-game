import json, sys, re
S=sys.argv[1]; md=open(sys.argv[2]).read().split("\n")
B=f"{S}/5e-bits_5e-srd-api/packages/5e-database/src/2024/en"; O=f"{S}/open5e_open5e-api/data/v2/wizards-of-the-coast/srd-2024"
srd={}
for l in md[5664:5714]:
    c=[x.strip() for x in l.strip().strip("|").split("|")]
    if len(c)==6 and c[1] and not c[1].startswith("-") and c[1]!="Damage":
        srd[c[0]]=dict(dmg=c[1],props=c[2],mastery=c[3],wt=c[4],cost=c[5])
print("SRD weapons",len(srd))
eq={e["name"]:e for e in json.load(open(f"{B}/5e-SRD-Equipment.json"))}
for n,w in srd.items():
    e=eq.get(n)
    if not e: print("5ebits missing",n); continue
    d=e.get("damage",{}); dd=f'{d.get("damage_dice","")} {d.get("damage_type",{}).get("name","")}'.strip()
    m=(e.get("mastery") or {}).get("name")
    issues=[]
    if dd!=w["dmg"]: issues.append(f"dmg {dd}!={w['dmg']}")
    if m!=w["mastery"]: issues.append(f"mastery {m}!={w['mastery']}")
    wt=e.get("weight"); 
    cost=f'{e["cost"]["quantity"]} {e["cost"]["unit"].upper()}'
    if cost.replace(",","")!=w["cost"].replace(",",""): issues.append(f"cost {cost}!={w['cost']}")
    if issues: print("5ebits",n,issues)
ow={x["fields"]["name"]:x["fields"] for x in json.load(open(f"{O}/Weapon.json"))}
pa=json.load(open(f"{O}/WeaponPropertyAssignment.json"))
from collections import defaultdict
props=defaultdict(list)
for a in pa:
    f=a["fields"]; props[f["weapon"]].append((f["property"], f.get("detail")))
print(json.dumps(list(ow.values())[0])[:500])
okey={x["fields"]["name"]:x["pk"] for x in json.load(open(f"{O}/Weapon.json"))}
for n,w in srd.items():
    f=ow.get(n)
    if not f: print("open5e missing",n); continue
    dd=f'{f.get("damage_dice")} {str(f.get("damage_type","")).replace("srd-2024_","").title()}'
    mast=[p for p,_ in props[okey[n]] if p.replace("srd-2024_","").title() in ["Cleave","Graze","Nick","Push","Sap","Slow","Topple","Vex"]]
    m=[p.replace("srd-2024_","").title() for p in mast]
    issues=[]
    if dd!=w["dmg"]: issues.append(f"dmg {dd}!={w['dmg']}")
    if m!=[w["mastery"]]: issues.append(f"mastery {m}!={w['mastery']}")
    if issues: print("open5e",n,issues)
