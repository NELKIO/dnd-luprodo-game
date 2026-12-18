# code -> subclass_en | role_tags | own-words summary | pi_risk | in_bg3 | bg3_note
RAW = r"""
alchemist|Alchemist|support;healer|Brews random or chosen elixirs; boosts healing and acid/fire/poison spells.|N|N|
artillerist|Artillerist|striker;control|Summons an eldritch cannon turret; empowered arcane firearm blasts.|N|N|
battle-smith|Battle Smith|tank;striker;summoner|Steel Defender construct companion; Int-based weapon attacks; jolts heal or harm.|N|N|
armorer|Armorer|tank;striker|Arcane power armor with guardian or infiltrator model; integrated weapons.|N|N|
сartographer|Cartographer|support;utility|Magic maps mark allies and foes; teleport-style positioning and precision.|N|N|
reanimator|Reanimator|summoner;support|Builds a reanimated corpse companion with grafted modifications.|N|N|
berserker|Path of the Berserker|striker|Frenzy adds damage while raging; immunity to charm/fear; retaliation.|N|Y-2014|
wild-heart|Path of the Wild Heart|tank;striker;utility|Choose animal aspects each rage (bear resist, eagle mobility, wolf pack).|N|Y-2014|BG3 name: Wildheart
world-tree|Path of the World Tree|tank;control|Rage grants temp HP to allies; root pulls and teleports via tree branches.|N|N|
zealot|Path of the Zealot|striker;tank|Divine damage on hits; free revival; cheats death while raging.|N|N|
elements|Path of the Elements|striker;control|WoW shaman-style: elemental rage effects and elemental bond.|Y|N|WoW
spiritual-guardian|Path of the Spirit Guardian|tank;support|WoW: ancestral spirits shield allies and strike foes.|Y|N|WoW
valor|College of Valor|striker;support|Martial training and Extra Attack; inspiration adds to damage or AC.|N|Y-2014|BG3 name: Valour
lore|College of Lore|support;control;utility|Extra skills; Cutting Words reduce enemy rolls; spells from any list.|N|Y-2014|
glamour|College of Glamour|support;control|Mantle grants temp HP and free movement; Command casting; charm defense.|N|Y-2014|
dance|College of Dance|skirmisher;support|Unarmored defense and dance-based unarmed strikes; initiative and movement for allies.|N|N|
college-of-the-moon|College of the Moon|support;healer|Moon-themed druidic magic; moonlight blessing heals and protects.|N|N|
college-of-the-spirits|College of Spirits|support;utility|Channels spirits via focus; random spirit tale effects.|N|N|
war-domain|War Domain|striker;support|Extra attacks via War Priest; guided strike bonus; martial divine powers.|N|Y-2014|
life-domain|Life Domain|healer|Healing spells heal more; Preserve Life channel; heals self while healing others.|N|Y-2014|
trickery-domain|Trickery Domain|support;control|Grant stealth advantage; illusory duplicate to cast through and flank.|N|Y-2014|
light-domain|Light Domain|striker;control|Warding Flare imposes disadvantage; Radiance of the Dawn area damage.|N|Y-2014|
knowledge-domain|Knowledge Domain|utility;control|Skill expertise and telepathic insight; mind magic and foresight.|N|Y-2014|
grave-domain|Grave Domain|healer;support|Max healing for downed allies; mark targets for vulnerability; spare dying.|N|N|
arcana-domain|Arcana Domain|caster;utility|Wizard spells for a cleric; modify and dispel magic.|N|N|
description.discipline|Discipline Domain|support;healer|WoW priest: atonement heals via damage; protective barriers.|Y|N|WoW
shadow-domain|Shadow Domain|striker;caster|WoW priest: shadowform, damage over time and self-healing.|Y|N|WoW
stars|Circle of the Stars|caster;support;healer|Starry Form (archer, chalice, dragon); cosmic omens alter rolls.|N|Y-2014|
land|Circle of the Land|caster|Terrain-based circle spells; recovers slots; nature's ward.|N|Y-2014|
moon|Circle of the Moon|tank;striker|Stronger Wild Shape forms; moonlight teleport step.|N|Y-2014|
sea|Circle of the Sea|control;caster|Wrath of the Sea aura pushes and damages; storm mobility.|N|N|
battlemaster|Battle Master|striker;control;support|Superiority dice fuel maneuvers (trip, disarm, rally).|N|Y-2014|
eldritch-knight|Eldritch Knight|striker;tank;caster|Wizard spellcasting, bonded weapons, attack-plus-cantrip.|N|Y-2014|
psi-warrior|Psi Warrior|striker;tank;utility|Psionic dice for protective fields, telekinetic shoves and flight.|N|N|
сhampion|Champion|striker|Expanded crit range; extra fighting style; regeneration when bloodied.|N|Y-2014|
banneret|Banneret|support;tank|Leader fighter: share Second Wind, team tactics, rally on surge.|N|N|FRHoF; formerly Purple Dragon Knight
arcane-archer|Arcane Archer|striker;control|Magic arrow shots with rider effects; curving shots.|N|Y-2014|
warrior-of-the-hand|Warrior of the Open Hand|striker;control|Flurry hits push, topple or deny reactions; self-heal; Quivering Palm.|N|Y-2014|
warrior-of-shadow|Warrior of Shadow|skirmisher;utility|Darkness and shadow teleports; invisibility in dim light.|N|Y-2014|
warrior-of-mercy|Warrior of Mercy|healer;striker|Strikes heal allies or harm/poison foes; revive dead.|N|N|
warrior-of-the-elements|Warrior of the Elements|striker;control|Elemental reach and damage on strikes; elemental bursts.|N|Y-2014|BG3 name: Way of the Four Elements
warrior-of-the-mystic-arts|Warrior of the Mystic Arts|caster;striker|Monk with spellcasting and a mystic fighting style.|N|N|
mystic-brews|Warrior of Mystic Brews|tank;striker|WoW brewmaster: drunken technique, brews and stagger defense.|Y|N|WoW; cf. BG3 Drunken Master
oath-of-devotion|Oath of Devotion|tank;support|Sacred Weapon adds Cha to attacks; anti-charm aura.|N|Y-2014|
oath-of-glory|Oath of Glory|striker;support|Inspiring Smite temp HP; athletic prowess; speed aura.|N|N|
oath-of-vengeance|Oath of Vengeance|striker|Vow of Enmity advantage; relentless pursuit; avenging angel form.|N|Y-2014|
oath-of-the-ancients|Oath of the Ancients|tank;control|Nature's Wrath restrains; aura of spell damage resistance.|N|Y-2014|
oath-of-the-noble-genies|Oath of the Noble Genies|striker;support|Elemental smites and genie splendor; elemental shielding aura.|N|N|
oath-of-holy|Oath of the Holy|healer;support|WoW holy paladin: beacon of light and healing auras.|Y|N|WoW
hunter-ranger|Hunter|striker|Hunter's Prey extra damage; defensive tactics vs groups.|N|Y-2014|
beastmaster|Beast Master|summoner;striker|Primal beast companion acts on your bonus action.|N|Y-2014|
fey-wanderer|Fey Wanderer|striker;face|Psychic damage rider; social glamour; fey summons and teleport.|N|N|
gloom-stalker|Gloom Stalker|striker;skirmisher|Ambush first turn; invisible to darkvision; extra attacks.|N|Y-2014|
winter-walker|Winter Walker|striker;control|Frost-themed hunter: rime marks, cold retribution.|N|N|
hollow-warden|Hollow Warden|striker;tank|Wild wrath and hungering might; nature turned violent.|N|N|
thief|Thief|skirmisher;utility|Fast hands bonus actions; climbing; use magic devices.|N|Y-2014|
soulknife|Soulknife|striker;utility|Psychic blades; telepathy; psionic dice boost checks.|N|N|
arcane-trickster|Arcane Trickster|striker;caster;utility|Wizard illusion/enchantment spells; invisible mage hand tricks.|N|Y-2014|
assassin|Assassin|striker|Advantage and big damage against creatures that haven't acted.|N|Y-2014|
scion-of-the-three|Scion of the Three|striker;control|Dread allegiance to evil deities: fear and malevolent aura.|Y|N|
phantom|Phantom|striker;utility|Ghostly damage, soul trinkets, death-touched skills.|N|N|
swashbuckler|Swashbuckler|skirmisher;striker|Fancy footwork evades melee; Sneak Attack in duels; panache charm.|Y|Y-2014|Printed in WoW book (2024 update)
aberrant-sorcery|Aberrant Sorcery|caster;control|Psionic spells, telepathy, psychic defenses and warping.|N|N|
draconic-sorcery|Draconic Sorcery|caster;striker|Natural armor, elemental affinity damage, wings, dragon companion.|N|Y-2014|BG3 name: Draconic Bloodline
clockwork-sorcery|Clockwork Sorcery|support;control|Cancel advantage/disadvantage; protective ward; order trance.|N|N|
wild-magic-sorcery|Wild Magic Sorcery|caster;striker|Random wild magic surges; Tides of Chaos advantage; bend luck.|N|Y-2014|
spellfire-sorcery|Spellfire Sorcery|caster;healer|Spellfire bursts heal or damage; absorb spells.|Y|N|
shadow-sorcery|Shadow Sorcery|caster;skirmisher|Shadow power: hound of ill omen, shadow walk, darkness sight.|N|Y-2014|BG3 analog: Shadow Magic
archfey|Archfey Patron|control;skirmisher|Fey teleport steps; charm and fear defenses.|N|Y-2014|
greate-old-one-patron|Great Old One Patron|control;caster|Telepathy; psychic spells; eldritch hex; thralls.|N|Y-2014|
fiend-patron|Fiend Patron|striker;tank|Temp HP on kills; luck boost; resistance; hurl through hell.|N|Y-2014|
celestial-patron|Celestial Patron|healer;striker|Healing light dice pool; radiant soul damage.|N|N|
undead|Undead Patron|striker;tank|Form of Dread frightens foes; grave-touched necrotic damage.|N|N|
vestige-patron|Vestige Patron|summoner;support|Bonded vestige companion grants powers.|N|N|
evoker|Evoker|caster;striker|Sculpt spells around allies; potent cantrips; overchannel damage.|N|Y-2014|
illusionist|Illusionist|control;utility|Improved illusions; phantasmal creatures; illusory self dodge.|N|Y-2014|
necromancer|Necromancer|summoner;caster|Stronger undead thralls; harvest life from kills.|N|Y-2014|
abjurer|Abjurer|tank;support|Arcane Ward absorbs damage; projected ward; spell breaking.|N|Y-2014|
enchanter|Enchanter|control;face|Hypnotic presence; split enchantments; alter memories.|N|Y-2014|
transmuter|Transmuter|support;utility|Transmuter's stone benefits; shape-shift; master transmutation.|N|Y-2014|
conjurer|Conjurer|summoner;utility|Teleport transpositions; durable summons; focused conjuration.|N|Y-2014|
diviner|Diviner|support;control|Portent dice replace rolls; slot recovery from divination.|N|Y-2014|
bladesinger|Bladesinger|striker;skirmisher|Bladesong adds Int to AC/concentration; extra attack with cantrip.|N|Y-2014|BG3 name: Bladesinging
specialization.blood|Blood (Death Knight specialization)|tank|WoW Death Knight specialization; blood/self-healing tank theme (details unverified).|Y|N|WoW
specialization.Frost|Frost (Death Knight specialization)|striker|WoW Death Knight specialization; frost weapon damage theme (details unverified).|Y|N|WoW
specialization.unholy|Unholy (Death Knight specialization)|striker;summoner|WoW Death Knight specialization; disease and undead minions theme (details unverified).|Y|N|WoW
"""
SUB = {}
for line in RAW.strip().splitlines():
    code, en, roles, s, pi, bg3, note = line.split('|')
    SUB[code] = dict(en=en, roles=roles, summary=s, pi=pi, bg3=bg3, note=note)
