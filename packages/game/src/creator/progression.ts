import {
  ABILITIES,
  type Ability,
  abilityMod,
  type ClassDef,
  type ContentBundle,
  checkFeatPrerequisite,
  INVOCATION_PREREQUISITE,
  type Skill,
} from '@luprodo/rules';
import type { CharacterDraft } from './builder';
import {
  abilityRecord,
  defaultAsiFor,
  equipmentAllowed,
  type FeatSlotSelection,
  featAbilitiesFor,
  type LevelOptions,
  levelOptions,
  skills,
  slotNames,
  unique,
  wizardMastery,
  wizardSignatures,
} from './catalog';
import {
  arcanum,
  chooseSpells,
  discoveries,
  iconicBoons,
  invocations,
  maneuvers,
  metamagic,
  profiles,
  select,
} from './presetProfiles';

function advanceFeats(content: ContentBundle, cls: ClassDef, d: CharacterDraft, o: LevelOptions, fromLevel: number) {
  const profile = profiles[cls.id];
  const primary = cls.primary[0] ?? 'str';
  const secondary = profile?.secondary ?? 'con';
  const totals = abilityRecord((a) => d.baseAbilities[a] + (d.backgroundBonuses[a] ?? 0));
  const used = new Set(o.features);
  for (const slot of o.featSlots) {
    const { level } = slot;
    let chosen: FeatSlotSelection = slot;
    if (!slot.featId && level > fromLevel) {
      const [featId, ability] = (level === 19 ? iconicBoons[cls.id] : profile?.feats[level]) ?? [];
      const available =
        featId &&
        slot.options.includes(featId) &&
        !used.has(featId) &&
        (!ability ||
          (featAbilitiesFor(content, featId).includes(ability) &&
            totals[ability] < (level === 19 ? 30 : 20) &&
            (featId !== 'resilient' || !cls.saves.includes(ability)))) &&
        checkFeatPrerequisite(featId, {
          spellcasting: Boolean(cls.spellcasting || content.subclasses[d.subclassId ?? '']?.spellcasting),
          armor: o.armor,
          abilities: totals,
        });
      if (available && (level === 19 || totals[primary] === 20 || (ability === primary && totals[primary] === 17))) {
        chosen = { featId, ...(ability ? { featAbility: ability } : {}) };
        used.add(featId);
      } else {
        const major = totals[primary] < 20 ? primary : secondary;
        const bonus = defaultAsiFor(totals, [major, secondary, ...cls.primary]);
        chosen = { featId: 'asi', asiBonuses: bonus };
      }
      if (level === 4) Object.assign(d, chosen);
      else {
        d.extraFeats ??= {};
        d.extraFeats[level] = chosen;
      }
    }
    if (chosen.featId === 'asi') {
      const bonus = chosen.asiBonuses ?? (level === 4 ? { [primary]: 2 } : defaultAsiFor(totals, cls.primary));
      for (const a of ABILITIES) totals[a] += bonus[a] ?? 0;
    } else if (chosen.featAbility) {
      totals[chosen.featAbility] = Math.min(
        chosen.featId && o.epicBoons.includes(chosen.featId) ? 30 : 20,
        totals[chosen.featAbility] + 1,
      );
    }
  }
  return totals;
}

// A downgrade can cut a prerequisite off the end of a custom, unordered invocation list.
function selectInvocations(o: LevelOptions, kept: string[], fill: boolean) {
  const order = unique([...kept, ...(fill ? [...invocations, ...o.invocations] : [])]);
  const result: string[] = [];
  function add(id: string) {
    if (!o.invocations.includes(id) || result.includes(id) || result.length >= o.invocationLimit) return;
    const required = INVOCATION_PREREQUISITE[id];
    if (required && !result.includes(required)) {
      if (order.includes(required)) add(required);
      if (!result.includes(required) || result.length >= o.invocationLimit) return;
    }
    result.push(id);
  }
  for (const id of order) add(id);
  return order.filter((id) => result.includes(id));
}

export function bardStarter(subclassId?: string): CharacterDraft['equipment'] {
  const weapons = { mainHand: 'dagger', ranged: 'lightCrossbow' };
  if (subclassId === 'dance') return weapons;
  if (subclassId === 'valor') return { ...weapons, body: 'chainShirt', mainHand: 'rapier', offHand: 'shield' };
  return { ...weapons, body: 'leatherArmor' };
}

// Only the untouched starter changes when the college unlocks. The class preset starts with a shortbow.
function specializeBardStarter(content: ContentBundle, d: CharacterDraft, o: LevelOptions) {
  if (d.subclassId !== 'dance' && d.subclassId !== 'valor') return;
  const starter = bardStarter();
  if (d.id === 'classbard') starter.ranged = 'shortbow';
  if (!slotNames.every((slot) => d.equipment[slot] === starter[slot])) return;
  const next = bardStarter(d.subclassId);
  if (slotNames.every((slot) => !next[slot] || equipmentAllowed(slot, next[slot], content, o))) d.equipment = next;
}

function upgradeGear(
  content: ContentBundle,
  d: CharacterDraft,
  o: LevelOptions,
  totals: Record<Ability, number>,
  preset: boolean,
) {
  const { level, equipment } = d;
  const dex = abilityMod(totals.dex);
  const heavy =
    level >= 9 ? ['plate', 'plateArmor', 'splint', 'chainMail'] : level >= 5 ? ['splint', 'chainMail'] : ['chainMail'];
  const medium = level >= 5 ? ['halfPlate', 'breastplate', 'scaleMail', 'chainShirt'] : ['scaleMail', 'chainShirt'];
  const light = level >= 4 ? ['studdedLeather', 'leather', 'leatherArmor'] : ['leather', 'leatherArmor'];
  const armorAc = (id?: string) => {
    const armor = content.items[id ?? '']?.armor;
    if (!armor) return 10 + dex;
    const cap = armor.maxDex ?? (armor.category === 'heavy' ? 0 : armor.category === 'medium' ? 2 : Infinity);
    return armor.base + (cap === 0 ? 0 : Math.min(dex, cap));
  };
  // Prefer stealth-friendly light armor at equal AC for archers. Never downgrade a custom suit.
  const candidates = d.classId === 'ranger' ? [...light, ...medium] : [...heavy, ...medium, ...light];
  let best = armorAc(equipment.body);
  if (d.subclassId !== 'dance' && (preset || equipment.body)) {
    for (const id of candidates) {
      const armor = content.items[id]?.armor;
      if (!armor || !equipmentAllowed('body', id, content, o) || (armor.strReq ?? 0) > totals.str) continue;
      if (armorAc(id) <= best) continue;
      best = armorAc(id);
      equipment.body = id;
    }
  }
  const potion = 'potionOfHealing';
  const missing = (level >= 11 ? 3 : level >= 5 ? 2 : 1) - d.consumables.filter((id) => id === potion).length;
  if (content.items[potion]?.kind === 'consumable') {
    for (let i = 0; i < missing && d.consumables.length < 20; i++) d.consumables.push(potion);
  }
}

function equipPreset(content: ContentBundle, d: CharacterDraft, o: LevelOptions, mainHand: string) {
  const allowed = (slot: keyof CharacterDraft['equipment'], ...ids: string[]) =>
    ids.find((id) => equipmentAllowed(slot, id, content, o));
  const main = allowed('mainHand', mainHand, 'dagger', 'quarterstaff');
  if (main) d.equipment.mainHand = main;
  const weapon = content.items[main ?? '']?.weapon;
  if (!weapon?.properties.includes('twoHanded')) {
    const off = d.classId === 'rogue' ? allowed('offHand', 'dagger', 'scimitar') : allowed('offHand', 'shield');
    if (off) d.equipment.offHand = off;
  }
  const ranged =
    d.classId === 'monk'
      ? allowed('ranged', 'dart', 'dagger', 'shortbow')
      : ['fighter', 'barbarian', 'paladin', 'cleric'].includes(d.classId)
        ? allowed('ranged', 'javelin', 'spear', 'dagger')
        : allowed('ranged', 'longbow', 'shortbow', 'lightCrossbow', 'dagger');
  if (ranged) d.equipment.ranged = ranged;
}

function fillSpells(content: ContentBundle, d: CharacterDraft, o: LevelOptions, fill: boolean) {
  const pinned = o.alwaysPreparedSpells;
  const available = o.cantrips.filter((id) => !pinned.includes(id) || d.cantrips.includes(id));
  d.cantrips = select(available, o.cantripLimit, d.cantrips, profiles[d.classId]?.cantrips, fill);
  const book = select(o.spells, o.spellLimit, d.spells, [], false);
  const savant = select(o.savantPool, 2, d.savantSpells, ['scorchingRay', 'shatter'], fill);
  if (savant.length) d.savantSpells = savant;
  else delete d.savantSpells;
  const discoveryPool = o.magicalDiscoveriesOptions.filter(
    (id) => !book.includes(id) && (!pinned.includes(id) || d.magicalDiscoveriesSpells?.includes(id)),
  );
  const extra = select(discoveryPool, o.magicalDiscoveriesLimit, d.magicalDiscoveriesSpells, discoveries, fill);
  if (o.magicalDiscoveriesLimit) d.magicalDiscoveriesSpells = extra;
  else delete d.magicalDiscoveriesSpells;
  d.spells = chooseSpells(content, d, o.spells, o.spellLimit, [...pinned, ...savant, ...extra], book, fill);
  const fullBook = [...d.spells, ...savant];
  const mastery =
    o.masteryOptions && (fill || d.spellMastery)
      ? wizardMastery(content, fullBook, d.spellMastery).selected
      : undefined;
  if (mastery) d.spellMastery = mastery;
  else delete d.spellMastery;
  if (o.signatureOptions && (fill || d.signatureSpells))
    d.signatureSpells = wizardSignatures(content, fullBook, d.signatureSpells);
  else delete d.signatureSpells;
  if (o.preparedSpellLimit) {
    d.preparedSpells = chooseSpells(
      content,
      d,
      fullBook.filter((id) => id !== mastery?.[1] && id !== mastery?.[2] && !d.signatureSpells?.includes(id)),
      o.preparedSpellLimit,
      pinned,
      d.preparedSpells,
      fill,
    );
  } else delete d.preparedSpells;
  const arcana: CharacterDraft['mysticArcanum'] = {};
  for (const { circle, options } of o.arcanumChoices) {
    const current = d.mysticArcanum?.[circle];
    const id = select(options, 1, current ? [current] : [], [arcanum[circle]], fill)[0];
    if (id) arcana[circle] = id;
  }
  if (Object.keys(arcana).length) d.mysticArcanum = arcana;
  else delete d.mysticArcanum;
}

/** Operates on a private copy. Resolve grants before dependent choices, equipment and spell pools. */
export function reconcileProgression(
  content: ContentBundle,
  d: CharacterDraft,
  fromLevel: number,
  fill: boolean,
  upgrade: boolean,
  presetWeapon?: string,
) {
  const cls = content.classes[d.classId];
  if (!cls) throw new Error('creator.unknownClass');
  const profile = profiles[cls.id];
  const options = () => levelOptions(content, cls, d.level, d);
  if (d.level < cls.subclassLevel) delete d.subclassId;
  else if (fill && !d.subclassId) {
    const preferred =
      cls.id === 'bard' && (d.plannedBardCollege === 'dance' || d.plannedBardCollege === 'valor')
        ? d.plannedBardCollege
        : d.id === 'scoutmarksman' && cls.id === 'wizard'
          ? 'bellWarden'
          : profile?.subclass;
    d.subclassId = select(
      Object.values(content.subclasses)
        .filter((sub) => sub.classId === cls.id)
        .map((sub) => sub.id),
      1,
      [],
      preferred ? [preferred] : [],
    )[0];
  }
  if (d.subclassId) delete d.plannedBardCollege;
  let o = options();
  if (!o.featLevels.includes(4)) {
    delete d.featId;
    delete d.featAbility;
    delete d.asiBonuses;
  }
  if (d.extraFeats) {
    for (const l of Object.keys(d.extraFeats)) if (!o.featLevels.includes(Number(l))) delete d.extraFeats[Number(l)];
    if (!Object.keys(d.extraFeats).length) delete d.extraFeats;
  }
  if (d.extraFeats?.[19]?.featId !== 'boonOfEnergyResistance') delete d.energyResistances;
  if (d.extraFeats?.[19]?.featId !== 'boonOfSkill') delete d.boonExpertise;
  const style =
    cls.id === 'paladin' && d.id === 'dawnknight'
      ? 'greatWeaponFighting'
      : cls.id === 'fighter' && d.id === 'vanguard'
        ? 'defense'
        : profile?.style;
  for (const [field, pool, preferred] of [
    ['fightingStyleId', o.fightingStyles, style],
    ['divineOrderId', o.divineOrders, 'divineOrderProtector'],
    ['primalOrderId', o.primalOrders, 'primalOrderWarden'],
    ['blessedStrikesId', o.blessedStrikesOptions, 'potentSpellcastingCleric'],
    ['elementalFuryId', o.elementalFuryOptions, 'primalStrike'],
    ['elementalAffinityId', o.elementalAffinityOptions, 'elementalAffinity'],
    ['speciesLineageId', o.speciesLineages, profile?.lineage ?? o.speciesLineageId],
    ['originFeatId', o.originFeats, profile?.origin],
  ] as const) {
    if (d[field] && pool.includes(d[field])) continue;
    if (fill && pool.length) d[field] = preferred && pool.includes(preferred) ? preferred : pool[0];
    else delete d[field];
  }
  o = options();
  if (!o.secondFightingStyles.length) delete d.secondFightingStyleId;
  else if (fill) d.secondFightingStyleId ??= o.secondFightingStyleId;
  const totals = advanceFeats(content, cls, d, o, fill ? fromLevel : d.level);
  // Exact-count fields still receive legal placeholders in manual mode; pendingChoices tells the UI which
  // entries the player may replace. This keeps the returned draft serializable and valid at every jump.
  if (o.invocationLimit) d.invocationIds = selectInvocations(o, d.invocationIds ?? [], true);
  else delete d.invocationIds;
  if (o.maneuverLimit) d.maneuverIds = select(o.maneuvers, o.maneuverLimit, d.maneuverIds, maneuvers, true);
  else delete d.maneuverIds;
  if (o.metamagicLimit) d.metamagicIds = select(o.metamagic, o.metamagicLimit, d.metamagicIds, metamagic, true);
  else delete d.metamagicIds;
  o = options();
  const bg = content.backgrounds[d.backgroundId];
  if (presetWeapon && bg) {
    const pool = o.skills.filter((s) => !bg.skills.includes(s) && !o.fixedSkills.includes(s));
    const classSkills = select(pool, o.skillCount, [], profile?.skills);
    const chosen = [...bg.skills, ...classSkills] as Skill[];
    const extras = skills.filter((s) => !chosen.includes(s) && !o.fixedSkills.includes(s));
    d.skills = [...chosen, ...select(extras, o.extraSkillCount, [], ['perception', 'stealth', 'insight'])];
    equipPreset(content, d, o, presetWeapon);
    o = options();
  }
  if (!o.studentOptions.length) delete d.studentSkill;
  else if (fill) d.studentSkill ??= o.studentSkill;
  if (o.expertiseLimit)
    d.expertiseSkills = select(o.expertiseOptions, o.expertiseLimit, d.expertiseSkills, profile?.expertise, true);
  else delete d.expertiseSkills;
  for (const slot of slotNames) {
    const id = d.equipment[slot];
    if (id && !equipmentAllowed(slot, id, content, o)) delete d.equipment[slot];
  }
  if (cls.id === 'bard' && fill && fromLevel < cls.subclassLevel && d.level >= cls.subclassLevel)
    specializeBardStarter(content, d, o);
  if (upgrade) upgradeGear(content, d, o, totals, Boolean(presetWeapon));
  const equipped = Object.values(d.equipment).flatMap((id) => content.items[id]?.weapon?.kind ?? []);
  d.weaponMasteries = select(
    o.masteries,
    o.masteryLimit,
    d.weaponMasteries,
    [...equipped, 'longbow', 'greatsword', 'warhammer', 'spear'],
    fill,
  );
  fillSpells(content, d, o, fill);
}
