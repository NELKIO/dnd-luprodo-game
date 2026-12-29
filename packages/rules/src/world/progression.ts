import { despawnSummon } from '../combat/summons';
import { type Draft, reject } from '../context';
import { applyHealing } from '../effects/life';
import { emit } from '../events/emit';
import { ABILITIES, abilityMod, SKILL_ABILITY } from '../math/abilities';
import { evaluateValue } from '../math/values';
import { collectModifiers } from '../modifiers/collect';
import { fortitudeBonus } from '../pipeline/apex';
import { preparePortent } from '../pipeline/decisions';
import { addUsage, featuresOf, resetUsage, usageOf } from '../pipeline/economy';
import { cloneState } from '../pipeline/session';
import { effectiveScore } from '../queries/abilities';
import { abilityIncreaseCap, characterLevel, pactSlotSpec, templateOf } from '../queries/creature';
import { rollDie } from '../rng/dice';
import { removeStatuses, removeStatusInstance } from '../statuses/apply';
import { endConcentration } from '../statuses/concentration';
import { endStatusesOnEvent } from '../statuses/tick';
import type { Command, LevelUpChoice } from '../types/commands';
import type { Choice, ClassDef, ContentBundle, DurationSpec } from '../types/content';
import type { Ability, ValueExpr } from '../types/core';
import type { Creature, InstanceDuration } from '../types/state';
import {
  BOON_ABILITY_OPTIONS,
  BOON_ENERGIES,
  checkFeatPrerequisite,
  FEAT_ABILITY_OPTIONS,
  featSpellcasting,
  INVOCATION_MIN_LEVEL,
  INVOCATION_PREREQUISITE,
  mysticArcanumOptions,
  savantOptions,
  signatureSpellOptions,
  spellLevel,
  spellMasteryOptions,
  WIZARD_PREPARED,
} from './choices';

export const MAX_CHARACTER_LEVEL = 20;

// Индекс — уровень персонажа. Опыт общий, при повышении не списывается.
export const XP_FOR_LEVEL: readonly number[] = [
  0, 0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225_000,
  265_000, 305_000, 355_000,
];
export function awardXp({ s, out }: Pick<Draft, 's' | 'out'>, amount: number): void {
  const before = s.xp;
  s.xp += amount;
  emit(s, out, { t: 'xp', amount, total: s.xp });
  for (const who of s.party.members) {
    const c = s.entities[who];
    if (!c) continue;
    const level = characterLevel(c) + 1;
    const threshold = XP_FOR_LEVEL[level];
    if (level <= MAX_CHARACTER_LEVEL && threshold !== undefined && before < threshold && threshold <= s.xp)
      emit(s, out, { t: 'levelUpAvailable', who, level });
  }
}

type LevelCommand = Extract<Command, { t: 'levelUp' }>;

function applyFeat({ s, content }: Draft, c: Creature, def: ClassDef, choices: Choice[], pick: LevelUpChoice) {
  const slot = choices.find((ch) => ch.c === 'feature' && (ch.id === 'feat' || ch.id === 'epicBoon'));
  const options = slot?.c === 'feature' ? [...(content.lists[slot.from]?.items ?? [])] : undefined;
  if (options && characterLevel(c) >= 19)
    options.push(
      ...(content.lists.levelFourFeats?.items ?? []),
      ...Object.values(content.features)
        .filter((f) => f.category === 'epicBoon')
        .map((f) => f.id),
    );
  const asi = options?.includes('asi') || choices.some((ch) => ch.c === 'abilityScoreImprovement');
  const id = pick.featId ?? (asi ? 'asi' : undefined);
  if (pick.energyResistances !== undefined && id !== 'boonOfEnergyResistance') reject('notKnown');
  if (pick.boonExpertise !== undefined && id !== 'boonOfSkill') reject('notKnown');
  if (!id) {
    if (pick.asiBonuses !== undefined || pick.featAbility !== undefined || pick.featId !== undefined)
      reject('notKnown');
    return;
  }
  const mods = collectModifiers(s, c.id, content, { skipAuras: true }).filter(
    ({ source }) => source.kind === 'feature' || source.kind === 'class',
  );
  const score = (a: Ability) => effectiveScore(c, mods, a);
  if (id === 'asi') {
    if (!asi || pick.featAbility !== undefined) reject('notKnown');
    if (pick.asiBonuses !== undefined) {
      const bonus = pick.asiBonuses;
      if (!bonus || typeof bonus !== 'object' || Array.isArray(bonus)) reject('notKnown');
      let total = 0;
      for (const [key, n] of Object.entries(bonus)) {
        const a = key as Ability;
        if (!ABILITIES.includes(a) || (n !== 1 && n !== 2) || score(a) + n > 20) reject('notKnown');
        c.abilities[a] += n;
        total += n;
      }
      if (total !== 2) reject('notKnown');
    } else {
      const order = [...new Set<Ability>([...def.primary, 'con', 'dex', ...ABILITIES])];
      for (let i = 0; i < 2; i++) {
        const a = order.find((k) => score(k) < 20);
        if (a) c.abilities[a]++;
      }
    }
  } else {
    if (
      pick.asiBonuses !== undefined ||
      !options?.includes(id) ||
      !content.features[id] ||
      c.features.includes(id) ||
      (id === 'magicInitiateWizard' && c.features.includes('magicInitiate'))
    )
      reject('notKnown');
    const casting = featSpellcasting(content, c.classes);
    const scores = Object.fromEntries(ABILITIES.map((a) => [a, score(a)]));
    if (!checkFeatPrerequisite(id, { ...casting, armor: c.proficiencies.armor, abilities: scores })) reject('notKnown');
    const feature = content.features[id];
    const epic = feature?.category === 'epicBoon';
    if (characterLevel(c) < Math.max(feature?.minLevel ?? 1, epic ? 19 : 1)) reject('notKnown');
    const spec =
      feature?.abilityOptions ?? BOON_ABILITY_OPTIONS[id] ?? FEAT_ABILITY_OPTIONS[id] ?? (epic ? ABILITIES : undefined);
    const abilities = spec?.filter((a) => id !== 'resilient' || !c.proficiencies.saves.includes(a)) ?? [];
    const cap = (a: Ability) => abilityIncreaseCap(epic ? 'epicBoon' : 'ordinary', a);
    const a = pick.featAbility ?? abilities.find((x) => score(x) < cap(x)) ?? abilities[0];
    if (a !== undefined) {
      if (!abilities.includes(a)) reject('notKnown');
      if (id === 'boonOfIrresistibleOffense') {
        if (a !== 'str' && a !== 'dex') reject('notKnown');
        c.irresistibleAbility = a;
      }
      if (id === 'telekinetic') c.telekineticAbility = a;
      if (id === 'resilient') {
        c.resilientAbility = a;
        c.proficiencies.saves.push(a);
      }
      if (
        score(a) < cap(a) &&
        !content.features[id]?.modifiers?.some((m) => m.m === 'ability' && m.ability === a && m.add === 1)
      )
        c.abilities[a]++;
    } else if (spec || pick.featAbility !== undefined) reject('notKnown');
    if (epic) {
      c.epicBoonIds ??= [];
      c.epicBoonIds.push(id);
    }
    if (id === 'boonOfEnergyResistance') {
      const types = pick.energyResistances ?? BOON_ENERGIES.slice(0, 2);
      setEnergyResistances(c, types);
    }
    if (id === 'boonOfSkill') {
      const skills = Object.keys(SKILL_ABILITY);
      for (const skill of skills) c.proficiencies.skills[skill] ||= 1;
      const eligible = skills.filter((skill) => c.proficiencies.skills[skill] === 1);
      const chosen = pick.boonExpertise ?? eligible[0];
      if (!chosen || !eligible.includes(chosen)) reject('notKnown');
      c.proficiencies.skills[chosen] = 2;
    }
  }
  if (content.features[id] && !c.features.includes(id)) c.features.push(id);
}

function select(ids: string[] | undefined, options: string[], count: number, exact = true): string[] {
  if (ids === undefined) return options.slice(0, count);
  if (
    !Array.isArray(ids) ||
    ids.length > count ||
    (exact && ids.length !== count) ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !options.includes(id))
  )
    reject('notKnown');
  return ids;
}

function applyFeatures(content: ContentBundle, c: Creature, level: number, choices: Choice[], pick: LevelUpChoice) {
  const single = (id?: string) => (id === undefined ? undefined : [id]);
  if (pick.fightingStyleId !== undefined && pick.secondFightingStyleId !== undefined) reject('notKnown');
  const selections = new Map([
    ['fightingStyle', single(pick.secondFightingStyleId ?? pick.fightingStyleId)],
    ['blessedStrikes', single(pick.blessedStrikesId)],
    ['elementalFury', single(pick.elementalFuryId)],
    ['elementalAffinity', single(pick.elementalAffinityId)],
    ['maneuvers', pick.maneuverIds],
    ['invocations', pick.invocationIds],
    ['metamagic', pick.metamagicIds],
    ['skills', pick.skills],
    ['expertise', pick.expertiseSkills],
  ]);
  const extended = choices.some((ch) => ch.c === 'feature' && ch.id === 'invocations');
  for (const ch of choices) {
    if (ch.c !== 'feature' && ch.c !== 'skills' && ch.c !== 'expertise') continue;
    if (ch.c === 'feature' && (ch.id === 'feat' || ch.id === 'epicBoon' || (extended && ch.id === 'invocationsL7')))
      continue;
    const key = ch.c === 'feature' ? (ch.id === 'invocationsL7' ? 'invocations' : ch.id) : ch.c;
    const requested = selections.get(key);
    selections.delete(key);
    const list = content.lists[ch.from]?.items ?? [];
    if (ch.c !== 'feature') {
      const ranks = c.proficiencies.skills;
      const options = list.filter(
        (id) => Object.hasOwn(SKILL_ABILITY, id) && (ch.c === 'skills' ? !ranks[id] : ranks[id] === 1),
      );
      for (const id of select(requested, options, ch.count)) ranks[id] = ch.c === 'skills' ? 1 : 2;
      continue;
    }
    const options = list.filter((id) => {
      if (!content.features[id] || c.features.includes(id)) return false;
      if (key !== 'invocations') return true;
      if (level < (INVOCATION_MIN_LEVEL[id] ?? 1)) return false;
      const required = INVOCATION_PREREQUISITE[id];
      return requested !== undefined || !required || c.features.includes(required);
    });
    if (key === 'invocations' && options.includes('devouringBlade'))
      options.sort((a, b) => Number(b === 'devouringBlade') - Number(a === 'devouringBlade'));
    const ids = select(requested, options, ch.count);
    c.features.push(...ids);
    // Two picks gained at the same level may satisfy each other's prerequisites.
    if (key === 'invocations') {
      for (const id of ids) {
        const required = INVOCATION_PREREQUISITE[id];
        if (required && !c.features.includes(required)) reject('notKnown');
      }
    }
  }
  for (const ids of selections.values()) if (ids !== undefined) reject('notKnown');
}

function learnSpells(content: ContentBundle, c: Creature, choices: Choice[], pick: LevelUpChoice, classId: string) {
  const swap = pick.replaceMysticArcanum;
  if (swap !== undefined) {
    if (!swap || classId !== 'warlock' || Object.keys(swap).length !== 2 || ![6, 7, 8, 9].includes(swap.circle))
      reject('notKnown');
    const old = c.mysticArcanum?.[swap.circle];
    if (!old || old === swap.spell || !mysticArcanumOptions(content, swap.circle).includes(swap.spell))
      reject('notKnown');
    c.mysticArcanum = { ...c.mysticArcanum, [swap.circle]: swap.spell };
    if (!c.preparedSpells?.includes(old)) c.actions = c.actions.filter((id) => id !== old);
    if (!c.actions.includes(swap.spell)) c.actions.push(swap.spell);
  }
  const arcana = choices.filter((ch) => ch.c === 'mysticArcanum');
  const requested = pick.mysticArcanum;
  if (
    requested !== undefined &&
    (!requested ||
      typeof requested !== 'object' ||
      Array.isArray(requested) ||
      !arcana.length ||
      ![null, Object.prototype].includes(Object.getPrototypeOf(requested)) ||
      Reflect.ownKeys(requested).length !== arcana.length)
  )
    reject('notKnown');
  for (const { circle } of arcana) {
    const options = mysticArcanumOptions(content, circle);
    // As with other selections, legacy commands without a choice get a deterministic default.
    const id = requested === undefined ? options[0] : requested[circle];
    if (!id || !options.includes(id) || c.mysticArcanum?.[circle]) reject('notKnown');
    c.mysticArcanum = { ...c.mysticArcanum, [circle]: id };
    if (!c.actions.includes(id)) c.actions.push(id);
  }
  const template = templateOf(c, content);
  const known = new Set([...c.actions, ...c.reactions, ...(template?.actions ?? []), ...(template?.reactions ?? [])]);
  for (const id of c.features) {
    const grants = content.features[id]?.grants;
    for (const spell of [...(grants?.actions ?? []), ...(grants?.reactions ?? [])]) known.add(spell);
  }
  const pools = choices.filter((ch) => ch.c === 'spells');
  const mastery = choices.some((ch) => ch.c === 'spellMastery');
  const wizard = classId === 'wizard' ? c.classes.find((cl) => cl.classId === 'wizard') : undefined;
  if (wizard && (!c.spellbook || !c.preparedSpells)) {
    // Legacy saves stored elective spells directly among actions and reactions. Don't
    // count cantrips, unrelated powers or always-prepared feature grants against the cap.
    const list = new Set(content.lists.wizardSpells?.items ?? []);
    const grants = new Set(
      c.features.flatMap((id) => {
        const g = content.features[id]?.grants;
        return [...(g?.actions ?? []), ...(g?.reactions ?? [])];
      }),
    );
    const old = [...known].filter((id) => list.has(id) && !grants.has(id) && (spellLevel(content, id) ?? 0) > 0);
    c.spellbook ??= old;
    c.preparedSpells ??= c.spellbook.slice(0, WIZARD_PREPARED[wizard.level - 2] ?? 0);
    const inactive = new Set(c.spellbook.filter((id) => !c.preparedSpells?.includes(id)));
    c.actions = c.actions.filter((id) => !inactive.has(id));
    c.reactions = c.reactions.filter((id) => !inactive.has(id));
  }
  for (const id of c.spellbook ?? []) known.add(id);
  const school = ['evocation', 'abjuration', 'illusion', 'divination'].find((s) => c.features.includes(`${s}Savant`));
  if (wizard && school && wizard.level >= 3 && wizard.level <= 17 && wizard.level % 2 === 1) {
    const options = savantOptions(content, Math.ceil(wizard.level / 2), school).filter(
      (id) => !known.has(id) && !(Array.isArray(pick.spells) && pick.spells.includes(id)),
    );
    for (const id of select(pick.savantSpells, options, wizard.level === 3 ? 2 : 1)) {
      c.spellbook?.push(id);
      known.add(id);
    }
  } else if (pick.savantSpells !== undefined) reject('notKnown');
  let free = wizard && c.preparedSpells ? (WIZARD_PREPARED[wizard.level - 1] ?? 0) - c.preparedSpells.length : Infinity;
  const max = c.resources.spellSlot?.byLevelMax?.length ?? 0;
  // Resolve explicit picks before defaults so a Bard spell cannot consume a requested discovery.
  const groups: ('cantrips' | 'spells' | 'magicalDiscoveriesSpells')[] = [
    'cantrips',
    'spells',
    'magicalDiscoveriesSpells',
  ];
  groups.sort((a, b) => Number(pick[a] === undefined) - Number(pick[b] === undefined));
  for (const key of groups) {
    const group = pools.filter(
      (ch) =>
        (ch.maxLevel === 0
          ? 'cantrips'
          : ch.from === 'magicalDiscoveriesSpells'
            ? 'magicalDiscoveriesSpells'
            : 'spells') === key,
    );
    const options = new Set<string>();
    for (const ch of group)
      for (const id of (ch.from === 'bardSpells' && c.features.includes('magicalSecrets')
        ? ['bardSpells', 'clericSpells', 'druidSpells', 'wizardSpells']
        : [ch.from]
      ).flatMap((from) => content.lists[from]?.items ?? [])) {
        const circle = spellLevel(content, id);
        if (circle === undefined || known.has(id)) continue;
        if (key === 'cantrips' ? circle === 0 : circle > 0 && circle <= Math.min(max, ch.maxLevel ?? max))
          options.add(id);
      }
    const sorted = [...options].sort((a, b) => (spellLevel(content, b) ?? 0) - (spellLevel(content, a) ?? 0));
    for (const id of select(
      pick[key],
      sorted,
      group.reduce((n, ch) => n + ch.count, 0),
      false,
    )) {
      known.add(id);
      if (wizard && key === 'spells' && c.spellbook && c.preparedSpells) {
        c.spellbook.push(id);
        if (free-- <= 0) continue;
        c.preparedSpells.push(id);
      }
      if (content.actions[id]) c.actions.push(id);
      if (content.reactions[id]) c.reactions.push(id);
    }
  }
  if (wizard?.level === 20) {
    const ids = select(pick.signatureSpells, signatureSpellOptions(content, c.spellbook ?? []), 2);
    if (ids.length !== 2) reject('notKnown');
    c.signatureSpells = [...ids];
  } else if (pick.signatureSpells !== undefined) reject('notKnown');
  const chosen = pick.spellMastery;
  if (!mastery) {
    if (chosen !== undefined) reject('notKnown');
    return;
  }
  if (
    !wizard ||
    wizard.level < 18 ||
    c.spellMastery ||
    (chosen !== undefined &&
      (!chosen ||
        typeof chosen !== 'object' ||
        Array.isArray(chosen) ||
        Reflect.ownKeys(chosen).length !== 2 ||
        !Object.hasOwn(chosen, 1) ||
        !Object.hasOwn(chosen, 2)))
  )
    reject('notKnown');
  const book = [...(c.preparedSpells ?? []), ...(c.spellbook ?? [])];
  const choose = (circle: 1 | 2) => {
    const options = spellMasteryOptions(content, book, circle);
    const id = chosen === undefined ? options[0] : chosen[circle];
    if (!id || !options.includes(id)) reject('notKnown');
    // Always prepared, independent of the daily preparation budget.
    if (!c.actions.includes(id)) c.actions.push(id);
    return id;
  };
  c.spellMastery = { 1: choose(1), 2: choose(2) };
}

function slotMaxima({ s, content }: Draft, c: Creature): number[] {
  const max: number[] = [];
  for (const { mod } of collectModifiers(s, c.id, content, { skipAuras: true })) {
    if (mod.m !== 'resourceMax' || mod.res !== 'spellSlot' || !mod.level) continue;
    const i = mod.level - 1;
    while (max.length <= i) max.push(0);
    max[i] = (max[i] ?? 0) + evaluateValue(mod.add, { state: s, content, roles: { self: c.id } });
  }
  // Published class tables may stop at 18. Supply the final rows as minima, never additive grants.
  for (const cl of c.classes) {
    if (cl.level < 19) continue;
    const progression = (
      content.classes[cl.classId]?.spellcasting ?? content.subclasses[cl.subclassId ?? '']?.spellcasting
    )?.progression;
    const row =
      progression === 'full'
        ? [4, 3, 3, 3, 3, 2, cl.level === 20 ? 2 : 1, 1, 1]
        : progression === 'half'
          ? [4, 3, 3, 3, 2]
          : progression === 'third'
            ? [4, 3, 3, 1]
            : progression === 'pact'
              ? [0, 0, 0, 0, 4]
              : [];
    for (const [i, n] of row.entries()) max[i] = Math.max(n, max[i] ?? 0);
  }
  while (max.at(-1) === 0) max.pop();
  return max;
}

/** Сохраняет потраченные ячейки при росте максимума. Таблицы кругов заданы модификаторами класса. */
function updateResources(d: Draft, c: Creature, previous: number[], pactFrom?: number, pactTo?: number): void {
  const { s, content } = d;
  const value = (expr: ValueExpr) => evaluateValue(expr, { state: s, content, roles: { self: c.id } });
  const grow = (id: string, max: number) => {
    const prev = c.resources[id];
    if (!prev || prev.max < max) c.resources[id] = { current: max - ((prev?.max ?? 0) - (prev?.current ?? 0)), max };
  };
  for (const cl of c.classes) {
    const sub = cl.subclassId ? content.subclasses[cl.subclassId] : undefined;
    for (const lvl of [...(content.classes[cl.classId]?.levels ?? []), ...(sub?.levels ?? [])]) {
      if (lvl.level > cl.level) continue;
      for (const g of lvl.grants ?? []) {
        if ('resource' in g) grow(g.resource, value(g.max));
        if ('action' in g && !c.actions.includes(g.action)) c.actions.push(g.action);
      }
    }
  }
  for (const id of c.features) for (const g of content.features[id]?.grants?.resources ?? []) grow(g.res, value(g.max));
  const max = slotMaxima(d, c);
  if (!max.length) return;
  const old = c.resources.spellSlot;
  const spent = previous.map((n, i) => Math.max(0, n - (old?.byLevel ? (old.byLevel[i] ?? 0) : n)));
  // Pact slots change circle rather than being replaced by fresh, unspent slots.
  if (pactFrom && pactTo && pactFrom !== pactTo) {
    const carried = Math.max(0, (spent[pactFrom - 1] ?? 0) - (max[pactFrom - 1] ?? 0));
    spent[pactTo - 1] = (spent[pactTo - 1] ?? 0) + carried;
  }
  const createdSlots = old?.createdSlots;
  if (createdSlots) for (const [i, n] of max.entries()) max[i] = n + (createdSlots[i] ?? 0);
  const byLevel = max.map((n, i) => Math.max(0, n - (spent[i] ?? 0)));
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  c.resources.spellSlot = {
    byLevel,
    byLevelMax: max,
    current: sum(byLevel),
    max: sum(max),
    ...(createdSlots ? { createdSlots } : {}),
  };
}

export function levelUp(d: Draft, cmd: LevelCommand): void {
  const { content, out } = d;
  const actor = d.s.entities[cmd.actor];
  if (!actor || !d.s.party.members.includes(actor.id)) reject('notInParty');
  // Validate on a private copy, even for direct callers. Temporary forms cannot change permanent growth.
  const c = cloneState(actor);
  c.statuses = [];
  delete c.wishStress;
  const s = { ...d.s, entities: { ...d.s.entities, [c.id]: c } };
  const preview = { ...d, s };
  const level = characterLevel(c) + 1;
  const need = XP_FOR_LEVEL[level];
  if (level > MAX_CHARACTER_LEVEL || need === undefined || s.xp < need) reject('notEnoughXp');
  const cl = cmd.classId ? c.classes.find((x) => x.classId === cmd.classId) : c.classes[0];
  if (!cl) reject('notKnown');
  const def = content.classes[cl.classId];
  if (!def) reject('notKnown');
  if (cl.level >= 16 && !def.levels.some((row) => row.level >= Math.min(18, cl.level + 1))) reject('notEnoughXp');
  const hpBonus = () =>
    collectModifiers(s, c.id, content, { skipAuras: true }).reduce(
      (sum, { mod }) =>
        sum + (mod.m === 'hpMax' ? evaluateValue(mod.add, { state: s, content, roles: { self: c.id } }) : 0),
      0,
    );
  const beforeBonus = hpBonus();
  const permanentCon = () =>
    abilityMod(
      effectiveScore(
        c,
        collectModifiers(s, c.id, content, { skipAuras: true }).filter(
          ({ source }) => source.kind === 'feature' || source.kind === 'class',
        ),
        'con',
      ),
    );
  const conBefore = permanentCon();
  const previous = c.resources.spellSlot?.byLevelMax ?? slotMaxima(preview, c);
  const pact = def.spellcasting?.progression === 'pact';
  const pactFrom = pact ? pactSlotSpec(cl.level).level : undefined;
  cl.level++;
  const choice = cmd.choice === undefined ? {} : cmd.choice;
  if (!choice || typeof choice !== 'object' || Array.isArray(choice)) reject('notKnown');
  if (choice.featId !== undefined && typeof choice.featId !== 'string') reject('notKnown');
  if (choice.featAbility !== undefined && !ABILITIES.includes(choice.featAbility)) reject('notKnown');
  if (choice.subclassId !== undefined) {
    if (
      cl.level < def.subclassLevel ||
      (cl.subclassId && cl.subclassId !== choice.subclassId) ||
      content.subclasses[choice.subclassId]?.classId !== cl.classId
    )
      reject('notKnown');
    cl.subclassId = choice.subclassId;
  }
  if (
    cl.level === def.subclassLevel &&
    !cl.subclassId &&
    Object.values(content.subclasses).some((sub) => sub.classId === cl.classId)
  )
    reject('notKnown');
  const gainMastery = cl.classId === 'fighter' && cl.level === 16;
  if (choice.weaponMasteries !== undefined || gainMastery) {
    if (choice.weaponMasteries !== undefined && !Array.isArray(choice.weaponMasteries)) reject('notKnown');
    const masteryChoices = def.levels
      .filter((l) => l.level <= cl.level)
      .flatMap((l) => l.choices ?? [])
      .filter((x) => x.c === 'weaponMastery');
    const count = masteryChoices.length
      ? Math.max(...masteryChoices.map((x) => evaluateValue(x.count, { state: s, content, roles: { self: c.id } })))
      : (c.weaponMasteries?.length ?? 0);
    const proficient = new Set([...def.proficiencies.weapons, ...c.proficiencies.weapons]);
    const kinds = new Set<string>();
    for (const { id, weapon } of Object.values(content.items)) {
      if (!weapon || ![id, weapon.kind, weapon.category].some((p) => proficient.has(p))) continue;
      if (
        !masteryChoices.length ||
        masteryChoices.some(
          ({ kinds: filter }) =>
            (!filter.range || filter.range === weapon.range) &&
            (!filter.category || filter.category.includes(weapon.category)) &&
            (!filter.kinds || filter.kinds.includes(weapon.kind)) &&
            (!filter.properties || filter.properties.every((p) => weapon.properties.includes(p))),
        )
      )
        kinds.add(weapon.kind);
    }
    const unique = [...new Set(choice.weaponMasteries ?? c.weaponMasteries)];
    if (choice.weaponMasteries === undefined) {
      for (const kind of kinds) {
        if (unique.length >= count) break;
        if (!unique.includes(kind)) unique.push(kind);
      }
    }
    if (unique.length > count || unique.some((k) => !kinds.has(k))) reject('notKnown');
    c.weaponMasteries = unique;
  }
  const sub = cl.subclassId ? content.subclasses[cl.subclassId] : undefined;
  const choices = [...def.levels, ...(sub?.levels ?? [])]
    .filter((l) => l.level === cl.level)
    .flatMap((l) => l.choices ?? []);
  // Older packs stop at level 18. Keep the two book additions available before choosing signatures.
  if (cl.classId === 'wizard' && cl.level >= 19 && !choices.some((ch) => ch.c === 'spells' && ch.maxLevel !== 0))
    choices.push({ c: 'spells', from: 'wizardSpells', count: 2, maxLevel: 9, prepared: false });
  if (cl.level === 19 && !choices.some((ch) => ch.c === 'feature' && (ch.id === 'feat' || ch.id === 'epicBoon'))) {
    choices.push({ c: 'feature', id: 'feat', from: content.lists.epicBoons ? 'epicBoons' : 'feats', count: 1 });
  }
  c.features = featuresOf(c, content);
  applyFeat(preview, c, def, choices, choice);
  // Match builder skill ranks for permanent proficiencies (e.g. Skilled before Rogue expertise).
  for (const { mod, source } of collectModifiers(s, c.id, content, { skipAuras: true, unconditionalOnly: true })) {
    if (mod.m !== 'proficiency' || (source.kind !== 'feature' && source.kind !== 'class')) continue;
    for (const id of mod.in) if (Object.hasOwn(SKILL_ABILITY, id)) c.proficiencies.skills[id] ??= 1;
  }
  applyFeatures(content, c, cl.level, choices, choice);
  if (cl.classId === 'rogue' && cl.level === 15)
    c.proficiencies.saves = [...new Set([...c.proficiencies.saves, 'wis' as const, 'cha' as const])];
  if (cl.classId === 'monk' && cl.level === 14) c.proficiencies.saves = [...ABILITIES];
  updateResources(preview, c, previous, pactFrom, pact ? pactSlotSpec(cl.level).level : undefined);
  learnSpells(content, c, choices, choice, cl.classId);
  preparePortent(s, c, content);
  const gain = cmd.hpMode === 'roll' ? rollDie(s.rng, def.hitDie) : def.hitDie / 2 + 1;
  const con = permanentCon();
  const hp = Math.max(1, gain + con) + (con - conBefore) * (level - 1) + hpBonus() - beforeBonus;
  if (actor.wishStress) c.wishStress = actor.wishStress;
  c.hp.max += hp;
  if (c.life.state === 'alive') c.hp.current += hp;
  Object.assign(actor, c, { statuses: actor.statuses });
  emit(d.s, out, { t: 'levelUp', who: c.id, level, hp });
}

function isShortDuration(duration: DurationSpec | InstanceDuration | undefined): boolean {
  if (!duration || typeof duration === 'string') return false;
  if ('until' in duration) return true;
  if ('untilRest' in duration) return duration.untilRest === 'short';
  if ('rounds' in duration) return duration.rounds < 600;
  if ('minutes' in duration) return duration.minutes < 60;
  if ('hours' in duration) return duration.hours < 1;
  return false;
}

function durationExpiresOnLongRest(duration: DurationSpec | InstanceDuration | undefined): boolean {
  if (!duration || typeof duration === 'string') return false;
  if ('until' in duration || 'untilRest' in duration) return true;
  if ('rounds' in duration) return duration.rounds <= 4800;
  if ('minutes' in duration) return duration.minutes <= 480;
  if ('hours' in duration) return duration.hours <= 8;
  return false;
}

function expires(duration: InstanceDuration, long: boolean): boolean {
  if (typeof duration === 'string') return false;
  if ('untilRest' in duration) return long || duration.untilRest === 'short';
  if ('hours' in duration) {
    duration.hours -= long ? 8 : 1;
    return duration.hours <= 0;
  }
  if ('minutes' in duration) {
    duration.minutes -= long ? 480 : 60;
    return duration.minutes <= 0;
  }
  if ('rounds' in duration) {
    duration.rounds -= long ? 4800 : 600;
    return duration.rounds <= 0;
  }
  return true;
}

/** Spend a recovery charge only if we can actually restore slots. Maximise total
 * levels recovered, preferring higher circles when several combinations tie. */
function recoverSlots(
  c: Creature,
  content: ContentBundle,
  emitResource: (res: string, delta: number, level?: number) => void,
) {
  const pool = c.resources.spellSlot;
  if (!pool?.byLevel || !pool.byLevelMax) return;
  for (const [feature, cls] of [
    ['arcaneRecovery', 'wizard'],
    ['naturalRecovery', 'druid'],
  ] as const) {
    const uses = c.resources[feature];
    if (!uses?.current || !featuresOf(c, content).includes(feature)) continue;
    const budget = Math.ceil((c.classes.find((cl) => cl.classId === cls)?.level ?? 0) / 2);
    const plans = new Map<number, number[]>([[0, []]]);
    for (let level = Math.min(5, budget); level >= 1; level--) {
      const missing = (pool.byLevelMax[level - 1] ?? 0) - (pool.byLevel[level - 1] ?? 0);
      for (let i = 0; i < missing; i++)
        for (const [sum, plan] of [...plans]) {
          if (sum + level <= budget && !plans.has(sum + level)) plans.set(sum + level, [...plan, level]);
        }
    }
    const best = plans.get(Math.max(...plans.keys()));
    if (!best?.length) continue;
    uses.current--;
    emitResource(feature, -1);
    for (const level of best) {
      pool.byLevel[level - 1] = (pool.byLevel[level - 1] ?? 0) + 1;
      pool.current++;
      emitResource('spellSlot', 1, level);
    }
  }
}

function setEnergyResistances(c: Creature, types: Creature['energyResistances']) {
  if (
    !Array.isArray(types) ||
    types.length !== 2 ||
    new Set(types).size !== 2 ||
    !types.every((t) => BOON_ENERGIES.includes(t))
  )
    reject('notKnown');
  c.energyResistances = [...types];
}

export function rest(
  { s, content, out }: Draft,
  kind: 'short' | 'long',
  swap?: Extract<Command, { t: 'rest' }>['replaceSpellMastery'],
  energy?: Extract<Command, { t: 'rest' }>['replaceEnergyResistances'],
): void {
  const long = kind === 'long';
  if (energy !== undefined) {
    const c = energy && s.entities[energy.actor];
    if (
      !long ||
      !c ||
      c.life.state === 'dead' ||
      !s.party.members.includes(c.id) ||
      !featuresOf(c, content).includes('boonOfEnergyResistance')
    )
      reject('notKnown');
    setEnergyResistances(c, energy.types);
  }
  if (swap !== undefined) {
    if (
      !long ||
      !swap ||
      Object.keys(swap).length !== 3 ||
      ![1, 2].includes(swap.circle) ||
      !s.party.members.includes(swap.actor)
    )
      reject('notKnown');
    const c = s.entities[swap.actor];
    if (
      !c?.spellMastery ||
      c.life.state === 'dead' ||
      !spellMasteryOptions(content, c.spellbook ?? [], swap.circle).includes(swap.spell)
    )
      reject('notKnown');
    const old = c.spellMastery[swap.circle];
    if (old === swap.spell) reject('notKnown');
    if (!c.preparedSpells?.includes(old)) c.actions = c.actions.filter((id) => id !== old);
    if (!c.actions.includes(swap.spell)) c.actions.push(swap.spell);
    c.spellMastery[swap.circle] = swap.spell;
  }
  for (const c of Object.values(s.entities))
    if (c.life.state === 'dead') c.life.deadRounds = (c.life.deadRounds ?? 0) + (long ? 4800 : 600);
  const resting = s.party.members.filter((id) => {
    const c = s.entities[id];
    return c && c.life.state !== 'dead';
  });
  resetUsage(s, long ? ['shortRest', 'longRest'] : ['shortRest'], resting);
  for (const who of s.party.members) {
    const c = s.entities[who];
    if (!c || c.life.state === 'dead') continue;
    removeStatuses(s, who, 'harmReduction', content, out);
    if (long) {
      if (c.wishStress) {
        c.wishStress.backlash = false;
        if (--c.wishStress.strengthDays <= 0) delete c.wishStress;
      }
      if (c.divineInterventionCooldown && --c.divineInterventionCooldown === 0) delete c.divineInterventionCooldown;
      endConcentration(s, who, content, out, { expiredNaturally: c.concentration?.actionId === 'truePolymorph' });
      applyHealing(s, who, c.hp.max, content, out);
      if (c.hp.temp > 0) {
        c.hp.temp = 0;
        emit(s, out, { t: 'tempHp', target: who, amount: 0 });
      }
    } else if (c.concentration) {
      const actionDur = content.actions[c.concentration.actionId]?.spell?.duration;
      const shouldEnd =
        actionDur !== undefined
          ? isShortDuration(actionDur)
          : c.concentration.expiresAtRound !== undefined &&
            c.concentration.expiresAtRound - (s.combat?.round ?? 1) < 600;
      if (c.concentration.actionId === 'truePolymorph')
        endConcentration(s, who, content, out, { expiredNaturally: true });
      else if (shouldEnd) endConcentration(s, who, content, out);
    }
    for (const cl of c.classes) {
      if (long) {
        cl.hitDiceSpent = 0;
        continue;
      }
      const die = content.classes[cl.classId]?.hitDie;
      while (die && c.hp.current > 0 && c.hp.current < c.hp.max && (cl.hitDiceSpent ?? 0) < cl.level) {
        cl.hitDiceSpent = (cl.hitDiceSpent ?? 0) + 1;
        const rolled = rollDie(s.rng, die) + abilityMod(c.abilities.con);
        applyHealing(s, who, Math.max(1, rolled + fortitudeBonus(s, c, content)), content, out);
      }
    }
    for (const status of [...c.statuses])
      if (expires(status.duration, long)) removeStatusInstance(s, who, status.id, content, out);
    if (c.grantedActions)
      c.grantedActions = c.grantedActions.filter((g) => {
        if (!expires(g.duration, long)) return true;
        emit(s, out, { t: 'actionRevoked', who, action: g.action, grantId: g.id });
        return false;
      });
    endStatusesOnEvent(s, who, long ? 'restLong' : 'restShort', {}, content, out);
    if (long || c.features.includes('tireless')) removeStatuses(s, who, 'exhaustion', content, out, 1);
    for (const [res, pool] of Object.entries(c.resources)) {
      if (res === 'spellSlot' && !long) {
        // Магия договора (колдун): ячейки договора восстанавливаются на короткий отдых.
        const pactByLevel: number[] = [];
        for (const cl of c.classes) {
          if (content.classes[cl.classId]?.spellcasting?.progression !== 'pact' || cl.level <= 0) continue;
          const spec = pactSlotSpec(cl.level);
          while (pactByLevel.length < spec.level) pactByLevel.push(0);
          pactByLevel[spec.level - 1] = (pactByLevel[spec.level - 1] ?? 0) + spec.count;
        }
        if (pactByLevel.length > 0 && pool.byLevel) {
          let restored = 0;
          const maxArr = pool.byLevelMax ?? pactByLevel;
          for (let i = 0; i < pactByLevel.length; i++) {
            const pCount = pactByLevel[i] ?? 0;
            if (pCount <= 0) continue;
            while (pool.byLevel.length <= i) pool.byLevel.push(0);
            const cur = pool.byLevel[i] ?? 0;
            const cap = maxArr[i] ?? pCount;
            const next = Math.min(cap, cur + pCount);
            if (next > cur) {
              pool.byLevel[i] = next;
              restored += next - cur;
            }
          }
          if (restored > 0) {
            pool.current = Math.min(pool.max, pool.current + restored);
            emit(s, out, { t: 'resource', who, res, delta: restored });
          }
        }
        continue;
      }
      const restore =
        !long &&
        res === 'sorceryPoints' &&
        pool.current < pool.max &&
        c.features.includes('sorcerousRestoration') &&
        !usageOf(c, 'longRest', 'sorcerousRestoration');
      const partial = restore
        ? Math.floor((c.classes.find((cl) => cl.classId === 'sorcerer')?.level ?? 0) / 2)
        : content.resources[res]?.shortRestRestore;
      if (restore && partial) addUsage(c, 'longRest', 'sorcerousRestoration');
      if (!long && partial) {
        const delta = Math.min(partial, pool.max - pool.current);
        pool.current += delta;
        if (delta) emit(s, out, { t: 'resource', who, res, delta });
        continue;
      }
      const recharge =
        (res === 'bardicInspiration' && featuresOf(c, content).includes('fontOfInspiration')) ||
        (res === 'wardingFlare' && featuresOf(c, content).includes('improvedWardingFlare'))
          ? 'shortRest'
          : (content.resources[res]?.recharge ?? (res === 'spellSlot' ? 'longRest' : 'never'));
      if (
        recharge !== 'shortRest' &&
        !(long && (recharge === 'longRest' || (typeof recharge === 'object' && 'dawn' in recharge)))
      )
        continue;
      if (long && pool.createdSlots && pool.byLevelMax) {
        for (const [i, amount] of pool.createdSlots.entries()) {
          pool.byLevelMax[i] = (pool.byLevelMax[i] ?? 0) - amount;
          pool.max -= amount;
        }
        delete pool.createdSlots;
      }
      const delta = pool.max - pool.current;
      pool.current = pool.max;
      if (pool.byLevelMax) pool.byLevel = [...pool.byLevelMax];
      if (delta) emit(s, out, { t: 'resource', who, res, delta });
    }
    if (long) preparePortent(s, c, content, true);
    if (!long)
      recoverSlots(c, content, (res, delta, level) =>
        emit(s, out, { t: 'resource', who, res, delta, ...(level ? { level } : {}) }),
      );
  }
  const curRound = s.combat?.round ?? 1;
  for (const c of Object.values(s.entities)) {
    if (!c.summon?.ephemeral) continue;
    const actionDur = content.actions[c.summon.sourceAction]?.spell?.duration;
    const expired =
      c.summon.expiresAtRound !== undefined
        ? long
          ? c.summon.expiresAtRound - curRound <= 4800
          : c.summon.expiresAtRound - curRound < 600
        : long
          ? durationExpiresOnLongRest(actionDur)
          : isShortDuration(actionDur);
    if (expired) despawnSummon(s, c.id, content, out, { silent: true });
  }
  for (const h of [...s.hazards]) {
    // A completed Wall of Stone is terrain, not a fresh application of the timed hazard template.
    if (h.hazard === 'wallOfStone' && !h.concentrationOf && h.expiresAtRound === undefined) continue;
    const defDur = content.hazards[h.hazard]?.duration;
    const expired =
      h.expiresAtRound !== undefined
        ? long
          ? h.expiresAtRound - curRound <= 4800
          : h.expiresAtRound - curRound < 600
        : long
          ? durationExpiresOnLongRest(defDur)
          : isShortDuration(defDur);
    if (!expired) continue;
    const idx = s.hazards.indexOf(h);
    if (idx >= 0) s.hazards.splice(idx, 1);
    emit(s, out, { t: 'hazard', op: 'removed', hazard: { ...h, center: { ...h.center } } });
  }
  emit(s, out, { t: 'rested', kind });
}
