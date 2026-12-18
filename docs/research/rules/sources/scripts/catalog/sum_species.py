# link -> name_en | source | in_bg3 | lineages/subchoices | own-words key traits | pi_risk
RAW = r"""
/species/aasimar|Aasimar|XPHB|N|Celestial Revelation form chosen per use (wings, radiance, dread)|Radiant/necrotic resistance, darkvision, healing touch, light cantrip, transformation at level 3.|N
/species/boggart|Boggart|LFL|N||Goblinoid fey-kin; darkvision, fey ancestry, bonus damage vs larger foes, bonus-action disengage/hide.|N
/species/changeling|Changeling|EFA|N||Fey; shape-shift appearance at will; social skill proficiencies.|N
/species/dhampir|Dhampir|RHTW;ABH|N||Speed 35, spider climb, darkvision, vampiric bite that heals or empowers, undeath traces.|N
/species/dragonborn|Dragonborn|XPHB|Y-2014|Draconic ancestry: 10 dragon colors/metals set damage type|Breath weapon replaces an attack, damage resistance, darkvision, flight at level 5.|N
/species/dwarf|Dwarf|XPHB|Y-2014||Darkvision 120, poison resistance, extra HP per level, tremorsense via stonecunning.|N
/species/elf|Elf|XPHB|Y-2014|Lineage: Drow, High Elf, Wood Elf|Darkvision, fey ancestry vs charm, keen senses skill, trance rest, lineage spells.|N
/species/faerie|Faerie|LFL|N||Small fey; Druidcraft and fey spells; flying speed.|N
/species/flamekin|Flamekin|LFL|N||Living-fire humanoid; darkvision, fire resistance, fiery reach and spells.|Y
/species/gnome|Gnome|XPHB|Y-2014|Lineage: Forest Gnome, Rock Gnome|Darkvision, advantage on Int/Wis/Cha saves, lineage magic.|N
/species/goliath|Goliath|XPHB|N|Giant ancestry: cloud, fire, frost, hill, stone, storm|Giant-ancestry boon per rest, Large form at level 5, powerful build.|N
/species/halfling|Halfling|XPHB|Y-2014||Brave vs fear, move through larger creatures, reroll 1s (luck), easy hiding.|N
/species/hexblood|Hexblood|RHTW|N||Fey; darkvision, eerie token for remote messages/sight, hex magic spells.|N
/species/human|Human|XPHB|Y-2014||Heroic Inspiration on long rest, extra skill, bonus origin feat.|N
/species/kalashtar|Kalashtar|EFA|N||Aberration-touched psychic; mental save advantage, telepathic link, psychic resistance.|Y
/species/khoravar|Khoravar|EFA|N||Half-elf analogue; darkvision, fey ancestry, fey gift, skill versatility.|Y
/species/kithkin|Kithkin|LFL|N||Halfling-like community folk; brave, nimble, lucky, stealthy, darkvision.|Y
/species/lorwyn-changeling|Lorwyn Changeling|LFL|N||Fey shapeshifter; darkvision, change self, imitation and odd movement.|Y
/species/lupin|Lupin|RHTW|N||Wolfish humanoid; darkvision, pouncing attack, howl, keen instincts.|N
/species/orc|Orc|XPHB|N||Bonus-action dash with temp HP, darkvision 120, drop to 1 HP instead of 0 once per rest.|N
/species/reborn|Reborn|RHTW|N||Returned from death; death-save edge, no need to eat/breathe, past-life skill knowledge.|N
/species/rimekin|Rimekin|LFL|N||Cold-touched folk; darkvision, cold resistance, cold-fire magic.|Y
/species/shifter|Shifter|EFA|N|Shifting type: Beasthide, Longtooth, Swiftstride, Wildhunt|Darkvision, bestial skill, temporary bestial shift with temp HP and type perk.|N
/species/tiefling|Tiefling|XPHB|Y-2014|Fiendish legacy: Abyssal, Chthonic, Infernal|Darkvision, legacy resistance and spells, Thaumaturgy.|N
/species/warforged|Warforged|EFA|N||Construct-like; poison resistance, integrated armor AC bonus, no sleep, tireless.|Y
/species/wow/dracthyr|Dracthyr|WOW|N||Dragon-humanoid; natural weapons, gliding wings, visage form, later flight.|Y
/species/wow/draenei|Draenei|WOW|N|Eredar legacy: Draenei, Krokul, Lightforged, Man'ari|Darkvision, heroic presence, legacy-specific magic.|Y
/species/wow/dwarf|Dwarf (WoW)|WOW|N||WoW variant of dwarf; darkvision 120 and dwarven resilience.|Y
/species/wow/earthen|Earthen|WOW|N||Stone-born; darkvision 120, azerite surge, resilient, eat minerals.|Y
/species/wow/elf|Elf (WoW)|WOW|N|Elven lineage (WoW variants)|WoW variant of elf; darkvision, fey ancestry, keen senses, trance.|Y
/species/wow/forsaken|Forsaken|WOW|N||Undead creature type; darkvision, deathly endurance, grave touch, strong will.|Y
/species/wow/gnome|Gnome (WoW)|WOW|N|Gnomish lineage incl. mechagnome option|Darkvision, gnomish cunning; mechanical body options.|Y
/species/wow/goblin|Goblin|WOW|N||Darkvision, fey ancestry, bonus damage vs larger foes, nimble escape.|Y
/species/wow/haranir|Haranir|WOW|N||Darkvision 120; world-tree gift and haranir magic.|Y
/species/wow/human|Human (WoW)|WOW|N|Origin feats: Arathi Heritage, Child of the Sea, Will to Survive|WoW variant of human; resourceful, skillful, versatile.|Y
/species/wow/orc|Orc (WoW)|WOW|N||WoW variant of orc; adrenaline rush, darkvision, relentless endurance.|Y
/species/wow/pandaren|Pandaren|WOW|N||Darkvision, bouncy fall damage reduction, inner peace, stunning palm.|Y
/species/wow/tauren|Tauren|WOW|N|Tauren lineage|Horn attacks, goring rush and hammering horns.|Y
/species/wow/troll|Troll|WOW|N|Troll lineage|Darkvision, frenzy when bloodied, regenerative healing.|Y
/species/wow/vulpera|Vulpera|WOW|N||Small fox-folk; darkvision, fire resistance, keen nose, nimbleness.|Y
/species/wow/worgen|Worgen|WOW|N||Darkvision, dark flight speed burst, reactive move, necrotic resistance, wolf shift.|Y
"""
SPEC = {}
for line in RAW.strip().splitlines():
    link, en, src, bg3, lin, s, pi = line.split('|')
    SPEC[link] = dict(en=en, src=src, bg3=bg3, lineages=lin, summary=s, pi=pi)
