"""Parse SRD 5.2.1 Markdown spells + class spell lists; cross-check vs 5e-bits and Open5e.
Usage: python -I spells_parse.py <sources_dir> <out_json> <report_txt>
"""
import json, re, sys, collections

S, OUT, REP = sys.argv[1], sys.argv[2], sys.argv[3]
MD = f"{S}/your5e_5e-srd-markdown/dnd/521/SRD_CC_v5.2.1.md"
lines = open(MD, encoding="utf-8").read().split("\n")

CLASSES = ["Bard", "Cleric", "Druid", "Paladin", "Ranger", "Sorcerer", "Warlock", "Wizard"]
SCHOOLS = ["Abjuration", "Conjuration", "Divination", "Enchantment", "Evocation", "Illusion", "Necromancy", "Transmutation"]

def norm(n):
    return re.sub(r"[^a-z0-9]", "", n.lower())

# ---------- class spell lists ----------
class_lists = collections.defaultdict(dict)  # spellnorm -> {class: (level, school, special)}
cur_class = None
cur_level = None
for i, ln in enumerate(lines):
    m = re.match(r"^### (\w+) Spell List$", ln)
    if m:
        cur_class = m.group(1)
        continue
    if cur_class:
        if ln.startswith("## ") or (ln.startswith("### ") and "Spell List" not in ln):
            cur_class = None
            continue
        m = re.match(r"^#### (?:Cantrips \(Level 0|Level (\d))", ln)
        if m:
            cur_level = int(m.group(1)) if m.group(1) else 0
            continue
        m = re.match(r"^\|\s*_(.+?)_\s*\|\s*(\w+)\s*\|\s*(.*?)\s*\|", ln)
        if m:
            class_lists[norm(m.group(1))][cur_class] = (cur_level, m.group(2), m.group(3), m.group(1))

# ---------- spell descriptions ----------
start = lines.index("## Spell Descriptions")
end = lines.index("# Rules Glossary")
spells = []
cur = None
for ln in lines[start + 1:end]:
    if ln.startswith("### "):
        if cur:
            spells.append(cur)
        cur = {"name": ln[4:].strip(), "body": []}
        continue
    if cur is not None:
        cur["body"].append(ln)
if cur:
    spells.append(cur)

parsed = []
for sp in spells:
    body = sp["body"]
    head = next(l for l in body if l.strip().startswith("_"))
    h = head.strip().strip("_")
    m = re.match(r"^Level (\d) (\w+) \((.+)\)$", h) or re.match(r"^(\w+) Cantrip \((.+)\)$", h)
    if h.startswith("Level"):
        level, school, cls = int(m.group(1)), m.group(2), m.group(3)
    else:
        level, school, cls = 0, m.group(1), m.group(2)
    fields = {}
    for l in body:
        mm = re.match(r"^- \*\*(Casting Time|Range|Components|Duration):\*\* (.*)$", l)
        if mm:
            fields[mm.group(1)] = mm.group(2).strip()
    # description paragraphs after Duration bullet
    idx = max(i for i, l in enumerate(body) if l.startswith("- **Duration:**"))
    rest = "\n".join(body[idx + 1:]).strip()
    higher = ""
    cantrip_up = ""
    mh = re.search(r"_\*\*Using a Higher-Level Spell Slot\.\*\*_\s*(.*)", rest, re.S)
    if mh:
        higher = mh.group(1).strip()
        rest_main = rest[:mh.start()].strip()
    else:
        rest_main = rest
    mc = re.search(r"_\*\*Cantrip Upgrade\.\*\*_\s*(.*)", rest_main, re.S)
    if mc:
        cantrip_up = mc.group(1).strip()
        rest_main = rest_main[:mc.start()].strip()
    parsed.append({
        "name": sp["name"], "level": level, "school": school,
        "classes": [c.strip() for c in cls.split(",")],
        "casting_time_raw": fields.get("Casting Time", ""),
        "range": fields.get("Range", ""),
        "components_raw": fields.get("Components", ""),
        "duration_raw": fields.get("Duration", ""),
        "desc": rest_main, "higher": higher, "cantrip_upgrade": cantrip_up,
    })

rep = []
rep.append(f"SRD markdown spells parsed: {len(parsed)}")
srd_by = {norm(p["name"]): p for p in parsed}

# class list vs description header
for k, p in srd_by.items():
    in_lists = set(class_lists.get(k, {}).keys())
    hdr = set(p["classes"])
    if in_lists != hdr:
        rep.append(f"[SRD internal] {p['name']}: header classes {sorted(hdr)} vs class spell lists {sorted(in_lists)}")
    for c, (lv, sch, spc, nm) in class_lists.get(k, {}).items():
        if lv != p["level"] or sch != p["school"]:
            rep.append(f"[SRD internal] {p['name']}: list {c} says L{lv} {sch}, desc says L{p['level']} {p['school']}")
        conc = "C" in spc.split(", ") if spc != "—" else False
        rit = "R" in spc.split(", ") if spc != "—" else False
        if conc != p["duration_raw"].startswith("Concentration"):
            rep.append(f"[SRD internal] {p['name']}: list {c} C-flag={conc} vs duration '{p['duration_raw']}'")
        if rit != ("Ritual" in p["casting_time_raw"]):
            rep.append(f"[SRD internal] {p['name']}: list {c} R-flag={rit} vs casting time '{p['casting_time_raw']}'")
for k in class_lists:
    if k not in srd_by:
        rep.append(f"[SRD internal] class list spell not in descriptions: {k}")

# ---------- 5e-bits ----------
b = json.load(open(f"{S}/5e-bits_5e-srd-api/packages/5e-database/src/2024/en/5e-SRD-Spells.json"))
b_by = {norm(s["name"]): s for s in b}
rep.append(f"5e-bits spells: {len(b)}")
for k in sorted(set(srd_by) ^ set(b_by)):
    rep.append(f"[5e-bits name set] only in {'SRD' if k in srd_by else '5e-bits'}: {k}")
for k, p in srd_by.items():
    s = b_by.get(k)
    if not s:
        continue
    if s["level"] != p["level"]:
        rep.append(f"[5e-bits] {p['name']}: level {s['level']} vs SRD {p['level']}")
    if s["school"]["name"] != p["school"]:
        rep.append(f"[5e-bits] {p['name']}: school {s['school']['name']} vs SRD {p['school']}")
    if bool(s["concentration"]) != p["duration_raw"].startswith("Concentration"):
        rep.append(f"[5e-bits] {p['name']}: concentration {s['concentration']} vs SRD '{p['duration_raw']}'")
    if bool(s["ritual"]) != ("Ritual" in p["casting_time_raw"]):
        rep.append(f"[5e-bits] {p['name']}: ritual {s['ritual']} vs SRD '{p['casting_time_raw']}'")
    bc = sorted(c["name"] for c in s["classes"])
    if bc != sorted(p["classes"]):
        rep.append(f"[5e-bits] {p['name']}: classes {bc} vs SRD {sorted(p['classes'])}")
    comps = [c.strip()[0] for c in re.sub(r"\(.*\)", "", p["components_raw"]).split(",") if c.strip()]
    if sorted(s["components"]) != sorted(comps):
        rep.append(f"[5e-bits] {p['name']}: components {s['components']} vs SRD {comps}")
    if s["range"].lower() != p["range"].lower():
        rep.append(f"[5e-bits] {p['name']}: range '{s['range']}' vs SRD '{p['range']}'")

# ---------- Open5e ----------
o = json.load(open(f"{S}/open5e_open5e-api/data/v2/wizards-of-the-coast/srd-2024/Spell.json"))
o_by = {norm(s["fields"]["name"]): s["fields"] for s in o}
rep.append(f"Open5e srd-2024 spells: {len(o)}")
for k in sorted(set(srd_by) ^ set(o_by)):
    rep.append(f"[Open5e name set] only in {'SRD' if k in srd_by else 'Open5e'}: {k}")
for k, p in srd_by.items():
    s = o_by.get(k)
    if not s:
        continue
    if s["level"] != p["level"]:
        rep.append(f"[Open5e] {p['name']}: level {s['level']} vs SRD {p['level']}")
    if s["school"].lower() != p["school"].lower():
        rep.append(f"[Open5e] {p['name']}: school {s['school']} vs SRD {p['school']}")
    if bool(s["concentration"]) != p["duration_raw"].startswith("Concentration"):
        rep.append(f"[Open5e] {p['name']}: concentration {s['concentration']} vs SRD '{p['duration_raw']}'")
    if bool(s["ritual"]) != ("Ritual" in p["casting_time_raw"]):
        rep.append(f"[Open5e] {p['name']}: ritual {s['ritual']} vs SRD '{p['casting_time_raw']}'")
    oc = sorted(c.replace("srd-2024_", "").capitalize() for c in s["classes"])
    if oc != sorted(p["classes"]):
        rep.append(f"[Open5e] {p['name']}: classes {oc} vs SRD {sorted(p['classes'])}")
    comps = set(c.strip()[0] for c in re.sub(r"\(.*\)", "", p["components_raw"]).split(",") if c.strip())
    oset = {x for x, f in (("V", s["verbal"]), ("S", s["somatic"]), ("M", s["material"])) if f}
    if oset != comps:
        rep.append(f"[Open5e] {p['name']}: components {sorted(oset)} vs SRD {sorted(comps)}")

json.dump({"spells": parsed, "class_lists": {k: {c: list(v) for c, v in d.items()} for k, d in class_lists.items()}},
          open(OUT, "w"), indent=1, ensure_ascii=False)
open(REP, "w").write("\n".join(rep) + "\n")
print("\n".join(rep))
