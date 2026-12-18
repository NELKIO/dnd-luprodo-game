# Own-words feat data: name | prerequisite | repeatable | summary. Not rulebook text.
RAW = r"""
Alert||N|Add proficiency bonus to initiative; swap initiative with an ally.
Crafter||N|Three artisan tool proficiencies, shop discount, faster crafting.
Healer||N|Healer's kit lets ally spend a Hit Die to heal; reroll 1s on healing.
Lucky||N|Luck points (= proficiency bonus) grant advantage or impose disadvantage.
Magic Initiate||Y|Two cantrips and one 1st-level spell from Cleric, Druid or Wizard list.
Musician||N|Three instrument proficiencies; give Heroic Inspiration after rests.
Savage Attacker||N|Once per turn roll weapon damage dice twice, keep higher.
Skilled||Y|Proficiency in any three skills or tools.
Tavern Brawler||N|Better unarmed strikes, reroll 1s, push on hit, improvised weapons.
Tough||N|Max HP increases by 2 per character level.
Ability Score Improvement|Level 4+|Y|+2 to one ability or +1 to two abilities.
Actor|Level 4+; Cha 13+|N|+1 Cha; advantage on impersonation; mimic voices.
Athlete|Level 4+; Str or Dex 13+|N|+1 Str/Dex; climb speed, quick stand, running jumps.
Charger|Level 4+; Str or Dex 13+|N|+1 Str/Dex; dash bonus and extra damage or push after charging.
Chef|Level 4+|N|+1 Con/Wis; cook's tools; treats grant temp HP, extra healing on rests.
Crossbow Expert|Level 4+; Dex 13+|N|+1 Dex; ignore loading, no penalty in melee, dual-wield crossbows.
Crusher|Level 4+|N|+1 Str/Con; push on bludgeoning hits; crits grant ally advantage.
Defensive Duelist|Level 4+; Dex 13+|N|+1 Dex; reaction adds proficiency to AC with finesse weapon.
Dual Wielder|Level 4+; Str or Dex 13+|N|+1 Str/Dex; extra off-hand attack with non-light weapons.
Durable|Level 4+|N|+1 Con; advantage on death saves; bonus action Hit Die healing.
Elemental Adept|Level 4+; Spellcasting or Pact Magic|Y|+1 casting stat; ignore resistance to one element, treat 1s as 2s.
Fey-Touched|Level 4+|N|+1 Int/Wis/Cha; Misty Step plus one 1st-level divination/enchantment spell.
Grappler|Level 4+; Str or Dex 13+|N|+1 Str/Dex; punch and grab, advantage vs grappled, drag freely.
Great Weapon Master|Level 4+; Str 13+|N|+1 Str; heavy weapon hits add proficiency damage; bonus attack on crit/kill.
Heavily Armored|Level 4+; Medium armor training|N|+1 Str/Con; heavy armor training.
Heavy Armor Master|Level 4+; Heavy armor training|N|+1 Str/Con; reduce physical damage by proficiency bonus.
Inspiring Leader|Level 4+; Wis or Cha 13+|N|+1 Wis/Cha; grant temp HP to allies after rests or initiative.
Keen Mind|Level 4+; Int 13+|N|+1 Int; one knowledge skill expertise; Study as bonus action.
Lightly Armored|Level 4+|N|+1 Str/Dex; light armor and shield training.
Mage Slayer|Level 4+|N|+1 Str/Dex; hits break concentration; reroll failed mental save once.
Martial Weapon Training|Level 4+|N|+1 Str/Dex; martial weapon proficiency.
Medium Armor Master|Level 4+; Medium armor training|N|+1 Str/Dex; Dex up to +3 to AC in medium armor.
Moderately Armored|Level 4+; Light armor training|N|+1 Str/Dex; medium armor and shield training.
Mounted Combatant|Level 4+|N|+1 Str/Dex/Wis; advantage vs unmounted, protect mount.
Observant|Level 4+; Int or Wis 13+|N|+1 Int/Wis; skill expertise; Search as bonus action.
Piercer|Level 4+|N|+1 Str/Dex; reroll a piercing damage die; bigger crits.
Poisoner|Level 4+|N|+1 Dex/Int; poisons ignore resistance; brew potent poison.
Polearm Master|Level 4+; Str or Dex 13+|N|+1 Str/Dex; butt-end bonus attack; reaction hit when foes enter reach.
Resilient|Level 4+|N|+1 to an ability and proficiency in its saves.
Ritual Caster|Level 4+; Int, Wis or Cha 13+|N|+1 casting stat; learn ritual spells, quick ritual casting.
Sentinel|Level 4+; Str or Dex 13+|N|+1 Str/Dex; opportunity hits stop movement; punish attacks on allies.
Shadow-Touched|Level 4+|N|+1 Int/Wis/Cha; Invisibility plus one 1st-level illusion/necromancy spell.
Sharpshooter|Level 4+; Dex 13+|N|+1 Dex; ignore cover, no long-range or melee penalty.
Shield Master|Level 4+; Shield training|N|+1 Str; shield bash to push/prone; reaction to avoid Dex save damage.
Skill Expert|Level 4+|N|+1 any ability; one skill proficiency and one expertise.
Skulker|Level 4+; Dex 13+|N|+1 Dex; blindsight 10 ft, hide in fog, misses don't reveal you.
Slasher|Level 4+|N|+1 Str/Dex; slashing hits reduce speed; crits hinder target.
Speedy|Level 4+; Dex or Con 13+|N|+1 Dex/Con; +10 speed, dash over difficult terrain, opportunity attacks at disadvantage.
Spell Sniper|Level 4+; Spellcasting or Pact Magic|N|+1 casting stat; ignore cover, longer range, no melee penalty.
Telekinetic|Level 4+|N|+1 Int/Wis/Cha; invisible Mage Hand; bonus action telekinetic shove.
Telepathic|Level 4+|N|+1 Int/Wis/Cha; telepathic speech and Detect Thoughts once per day.
War Caster|Level 4+; Spellcasting or Pact Magic|N|+1 casting stat; concentration advantage; cast spell as opportunity attack.
Weapon Master|Level 4+|N|+1 Str/Dex; mastery property of one extra weapon kind.
Archery|Fighting Style feature|N|+2 to ranged weapon attack rolls.
Blind Fighting|Fighting Style feature|N|Blindsight 10 feet.
Defense|Fighting Style feature|N|+1 AC while wearing armor.
Dueling|Fighting Style feature|N|+2 damage with a one-handed melee weapon and no other weapon.
Great Weapon Fighting|Fighting Style feature|N|Treat 1s and 2s on two-handed weapon damage dice as 3s.
Interception|Fighting Style feature|N|Reaction reduces damage to an adjacent ally.
Protection|Fighting Style feature|N|Reaction imposes disadvantage on attacks vs adjacent ally (shield).
Thrown Weapon Fighting|Fighting Style feature|N|+2 damage with thrown weapons, draw as part of attack.
Two-Weapon Fighting|Fighting Style feature|N|Add ability modifier to off-hand attack damage.
Unarmed Fighting|Fighting Style feature|N|Bigger unarmed damage die; damage grappled creatures.
Boon of Combat Prowess|Level 19+|N|+1 ability; once per turn turn a miss into a hit.
Boon of Dimensional Travel|Level 19+|N|+1 ability; short teleport after Attack or Magic action.
Boon of Energy Resistance|Level 19+|N|+1 ability; resist two energy types; redirect damage.
Boon of Fate|Level 19+|N|+1 ability; add or subtract 2d4 from a nearby d20 test.
Boon of Fortitude|Level 19+|N|+1 ability; +40 max HP and extra healing.
Boon of Irresistible Offense|Level 19+|N|+1 Str/Dex; physical damage ignores resistance; big crit bonus.
Boon of Recovery|Level 19+|N|+1 ability; avoid dropping to 0 once; pool of d10 healing.
Boon of Skill|Level 19+|N|+1 ability; proficiency in all skills, one extra expertise.
Boon of Speed|Level 19+|N|+1 ability; +30 speed; disengage as bonus action.
Boon of Spell Recall|Level 19+; Spellcasting feature|N|+1 casting stat; free casting of low-level slot spells.
Boon of the Night Spirit|Level 19+|N|+1 ability; invisibility in dim light/darkness, resistances there.
Boon of Truesight|Level 19+|N|+1 ability; truesight 60 feet.
Cult of the Dragon Initiate||N|Draconic language; dragon-flavoured intimidation and dread bonus.
Emerald Enclave Fledgling||N|Speak with Animals always prepared; nature-themed support.
Harper Agent||N|Thieves' Cant, instrument; Help action distracts and hinders foes.
Lords' Alliance Agent||N|Critical hits grant an ally Heroic Inspiration.
Purple Dragon Rook||N|Social skill proficiency; rallying cry grants temp HP at initiative.
Spellfire Spark||N|Absorb magic damage once per turn; spellfire cantrip.
Tyro of the Gauntlet||N|Reaction to stop ally forced movement; righteous support.
Zhentarim Ruffian||N|Reroll opportunity attack damage; share Heroic Inspiration with allies.
Cold Caster|Level 4+|N|+1 Int/Wis/Cha; Ray of Frost; cold spells hinder and harm.
Dragonscarred|Level 4+; Cult of the Dragon Initiate|N|+1 Con/Cha; damage resistance and draconic benefits.
Enclave Magic|Level 4+; Emerald Enclave Fledgling|N|+1 Int/Wis/Cha; animal rapport and nature spells.
Fairy Trickster|Level 4+|N|+1 Dex/Cha; fey paths on Disengage; fey trickery spells.
Genie Magic|Level 4+|N|+1 Int/Wis/Cha; wish-style casting of 1st-level spells.
Harper Teamwork|Level 4+; Harper Agent|N|+1 Dex/Cha; Help action adds damage or hindrance.
Lordly Resolve|Level 4+; Lords' Alliance Agent|N|+1 Str/Cha; bonus action banner rallies allies.
Mythal Touched|Level 4+|N|+1 Int/Wis/Cha; reaction protection against spell attacks and saves.
Order's Resilience|Level 4+; Tyro of the Gauntlet|N|+1 Str/Wis/Cha; stand from prone cheaply; resilience.
Purple Dragon Commandant|Level 4+; Purple Dragon Rook or Martial weapon proficiency|N|+1 Str/Dex; rally allies with commands.
Spellfire Adept|Level 4+; Spellfire Spark or Spellcasting/Pact Magic|N|+1 Int/Wis/Cha; enhanced spellfire absorption and healing.
Zhentarim Tactics|Level 4+; Zhentarim Ruffian|N|+1 Dex/Cha; immediate retaliation when allies are hit.
Street Justice|Level 4+|N|+1 Str/Dex; allies gain advantage vs your grappled targets.
Boon of Bloodshed|Level 19+|N|+1 ability; benefits when enemies drop to 0 HP.
Boon of the Furious Storm|Level 19+; Spellcasting or Pact Magic|N|+1 Int/Wis/Cha; storm eye aura, lightning and thunder power.
Boon of the Soul Drinker|Level 19+|N|+1 ability; cold/necrotic resistance; drain life on kills.
Boon of the Bright Sun|Level 19+|N|+1 Con/Wis/Cha; bonus action sunlight emanation harms foes.
Boon of Terror|Level 19+|N|+1 Cha; immune to fear; frighten foes broadly.
Boon of Revelry|Level 19+|N|+1 Int/Wis/Cha; Otto's Irresistible Dance always prepared; revel effects.
Boon of Poison Mastery|Level 19+|N|+1 ability; immune to poison; potent toxins.
Boon of Fortune's Favor|Level 19+|N|+1 ability; reroll failed saves.
Boon of Exquisite Radiance|Level 19+|N|+1 ability; slain creatures cannot rise as undead; radiant power.
Boon of Fluid Forms|Level 19+|N|+1 Int/Wis/Cha; Magic action shapeshift into humanoid forms.
Boon of Desperate Resilience|Level 19+|N|+1 Str/Con; resist all damage while bloodied.
Boon of Communication|Level 19+|N|+1 Int/Wis/Cha; no disadvantage on social checks; understand speech.
Boon of Bountiful Health|Level 19+|N|+1 ability; increased temporary HP and healing.
Tireless Reveler||N|Gain Heroic Inspiration when nearby ally spends theirs.
Vampire Hunter||N|Advantage escaping restraints; reaction to reduce necrotic damage.
Vampire's Plaything||N|Brew a healing potion or antitoxin after long rest.
Bloodlust|Level 4+|N|+1 Str/Dex/Con; better Hit Die healing; bloodlust benefits.
Bomber|Level 4+|N|+1 Dex; throw flasks/vials as part of Attack with better accuracy.
Cloying Mists|Level 4+|N|+1 Int/Wis/Cha; Fog Cloud always prepared; mist tricks.
Delicious Pain|Level 4+|N|+1 ability; reaction after physical damage to toughen up.
Light Bringer|Level 4+|N|+1 Int/Wis/Cha; Light cantrip; radiant sacred magic.
Love Bites|Level 4+|N|+1 ability; melee damage lets you drain a bit of life.
Putrefy|Level 4+|N|+1 ability; boost necrotic damage rolls.
Rebuke|Level 4+|N|+1 ability; boost radiant damage rolls.
Treacherous Allure|Level 4+|N|+1 Int/Wis/Cha; Charm Person always prepared; charming presence.
Vampire Touched|Level 4+|N|+1 Int/Wis/Cha; gain vampiric illusion/necromancy spells.
Boon of Blazing Dawn|Level 19+|N|+1 ability; immune to radiant; searing sunlight attacks.
Boon of Looming Shadows|Level 19+|N|+1 ability; extended reach with shadows on Attack action.
Boon of Misty Escape|Level 19+|N|+1 Int/Wis/Cha; turn to mist instead of dropping to 0 HP.
Shadowmoor Hexer||N|Hex always prepared; free casting once per long rest.
Child of the Sun||N|Allies near you resist blindness; Faerie Fire spell.
Aberrant Dragonmark|Eberron campaign; no other Dragonmark|N|Aberrant mark: reaction boost to failed Con saves, minor spells.
Mark of Detection|Eberron campaign; no other Dragonmark|N|Bonus d4 on Investigation/Insight; detection spells.
Mark of Finding|Eberron campaign; no other Dragonmark|N|Bonus d4 on Perception/Survival; tracking spells.
Mark of Handling|Eberron campaign; no other Dragonmark|N|Bonus d4 on Nature/Animal Handling; beast spells.
Mark of Healing|Eberron campaign; no other Dragonmark|N|Bonus d4 on Medicine/herbalism; healing spells.
Mark of Hospitality|Eberron campaign; no other Dragonmark|N|Bonus d4 on Persuasion/cooking; hospitality spells.
Mark of Making|Eberron campaign; no other Dragonmark|N|Bonus d4 on Arcana/artisan tools; crafting spells.
Mark of Passage|Eberron campaign; no other Dragonmark|N|+5 speed; bonus d4 on Athletics/vehicles; travel spells.
Mark of Scribing|Eberron campaign; no other Dragonmark|N|Bonus d4 on History/calligraphy; communication spells.
Mark of Sentinel|Eberron campaign; no other Dragonmark|N|Bonus d4 on Insight/Perception; protective spells.
Mark of Shadow|Eberron campaign; no other Dragonmark|N|Bonus d4 on Stealth/Performance; illusion spells.
Mark of Storm|Eberron campaign; no other Dragonmark|N|Bonus d4 on Acrobatics/navigation; wind and storm spells.
Mark of Warding|Eberron campaign; no other Dragonmark|N|Bonus d4 on Investigation/thieves' tools; warding spells.
Greater Aberrant Mark|Eberron campaign; Level 4+; Aberrant Dragonmark|N|+1 Con; stronger aberrant resilience and magic.
Greater Mark of Detection|Eberron campaign; Level 4+; Mark of Detection|N|+1 ability; upgraded Detection mark powers.
Greater Mark of Finding|Eberron campaign; Level 4+; Mark of Finding|N|+1 ability; upgraded Finding mark powers.
Greater Mark of Handling|Eberron campaign; Level 4+; Mark of Handling|N|+1 ability; upgraded Handling mark powers.
Greater Mark of Healing|Eberron campaign; Level 4+; Mark of Healing|N|+1 ability; upgraded Healing mark powers.
Greater Mark of Hospitality|Eberron campaign; Level 4+; Mark of Hospitality|N|+1 ability; upgraded Hospitality mark powers.
Greater Mark of Making|Eberron campaign; Level 4+; Mark of Making|N|+1 ability; upgraded Making mark powers.
Greater Mark of Passage|Eberron campaign; Level 4+; Mark of Passage|N|+1 ability; upgraded Passage mark powers.
Greater Mark of Scribing|Eberron campaign; Level 4+; Mark of Scribing|N|+1 ability; upgraded Scribing mark powers.
Greater Mark of Sentinel|Eberron campaign; Level 4+; Mark of Sentinel|N|+1 ability; upgraded Sentinel mark powers.
Greater Mark of Shadow|Eberron campaign; Level 4+; Mark of Shadow|N|+1 ability; upgraded Shadow mark powers.
Greater Mark of Storm|Eberron campaign; Level 4+; Mark of Storm|N|+1 ability; upgraded Storm mark powers.
Greater Mark of Warding|Eberron campaign; Level 4+; Mark of Warding|N|+1 ability; upgraded Warding mark powers.
Potent Dragonmark|Eberron campaign; Level 4+; any Dragonmark feat|N|+1 to mark casting stat; stronger dragonmark spells.
Boon of Siberys|Eberron campaign; Level 19+|N|+1 ability; learn a high-level spell as aberrant magic.
Sharp Eye||N|Advantage on checks during Study or Search actions (limited uses).
Survivor||N|Reroll low initiative rolls; survival-oriented benefits.
Aberrant Anatomy|Ravenloft campaign|N|Dark Gift: warped body grants unusual traits with a drawback.
Echoing Soul|Ravenloft campaign|N|Dark Gift: two skill proficiencies from a past life, with a cost.
Gathered Whispers|Ravenloft campaign|N|Dark Gift: whispering spirits grant divination magic.
Living Shadow|Ravenloft campaign|N|Dark Gift: your shadow acts on its own; shadow magic.
Mist Walker|Ravenloft campaign|N|Dark Gift: move through the Mists, but they hunt you.
Second Skin|Ravenloft campaign|N|Dark Gift: alternate monstrous form.
Symbiotic Being|Ravenloft campaign|N|Dark Gift: a second creature lives inside you and helps.
Touch of Death|Ravenloft campaign|N|Dark Gift: deadly touch spell and necrotic power.
Watchers|Ravenloft campaign|N|Dark Gift: see through vermin eyes.
Arcane Artist||N|Minor Illusion cantrip; inspiring artistic magic.
Arcane Eloquence||N|Vicious Mockery cantrip; persuasive speaker benefits.
Arcane Infiltrator||N|Friends cantrip; distraction tricks.
Arcane Omens||N|Guidance cantrip; favorable omens.
Arcane Overload||N|Fire Bolt cantrip; surge of power.
Arcane Safeguard||N|Resistance cantrip; protective casting.
Arcane Undertaker||N|Necromancy cantrip from Wizard or Cleric list; grave-tending tricks.
Familiar Friend||N|Find Familiar always prepared; free casting.
Portal Jumper||N|Resistance to necrotic, psychic or radiant; short portal hops.
Transmuted Anatomy||N|+5 speed; advantage vs shape-changing effects.
Abjuration Adept|Level 4+; Spellcasting or Pact Magic|N|+1 Int/Wis/Cha; extra abjuration spells and school perk.
Conjuration Adept|Level 4+; Spellcasting or Pact Magic|N|+1 Int/Wis/Cha; extra conjuration spells and school perk.
Divination Adept|Level 4+; Spellcasting or Pact Magic|N|+1 Int/Wis/Cha; extra divination spells and school perk.
Enchantment Adept|Level 4+; Spellcasting or Pact Magic|N|+1 Int/Wis/Cha; extra enchantment spells and school perk.
Elemental Familiar|Level 4+; Familiar Friend|N|+1 ability; infuse familiar with elemental energy.
Evocation Adept|Level 4+; Spellcasting or Pact Magic|N|+1 Int/Wis/Cha; extra evocation spells and school perk.
Illusion Adept|Level 4+; Spellcasting or Pact Magic|N|+1 Int/Wis/Cha; extra illusion spells and school perk.
Necromancy Adept|Level 4+; Spellcasting or Pact Magic|N|+1 Int/Wis/Cha; extra necromancy spells and school perk.
Transmutation Adept|Level 4+; Spellcasting or Pact Magic|N|+1 Int/Wis/Cha; extra transmutation spells and school perk.
Magic Connoisseur|Level 4+; Magic Initiate|N|+1 Int/Wis/Cha; extra 1st-level spells from several lists.
Otherworldly Familiar|Level 4+; Familiar Friend|N|+1 ability; summon familiar in otherworldly forms.
Soothing Familiar|Level 4+; Familiar Friend|N|+1 ability; familiar emits healing emanation.
Spell Resistant|Level 4+|N|+1 Dex/Con; resistance to a chosen spell damage type.
Spell Subterfuge|Level 4+; Spellcasting or Pact Magic|N|+1 Int/Wis/Cha; conceal your spellcasting.
Warlike Familiar|Level 4+; Familiar Friend|N|+1 ability; Battle Familiar always prepared.
Arcane Warrior|Fighting Style feature|N|Two Wizard cantrips; spellcasting for warriors.
Boon of Erupting Spellpower|Level 19+; Spellcasting or Pact Magic|N|+1 Int/Wis/Cha; overcharge spells for extra effect.
Boon of the Iron Mind|Level 19+|N|+1 ability; concentration is very hard to break.
Boon of Magic School Mastery|Level 19+; Spellcasting or Pact Magic|N|+1 Int/Wis/Cha; mastery of one school of magic.
Clearcasting|Level 4+|N|+1 Int; spell crit lets you cast again as reaction.
Fingers of Frost|Level 4+|N|+1 Int; cold spells ignore resistance; frostbite effects.
Hot Streak|Level 4+|N|+1 Int; fire spells ignore resistance; ignition effects.
Elusive Brawler|Level 4+; Dex and Wis 13+|N|+1 Dex/Wis; reaction dodge reduces damage.
Enveloping Mist|Level 4+; Dex and Wis 13+|N|+1 Dex/Wis; mist healing tied to spells and features.
Fists of Fury|Level 4+; Dex and Wis 13+|N|+1 Dex/Wis; stronger unarmed/monk weapon damage.
Stagger and Sway|Level 4+; Dex and Wis 13+|N|+1 Dex/Wis; stagger part of damage over time.
Inscription Adept|Level 4+; calligrapher's, cartographer's or painter's tools|N|Symbol magic using artist tools.
Arathi Heritage|Warcraft campaign; Human species|N|Fey-descended human; advantage vs charm and fey magic.
Child of the Sea|Warcraft campaign; Human species|N|Swim speed and long breath holding.
Will to Survive|Warcraft campaign; Human species|N|Act while incapacitated but conscious.
"""
FEAT = {}
for line in RAW.strip().splitlines():
    n, pre, rep, s = line.split('|')
    FEAT[n.strip()] = (pre.strip(), rep.strip(), s.strip())
