import json, csv, sys
sys.path.insert(0, "/tmp/luprodo_rules_scripts")
from mi_ru import RU
d = json.load(open("/tmp/luprodo_rules_scripts/mi.json"))
missing = [o["name"] for o in d if o["name"] not in RU]
extra = [k for k in RU if k not in {o["name"] for o in d}]
print("missing", missing, "extra", extra)
cat_ru = {"Armor":"Armor","Potion":"Potion","Ring":"Ring","Rod":"Rod","Scroll":"Scroll","Staff":"Staff","Wand":"Wand","Weapon":"Weapon","Wondrous Item":"Wondrous Item"}
with open(sys.argv[1], "w", newline="", encoding="utf-8") as f:
    w = csv.writer(f)
    w.writerow(["name_en","category","base_item","rarity","attunement","attunement_requirement","charges","cursed","impl_complexity","summary_ru","srd_md_line"])
    for o in d:
        att = o["attunement"]
        req = att[4:].strip() if att.startswith("yes ") else ""
        s, cx = RU[o["name"]]
        w.writerow([o["name"], o["category"], o["subtype"], o["rarity"], "yes" if att else "no", req, o["charges"], o["cursed"], cx, s, o["line"]])
print(len(d))
