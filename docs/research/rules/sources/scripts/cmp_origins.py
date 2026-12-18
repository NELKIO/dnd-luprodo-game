import json, sys
S=sys.argv[1]; B=f"{S}/5e-bits_5e-srd-api/packages/5e-database/src/2024/en"; O=f"{S}/open5e_open5e-api/data/v2/wizards-of-the-coast/srd-2024"
L=lambda p: json.load(open(p))
for f in ["Species","Subspecies","Backgrounds","Feats","Weapon-Mastery-Properties","Weapon-Properties"]:
    x=L(f"{B}/5e-SRD-{f}.json"); print("5ebits",f,len(x),[i["name"] for i in x])
for f in ["Species","Background","Feat","Weapon","Armor","WeaponProperty"]:
    x=L(f"{O}/{f}.json"); print("open5e",f,len(x),[i["fields"].get("name") for i in x][:60])
eq=L(f"{B}/5e-SRD-Equipment.json"); 
from collections import Counter
print("5ebits equipment",len(eq), Counter(e["equipment_categories"][0]["index"] if e.get("equipment_categories") else e.get("equipment_category",{}).get("index") for e in eq))
print(json.dumps([e for e in eq if e["name"]=="Longsword"][0])[:900])
