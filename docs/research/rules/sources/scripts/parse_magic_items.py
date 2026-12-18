import re, sys, json
src = sys.argv[1]
lines = open(src, encoding="utf-8").read().split("\n")
# Magic Items A-Z: from "## Magic Items A-Z" to "# Monsters"
start = next(i for i,l in enumerate(lines) if l.strip()=="## Magic Items A-Z")
end = next(i for i,l in enumerate(lines) if i>start and l.strip()=="# Monsters")
items=[]; cur=None
for i in range(start, end):
    l = lines[i]
    if l.startswith("### "):
        # look ahead for category line
        j=i+1
        while j<end and not lines[j].strip(): j+=1
        nl = lines[j].strip()
        if nl.startswith("_") and re.search(r"(Armor|Potion|Ring|Rod|Scroll|Staff|Wand|Weapon|Wondrous Item)", nl):
            cur={"name":l[4:].strip(),"meta":nl.strip("_ ").strip(),"body":[], "line":i+1}
            items.append(cur); continue
        else:
            if cur: cur["body"].append(l)
            continue
    if cur and not (cur["body"]==[] and l.strip().startswith("_") and l.strip().strip("_ ")==cur["meta"]):
        cur["body"].append(l)
RAR = ["Common","Uncommon","Rare","Very Rare","Legendary","Artifact","Rarity Varies"]
out=[]
for it in items:
    meta = it["meta"].replace("_","")
    m = re.match(r"^(Armor|Potion|Ring|Rod|Scroll|Staff|Wand|Weapon|Wondrous Item)\s*(\(([^)]*)\))?\s*,\s*(.*)$", meta)
    cat, sub, rest = (m.group(1), m.group(3) or "", m.group(4)) if m else (meta,"","")
    att = ""
    am = re.search(r"\(Requires Attunement([^)]*)\)", rest)
    if am:
        att = "yes" + ((" " + am.group(1).strip()) if am.group(1).strip() else "")
        rest = rest[:am.start()].strip() + rest[am.end():]
    rarity = rest.strip().rstrip(",").strip()
    body = "\n".join(it["body"]).strip()
    text = re.sub(r"\s+"," ", re.sub(r"\|.*\|","",body))
    charges = "yes" if re.search(r"\bcharges?\b", body, re.I) else "no"
    cursed = "yes" if re.search(r"\bCurse\b|\bcursed\b", body) else "no"
    sentient = "yes" if re.search(r"sentient", body, re.I) else "no"
    spells = sorted(set(re.findall(r"_([A-Z][A-Za-z' /-]+?)_", body)))
    out.append(dict(name=it["name"], category=cat, subtype=sub, rarity=rarity, attunement=att, charges=charges, cursed=cursed, sentient=sentient, italics=spells, first=text[:260], line=it["line"]))
json.dump(out, open(sys.argv[2],"w"), ensure_ascii=False, indent=1)
print(len(out))
from collections import Counter
print(Counter(o["category"] for o in out))
print(Counter(o["rarity"] for o in out))
print(sum(1 for o in out if o["attunement"]))
