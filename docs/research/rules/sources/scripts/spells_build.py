"""Build spells_index.csv from parsed SRD spells (+ cross-check structured fields vs 5e-bits / Open5e).
Usage: python -I spells_build.py <sources_dir> <srd_spells.json> <summaries.json> <out_csv> <report_txt>
"""
import json, re, sys, csv, collections

S, SJ, SUM, OUT, REP = sys.argv[1:6]
data = json.load(open(SJ))
spells = data["spells"]
summaries = {}
if SUM != "-":
    for f in SUM.split(","):
        summaries.update(json.load(open(f)))

def norm(n):
    return re.sub(r"[^a-z0-9]", "", n.lower())

b = {norm(s["name"]): s for s in json.load(open(f"{S}/5e-bits_5e-srd-api/packages/5e-database/src/2024/en/5e-SRD-Spells.json"))}
o = {norm(s["fields"]["name"]): s["fields"] for s in json.load(open(f"{S}/open5e_open5e-api/data/v2/wizards-of-the-coast/srd-2024/Spell.json"))}

ABIL = {"Strength": "STR", "Dexterity": "DEX", "Constitution": "CON", "Intelligence": "INT", "Wisdom": "WIS", "Charisma": "CHA"}
DTYPES = "Acid|Bludgeoning|Cold|Fire|Force|Lightning|Necrotic|Piercing|Poison|Psychic|Radiant|Slashing|Thunder"
CONDS = "Blinded|Charmed|Deafened|Exhaustion|Frightened|Grappled|Incapacitated|Invisible|Paralyzed|Petrified|Poisoned|Prone|Restrained|Stunned|Unconscious"

rep = []

def clean(t):
    t = re.sub(r"_\*\*|\*\*_|\*\*|_", "", t)
    return re.sub(r"\s+", " ", t).strip()

def casting_time(raw):
    r = clean(raw)
    trig = ""
    m = re.match(r"^(Reaction|Bonus Action), which you take (.*)$", r)
    if m:
        return m.group(1), m.group(2), False
    ritual = " or Ritual" in r
    r = r.replace(" or Ritual", "")
    return r, trig, ritual

def components(raw):
    r = clean(raw)
    m = re.match(r"^([VSM, ]+?)(?: \((.*)\))?$", r)
    comps = ",".join(c.strip() for c in m.group(1).split(",") if c.strip())
    mat = m.group(2) or ""
    return comps, mat

def duration(raw):
    r = clean(raw).replace("Concentration up to", "Concentration, up to")
    conc = r.startswith("Concentration")
    d = r.replace("Concentration, up to ", "Conc. up to ") if conc else r
    return d, conc

def attack_save(desc, sp):
    t = clean(desc)
    parts = []
    m = re.search(r"\b(melee|ranged) spell attack", t, re.I)
    if m:
        parts.append(f"{m.group(1).lower()} spell attack")
    saves = []
    for m in re.finditer(r"(?:make|makes|making|succeed on|succeeds on|repeat|repeats|fail|fails|failed|attempt) (?:a|an|the|another) (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw|(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw (?:or|against|to)", t):
        a = ABIL[m.group(1) or m.group(2)]
        if a not in saves:
            saves.append(a)
    if saves:
        s = "/".join(saves) + " save"
        if re.search(r"half (?:as much|the initial|the) damage|Success: Half|takes half", t):
            s += "; half on success"
        parts.append(s)
    return "; ".join(parts)

def damage(desc, name=""):
    if name in DMG_OVR:
        return DMG_OVR[name]
    t = clean(desc)
    out = []
    TY = r"(?:" + DTYPES + r")(?:(?:, | or |, or )(?:" + DTYPES + r"))*"
    for m in re.finditer(r"(\d+d\d+(?: ?\+ ?\d+d\d+)?(?: ?\+ ?\d+)?(?: plus your spellcasting ability modifier)?|\d+) (" + TY + r") damage", t):
        dice, typ = m.group(1), m.group(2)
        dice = dice.replace(" plus your spellcasting ability modifier", " + mod")
        e = f"{dice} {typ}"
        if e not in out:
            out.append(e)
    for m in re.finditer(r"(" + TY + r") damage equal to (\d+d\d+)( plus your spellcasting ability modifier)?", t):
        e = f"{m.group(2)}{' + mod' if m.group(3) else ''} {m.group(1)}"
        if e not in out:
            out.append(e)
    for m in re.finditer(r"(\d+d\d+) damage of (?:a|the) (?:chosen )?type|(\d+d\d+) damage of the (?:chosen|spirit's) type", t):
        e = f"{m.group(1) or m.group(2)} (chosen type)"
        if e not in out:
            out.append(e)
    return "; ".join(out[:3])

HEAL_OVR = {
    "Aid": "+5 HP max and current",
    "Goodberry": "1 HP per berry (10 berries)",
    "Heroism": "temp HP = mod each turn",
    "Heal": "70",
    "Regenerate": "4d8 + 15, then 1/turn",
    "Mass Heal": "700 total, divided",
    "Wish": "",
}
def heal(desc, name=""):
    if name in HEAL_OVR:
        return HEAL_OVR[name]
    t = clean(desc)
    m = re.search(r"regains? (?:a number of )?Hit Points equal to (\d+d\d+(?: plus your spellcasting ability modifier)?|\d+)", t)
    if m:
        return m.group(1).replace(" plus your spellcasting ability modifier", " + mod")
    m = re.search(r"regains? (\d+d\d+(?: ?\+ ?\w+)?|\d+) Hit Points", t)
    if m:
        return m.group(1)
    m = re.search(r"regains? all (?:its |their )?Hit Points|regains all its Hit Points|restored to (?:its )?Hit Point maximum", t)
    if m:
        return "all HP"
    m = re.search(r"(\d+d\d+(?: ?\+ ?\d+)?|\d+) Temporary Hit Points", t)
    if m:
        return f"{m.group(1)} temp HP"
    return ""

SCALE_OVR = {
    "Eldritch Blast": "lvl 5/11/17: 2/3/4 beams",
    "Spare the Dying": "lvl 5/11/17: range 30/60/120 ft",
    "Create or Destroy Water": "+10 gal or +5 ft Cube/slot above 1",
    "False Life": "+5 temp HP/slot above 1",
    "Fog Cloud": "+20 ft radius/slot above 1",
    "Hex": "longer Concentration at slot 2/3-4/5+",
    "Hunter's Mark": "longer Concentration at slot 3-4/5+",
    "Magic Missile": "+1 dart/slot above 1",
    "Aid": "+5 HP/slot above 2",
    "Animal Messenger": "+48 h duration/slot above 2",
    "Find Steed": "stat block scales with slot level",
    "Magic Weapon": "+2 at slot 3-5; +3 at slot 6+",
    "Scorching Ray": "+1 ray/slot above 2",
    "Spiritual Weapon": "+1d8/slot above 2",
    "Animate Dead": "+2 Undead/slot above 3",
    "Bestow Curse": "longer duration at slot 4/5-6/7-8/9",
    "Dispel Magic": "auto-ends spells of level <= slot",
    "Magic Circle": "+1 h duration/slot above 3",
    "Major Image": "slot 4+: until dispelled, no Concentration",
    "Confusion": "+5 ft radius/slot above 4",
    "Dominate Beast": "longer Concentration at slot 5/6/7+",
    "Giant Insect": "stat block scales with slot level",
    "Private Sanctum": "+100 ft Cube/slot above 4",
    "Animate Objects": "+Slam damage die/slot above 5",
    "Creation": "+5 ft Cube/slot above 5",
    "Dominate Person": "longer Concentration at slot 6/7/8+",
    "Geas": "slot 7-8: 365 days; slot 9: until ended",
    "Modify Memory": "older memories at slot 6/7/8/9",
    "Planar Binding": "longer duration at slot 6/7/8/9",
    "Summon Dragon": "stat block scales with slot level",
    "Chain Lightning": "+1 bolt/slot above 6",
    "Create Undead": "more or stronger Undead at slot 7/8/9",
    "Globe of Invulnerability": "+1 blocked spell level/slot above 6",
    "Heal": "+10 HP/slot above 6",
    "Mass Suggestion": "longer duration at slot 7/8/9",
    "Etherealness": "+3 creatures/slot above 7",
    "Dominate Monster": "slot 9: Concentration up to 8 h",
}
def scaling(sp):
    if sp["name"] in SCALE_OVR:
        return SCALE_OVR[sp["name"]]
    if sp["level"] == 0:
        if sp["cantrip_upgrade"]:
            t = clean(sp["cantrip_upgrade"])
            dice = re.findall(r"\((\d*d\d+)\)", t)
            if dice and re.search(r"levels? 5", t):
                return "lvl 5/11/17: " + "/".join(dice)
            return "lvl 5/11/17 (see text)"
        return ""
    if not sp["higher"]:
        return ""
    t = clean(sp["higher"])
    m = re.search(r"(?:increases|increase) by (\d+d\d+) for (?:each|every) spell slot level above (\d)", t)
    if m:
        extra = ""
        m2 = re.findall(r"(\d+d\d+) for (?:each|every) spell slot level above", t)
        if len(set(m2)) > 1:
            extra = " (+ others, see text)"
        return f"+{m.group(1)}/slot above {m.group(2)}" + extra
    m = re.search(r"(?:target|create|affect|summon).{0,40}?(one|two) additional .{0,40}? for each spell slot level above (\d)", t, re.I)
    if m:
        return f"+{'1' if m.group(1)=='one' else '2'} target/slot above {m.group(2)}"
    m = re.search(r"increases? by (\d+) for each spell slot level above (\d)", t)
    if m:
        return f"+{m.group(1)}/slot above {m.group(2)} (see text)"
    return "see text"

def conditions(desc, name=""):
    if name in COND_OVR:
        return COND_OVR[name]
    t = clean(desc)
    out = []
    X = r"(?:" + CONDS + r")"
    for m in re.finditer(r"((?:the )?" + X + r"(?:(?:,| and| or|, and|, or) (?:the )?" + X + r")*) conditions?", t):
        pre = t[max(0, m.start() - 45):m.start()]
        if re.search(r"(immune|Immunity|end|ends|ending|benefit from|avoid|remove|removes|suppress|can't be|isn't|already|without|lose|loses)\W+(\w+\W+){0,3}$", pre):
            continue
        if not re.search(r"(has|have|having|gains?|gives?|is|are|be|becomes?|subjected to|with)\W+(\w+\W+){0,3}$", pre):
            continue
        for c in re.findall(CONDS, m.group(1)):
            if c not in out:
                out.append(c)
    for m in re.finditer(r"(knocked|falls?|fall|is|has the|knock it|knock the target) Prone", t):
        if "Prone" not in out:
            out.append("Prone")
    if re.search(r"(gains?|suffers?) (\d+|one|an?|two|three) (?:levels? of )?Exhaustion|Exhaustion levels? (?:to|on)", t) and "Exhaustion" not in out:
        out.append("Exhaustion")
    return ";".join(out)

COND_OVR = {
    "Sleep": "Incapacitated;Unconscious",
    "Mirror Image": "",
    "Calm Emotions": "",
    "Protection from Evil and Good": "",
    "Find Steed": "",
    "Mind Spike": "",
    "See Invisibility": "",
    "Magic Circle": "",
    "Dispel Evil and Good": "",
    "Hallow": "",
    "Freedom of Movement": "",
    "Mass Heal": "",
    "Power Word Heal": "",
}

def aoe(desc, name=""):
    if name in AOE_OVR:
        return AOE_OVR[name]
    t = clean(desc)
    pats = [
        (r"(\d+)-foot-radius,? (\d+)[- ]foot[- ]?(?:high|tall) Cylinder", lambda m: f"Cylinder {m.group(1)} ft radius, {m.group(2)} ft high"),
        (r"(\d+)-foot-(?:tall|high), (\d+)-foot-radius Cylinder", lambda m: f"Cylinder {m.group(2)} ft radius, {m.group(1)} ft high"),
        (r"Cylinder that is (\d+) feet tall with a (\d+)-foot radius", lambda m: f"Cylinder {m.group(2)} ft radius, {m.group(1)} ft high"),
        (r"(\d+)-foot-radius Sphere", lambda m: f"Sphere {m.group(1)} ft radius"),
        (r"(\d+)-foot Cone", lambda m: f"Cone {m.group(1)} ft"),
        (r"(\d+)[- ]foot Emanation", lambda m: f"Emanation {m.group(1)} ft"),
        (r"Line (?:of [a-z ]+ )?(\d+) feet long and (\d+) feet wide", lambda m: f"Line {m.group(1)}x{m.group(2)} ft"),
        (r"(\d+)-foot-long, (\d+)-foot-wide Line", lambda m: f"Line {m.group(1)}x{m.group(2)} ft"),
        (r"(\d+)-foot-wide, (\d+)-foot-long Line", lambda m: f"Line {m.group(2)}x{m.group(1)} ft"),
        (r"(\d+)[- ]foot square", lambda m: f"Square {m.group(1)} ft (ground)"),
        (r"wall (?:up to )?(\d+) feet long, (\d+) feet high", lambda m: f"Wall {m.group(1)} ft long, {m.group(2)} ft high"),
        (r"(\d+)-foot Cube", lambda m: f"Cube {m.group(1)} ft"),
    ]
    best = None
    for p, f in pats:
        for m in re.finditer(p, t):
            pre = t[max(0, m.start() - 25):m.start()]
            post = t[m.end():m.end() + 10]
            if re.search(r"(no larger than|contained within|up to) (a |an )?$", pre) or post.startswith(" portion") or post.startswith("s"):
                continue
            if best is None or m.start() < best[0]:
                best = (m.start(), f(m))
            break
    return best[1] if best else ""

AOE_OVR = {
    "Alarm": "Cube 20 ft (max warded area)",
    "Silent Image": "Cube 15 ft (max image size)",
    "Major Image": "Cube 20 ft (max image size)",
    "Programmed Illusion": "Cube 30 ft (max image size)",
    "Detect Magic": "Radius 30 ft (self, sense)",
    "Detect Evil and Good": "Radius 30 ft (self, sense)",
    "Detect Poison and Disease": "Radius 30 ft (self, sense)",
    "Guardian of Faith": "Radius 10 ft around guardian",
    "Hallow": "Radius up to 60 ft",
    "Forcecage": "Cube 20 ft (cage) or 10 ft (box)",
    "Private Sanctum": "Cube 5-100 ft",
    "Move Earth": "Square up to 40 ft",
    "Teleportation Circle": "Circle 5 ft radius",
    "Earthquake": "Circle 100 ft radius",
    "Control Water": "Cube up to 100 ft",
    "Call Lightning": "Sphere 5 ft radius per bolt (cloud: Cylinder 60 ft radius)",
    "Wall of Stone": "Wall: ten 10x10 ft panels",
    "Wall of Ice": "Wall: ten 10x10 ft panels or 10 ft radius dome",
    "Wall of Force": "Wall: ten 10x10 ft panels or 10 ft radius dome",
    "Prismatic Wall": "Wall 90 ft long, 30 ft high (or 30 ft globe)",
    "Fabricate": "", "Creation": "", "Disintegrate": "",
    "Fire Storm": "Up to ten 10 ft Cubes (contiguous)",
}
DMG_OVR = {
    "Delayed Blast Fireball": "12d6 Fire (+1d6 per turn held)",
    "Teleport": "3d10 Force (mishap)",
    "Shillelagh": "weapon die d8 (Force or weapon type) + mod",
    "Conjure Minor Elementals": "+2d8 Acid/Cold/Fire/Lightning on hit",
    "Wish": "stress: 1d10 Necrotic per spell level",
}

rows = []
for sp in spells:
    k = norm(sp["name"])
    ct, trig, rit = casting_time(sp["casting_time_raw"])
    comps, mat = components(sp["components_raw"])
    dur, conc = duration(sp["duration_raw"])
    full = sp["desc"]
    a_s = attack_save(full, sp)
    dmg = damage(full, sp['name'])
    hl = heal(full, sp['name'])
    sc = scaling(sp)
    cond = conditions(full, sp['name'])
    ar = aoe(full, sp['name'])
    # cross-check structured fields
    bs, os_ = b.get(k, {}), o.get(k, {})
    bdc = bs.get("dc", {}).get("dc_type", {}).get("name", "") if bs.get("dc") else ""
    osv = ABIL.get(os_.get("saving_throw_ability", "").capitalize(), "") if os_ else ""
    rx_saves = re.findall(r"(STR|DEX|CON|INT|WIS|CHA)", a_s)
    for src, v in (("5e-bits", bdc), ("Open5e", osv)):
        if v and v not in rx_saves:
            rep.append(f"[save] {sp['name']}: {src} says {v}, SRD-regex '{a_s}'")
    batk = bs.get("attack_type", "")
    if batk and f"{batk} spell attack" not in a_s:
        rep.append(f"[attack] {sp['name']}: 5e-bits attack_type {batk}, SRD-regex '{a_s}'")
    if os_.get("attack_roll") and "spell attack" not in a_s:
        rep.append(f"[attack] {sp['name']}: Open5e attack_roll=True, SRD-regex '{a_s}'")
    baoe = bs.get("area_of_effect")
    if baoe:
        if not ar:
            rep.append(f"[aoe] {sp['name']}: 5e-bits {baoe}, SRD-regex empty")
        elif baoe["type"].lower() != ar.split()[0].lower() or str(baoe["size"]) not in ar:
            rep.append(f"[aoe] {sp['name']}: 5e-bits {baoe}, SRD-regex '{ar}'")
    if os_.get("shape_type"):
        if not ar:
            rep.append(f"[aoe] {sp['name']}: Open5e {os_['shape_type']} {os_['shape_size']}, SRD-regex empty")
        elif os_["shape_type"].lower() != ar.split()[0].lower() or str(os_["shape_size"]) not in ar:
            rep.append(f"[aoe] {sp['name']}: Open5e {os_['shape_type']} {os_['shape_size']}, SRD-regex '{ar}'")
    od = os_.get("damage_roll", "") if os_ else ""
    if od and od not in dmg.replace(" ", "") and od not in dmg:
        rep.append(f"[damage] {sp['name']}: Open5e damage_roll {od} {os_.get('damage_types')}, SRD-regex '{dmg}'")
    bd = bs.get("damage", {})
    if bd and bd.get("damage_type"):
        tname = bd["damage_type"]["name"]
        if tname not in dmg:
            rep.append(f"[damage] {sp['name']}: 5e-bits type {tname}, SRD-regex '{dmg}'")
    if ct in ("Reaction",) and not trig:
        rep.append(f"[trigger] {sp['name']}: reaction w/o trigger")
    rows.append({
        "name": sp["name"], "level": sp["level"], "school": sp["school"],
        "casting_time": ct, "reaction_trigger": trig, "ritual": "Y" if rit else "N",
        "range": clean(sp["range"]), "components": comps, "material": mat,
        "duration": dur, "concentration": "Y" if conc else "N",
        "classes": ";".join(sp["classes"]), "attack_or_save": a_s, "damage": dmg, "heal": hl,
        "scaling": sc, "conditions_applied": cond, "aoe": ar,
        "summary_en": summaries.get(sp["name"], ""),
    })

missing = [r["name"] for r in rows if not r["summary_en"]]
rep.append(f"rows={len(rows)} missing_summaries={len(missing)}")
long_ = [(r["name"], len(r["summary_en"].split())) for r in rows if len(r["summary_en"].split()) > 20]
rep.append(f"summaries over 20 words: {long_}")
extra = set(summaries) - {r["name"] for r in rows}
rep.append(f"summary keys not matching spells: {sorted(extra)}")
rows.sort(key=lambda r: (r["level"], r["name"]))
with open(OUT, "w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys()), quoting=csv.QUOTE_MINIMAL)
    w.writeheader()
    w.writerows(rows)
open(REP, "w").write("\n".join(rep) + "\n")
print("\n".join(rep[-40:]))
print(len(rep))
