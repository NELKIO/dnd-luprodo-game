import json, sys, re
S=sys.argv[1]
mine=[o["name"] for o in json.load(open("/tmp/luprodo_rules_scripts/mi.json"))]
b=json.load(open(f"{S}/5e-bits_5e-srd-api/packages/5e-database/src/2024/en/5e-SRD-Magic-Items.json"))
print("5ebits", len(b)); print(json.dumps(b[0])[:600])
bn=[x["name"] for x in b]
norm=lambda s: re.sub(r"[^a-z0-9+]","",s.lower())
ms=set(map(norm,mine)); bs=set(map(norm,bn))
print("in SRD md not in 5ebits:", sorted(n for n in mine if norm(n) not in bs))
print("in 5ebits not in SRD md:", sorted(n for n in bn if norm(n) not in ms))
o=json.load(open(f"{S}/open5e_open5e-api/data/v2/wizards-of-the-coast/srd-2024/MagicItem.json"))
print("open5e", len(o)); print(json.dumps(o[0])[:500])
