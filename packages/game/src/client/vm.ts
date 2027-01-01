/**
 * ViewModels (контракты §5.1): чистые функции от состояния сессии, истории событий, очереди подачи
 * и состояния ввода. UI только рисует их.
 */
import type {
  Ability,
  ActionDef,
  CompiledMap,
  ContentBundle,
  Creature,
  DamageType,
  DurationSpec,
  EntityId,
  EquipSlot,
  GameEvent,
  GameState,
  InstanceDuration,
  ItemDef,
  Reason,
  RollBreakdown,
  Skill,
  StatusInstance,
  Targeting,
} from '@luprodo/rules';
import {
  ABILITIES,
  abilityMod,
  actionsAllowed,
  activeStatusIds,
  attacksPerAction,
  CUNNING_STRIKE_COSTS,
  collectModifiers,
  creatureDistance,
  dialogueRoller,
  effectiveAction,
  evaluateCondition,
  featuresOf,
  hasLineOfSight,
  isAttackActionPart,
  isBanished,
  isNaturalAttackAction,
  queries,
  reactionsOf,
  relationOf,
  resolveBeastForm,
  resourceDieEntry,
  SKILL_ABILITY,
  sharedTurnGroup,
  spellSlotCost,
  standUpCost,
  targetCount,
  toMeters,
  usageOf,
} from '@luprodo/rules';
import { damageFieldCause } from '@luprodo/rules/src/effects/life';
import { canSpeak } from '@luprodo/rules/src/story/echoFlow';
import { controllable, matchSide } from '../control';
import { parseRichText, refName } from '../richText';
import { type Adapter, attackOf, usableItems } from '../rulesAdapter';
import type {
  AiHaltedVM,
  BellVM,
  CharacterSheetVM,
  ClassLineVM,
  CombatLogKind,
  CombatLogLineVM,
  ContainerRef,
  CostVM,
  DialogueVM,
  EndScreenVM,
  HotbarSlotVM,
  HotbarTabId,
  HotbarVM,
  HoverInfoVM,
  InitiativeVM,
  InputSnapshot,
  InventoryVM,
  ItemVM,
  PartyVM,
  PortraitVM,
  PresentationQueue,
  ResourcesVM,
  RollVM,
  RuleKeyword,
  StatusChipVM,
  TooltipFactVM,
  TooltipNode,
  TooltipRef,
  TooltipVM,
  UiText,
  ViewModels,
} from '../types';
import {
  damageComponentsOf,
  defaultVariantFor,
  diceBonusAvg,
  healOf,
  initiativeBonus,
  levelOf,
  levelUpTo,
  nameOf,
  nextLevelAt,
  propName as propNameOf,
  rollModeFor,
  slotOptions,
  successChance,
  toUi,
  upcastHintsFor,
  upcastLevels,
  variantsForAction,
  weaponDisplayForAction,
} from './common';
import { decisiveBonus } from './decisiveBonus';
import { warningFormula } from './fieldView';

/** Round one starts with combatStarted, not necessarily a roundStarted event. */
function totalRounds(events: readonly GameEvent[], current: number, loadedRound?: number) {
  let total = 0;
  let round = loadedRound ? 1 : 0;
  let offset = loadedRound ? loadedRound - 1 : 0;
  for (const e of events) {
    if (e.t === 'combatStarted') {
      total += round;
      round = 1;
      offset = 0;
    } else if (e.t === 'roundStarted') round = Math.max(round, e.round - offset);
    else if (e.t === 'combatEnded') {
      total += Math.max(1, round);
      round = offset = 0;
    }
  }
  return total + Math.max(round, current - offset);
}

const spellSlotsOf = (c: Creature) => c.resources.spellSlot?.byLevel ?? [];

export interface VmDeps {
  localPlayerId?: string;
  adapter: Adapter;
  state(): GameState;
  content: ContentBundle;
  map: CompiledMap;
  history(): readonly GameEvent[];
  partialStats?(): { loadedRound?: number } | undefined;
  deathFaction?(seq: number): Creature['faction'] | undefined;
  aiHalted?(): AiHaltedVM | undefined;
  presentation: PresentationQueue;
  input(): InputSnapshot | undefined;
  hover(): HoverInfoVM | null;
}

export const EQUIP_SLOTS: EquipSlot[] = [
  'head',
  'cloak',
  'body',
  'hands',
  'feet',
  'neck',
  'ring1',
  'ring2',
  'mainHand',
  'offHand',
  'ranged',
];

/** Общие действия (вкладка «Общее»); остальные не-заклинания — «Класс». */
const DAMAGE_TYPES: DamageType[] = [
  'acid',
  'bludgeoning',
  'cold',
  'fire',
  'force',
  'lightning',
  'necrotic',
  'piercing',
  'poison',
  'psychic',
  'radiant',
  'slashing',
  'thunder',
];
const COMMON_ACTIONS = new Set([
  'meleeAttack',
  'rangedAttack',
  'offhandAttack',
  'throw',
  'multiattack',
  'multiattackRanged',
  'bite',
  'direWolfBite',
  'unarmedStrike',
  'dash',
  'disengage',
  'dodge',
  'help',
  'hide',
  'search',
  'shove',
  'grapple',
  'jump',
  'escapeGrapple',
  'escapeRestraint',
  'standUp',
  'shoveBonus',
  'jumpBonus',
  'helpRevive',
  'influence',
]);
const UTILITY = new Set([
  'dash',
  'disengage',
  'dodge',
  'help',
  'helpRevive',
  'hide',
  'search',
  'jump',
  'shove',
  'shoveBonus',
  'jumpBonus',
  'grapple',
  'throw',
  'unarmedStrike',
  'influence',
  'cunningDash',
  'cunningDisengage',
  'cunningHide',
  'revertWildShape',
]);
const SHEET_HIDDEN_ACTIONS = new Set([
  'standUp',
  'escapeGrapple',
  'escapeRestraint',
  'dash',
  'disengage',
  'dodge',
  'help',
  'helpRevive',
  'hide',
  'search',
  'influence',
  'jump',
  'jumpBonus',
]);
const SHEET_EQUIP_ORDER: EquipSlot[] = [
  'mainHand',
  'offHand',
  'ranged',
  'body',
  'head',
  'cloak',
  'hands',
  'feet',
  'neck',
  'ring1',
  'ring2',
];
const SMITE_ACTIONS = new Set([
  'divineSmite',
  'searingSmite',
  'banishingSmite',
  'blindingSmite',
  'wrathfulSmite',
  'thunderousSmite',
  'shiningSmite',
  'staggeringSmite',
  'eldritchSmite',
]);
const WEAPON_DISPLAY_ACTIONS = new Set(['meleeAttack', 'rangedAttack', 'throw', 'offhandAttack']);
function hasSmiteOpening(s: GameState, actorId: EntityId): boolean {
  return Object.values(s.entities).some(
    (e) =>
      e.life.state !== 'dead' &&
      e.statuses.some(
        (st) =>
          (st.statusId === 'smiteOpening' ||
            st.statusId === 'banishingSmiteOpening' ||
            st.statusId === 'eldritchSmiteOpening') &&
          st.sourceId === actorId,
      ),
  );
}
function hotbarTier(def: ActionDef, smiteReady = false): NonNullable<HotbarSlotVM['tier']> {
  if (def.id === 'standUp' || def.id === 'escapeGrapple' || def.id === 'escapeRestraint') return 'urgent';
  if (smiteReady && SMITE_ACTIONS.has(def.id)) return 'urgent';
  return UTILITY.has(def.id) && !def.spell ? 'utility' : 'primary';
}
const STAPLES = new Set([
  'meleeAttack',
  'rangedAttack',
  'eldritchBlast',
  'fireBolt',
  'sacredFlame',
  'flurryOfBlows',
  'actionSurge',
  'secondWind',
  'rage',
  'huntersMark',
  'healingWord',
  'divineSmite',
  'bardicInspiration',
  'innateSorcery',
  'wildShape',
  'mistyStep',
  'spiritGuardians',
]);

/** Keep hotkeys and the All view stable; only annotate the most relevant slots. */
function markCore(s: GameState, c: Creature, slots: HotbarSlotVM[], content: ContentBundle) {
  const nearby = Object.values(s.entities).filter((x) => x.id !== c.id && !x.fled && x.life.state !== 'dead');
  const rescue = nearby.some((x) => relationOf(c, x) === 'ally' && !x.hp.current);
  const threatened = nearby.some(
    (x) => relationOf(c, x) === 'enemy' && x.life.state === 'alive' && creatureDistance(c, x) <= 1.5,
  );
  const priority = (slot: HotbarSlotVM) => {
    const id = slot.choice.action;
    const def = content.actions[id];
    if (slot.active || slot.tier === 'urgent') return 100;
    if (rescue && ['help', 'helpRevive', 'healingWord', 'massHeal', 'powerWordHeal'].includes(id)) return 99;
    if (threatened && (['disengage', 'cunningDisengage'].includes(id) || def?.apex === 'speedDisengage')) return 98;
    const bonus = slot.enabled ? 20 : 0;
    if (
      def?.apex ||
      slot.spellLevel === 9 ||
      c.signatureSpells?.includes(id) ||
      Object.values(c.spellMastery ?? {}).includes(id)
    )
      return 60 + bonus;
    if (STAPLES.has(id) || (id === 'unarmedStrike' && !c.equipment.mainHand)) return 55 + bonus;
    return bonus + (slot.tier === 'utility' ? 0 : 20 + (slot.spellLevel ?? 0));
  };
  const ranked = slots.map((slot) => ({ slot, rank: priority(slot) })).sort((a, b) => b.rank - a.rank);
  ranked.forEach(({ slot, rank }, i) => {
    slot.core = i < 12 || rank >= 98;
  });
}

const HOTKEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

const glossary = (id: RuleKeyword): UiText => ({ key: `rules.glossary.${id}.name` });
const link = (ref: TooltipRef, content: ContentBundle): TooltipNode => ({
  t: 'link',
  ref,
  text: refName(ref, content),
});
const ruleLink = (id: RuleKeyword): TooltipNode => ({ t: 'link', ref: { kind: 'rule', id }, text: glossary(id) });
const fact = (key: string, value: TooltipNode[]): TooltipFactVM => ({ label: { key: `ui.fact.${key}` }, value });

/** Длительность статуса (у экземпляра — с именем существа, чей ход её завершит) или записи контента. */
export function durationText(d: InstanceDuration | DurationSpec, s?: GameState): UiText {
  if (d === 'instant') return { key: 'ui.duration.instant' };
  if (d === 'permanent') return { key: 'ui.duration.permanent' };
  if (d === 'concentration') return { key: 'ui.duration.concentration' };
  if ('rounds' in d) return { key: 'ui.duration.rounds', params: { n: d.rounds } };
  if ('minutes' in d) return { key: 'ui.duration.minutes', params: { n: d.minutes } };
  if ('hours' in d) return { key: 'ui.duration.hours', params: { n: d.hours } };
  if ('untilRest' in d) return { key: `ui.duration.untilRest.${d.untilRest}` };
  if (s?.entities[d.whose]) return { key: `ui.duration.${d.until}.${d.which}`, params: { who: nameOf(s, d.whose) } };
  return { key: `ui.duration.${d.until}.${d.which}.self` };
}

const SUMMON_PORTRAITS: Readonly<Record<string, string>> = {
  spiritualWeaponToken: 'spiritual-weapon',
  guardianOfFaith: 'guardian-of-faith',
  faithfulHound: 'faithful-hound',
  giantInsect: 'giant-insect',
  aberrantSpirit: 'summon-aberration',
  constructSpirit: 'summon-construct',
  elementalSpirit: 'summon-elemental',
  bestialSpirit: 'summon-beast',
  feySpirit: 'summon-fey',
  fiendishSpirit: 'summon-fiend',
  fiendishSpiritDevil: 'summon-fiend',
  fiendishSpiritYugoloth: 'summon-fiend',
  draconicSpirit: 'summon-dragon',
  celestialSpirit: 'summon-celestial',
  zombie: 'finger-of-death',
  undeadSpirit: 'summon-undead',
};

const resolveEntityPortrait = (c: Creature | undefined): string | undefined =>
  c ? (SUMMON_PORTRAITS[c.templateId] ?? c.portrait) : undefined;

function normalizeDie(die: string): string {
  return die.startsWith('d') ? `1${die}` : die;
}

function resolveResourceDie(s: GameState, content: ContentBundle, id: string, actorId?: EntityId): string | undefined {
  const def = content.resources[id];
  if (!def?.die) return undefined;
  if (typeof def.die === 'string') return normalizeDie(def.die);
  if (!actorId || !s.entities[actorId] || !content.scaleTables[def.die.table]) return undefined;
  const entry = resourceDieEntry(id, { state: s, content, roles: { self: actorId } });
  return typeof entry === 'string' ? normalizeDie(entry) : undefined;
}

const EXPLICIT_BUFF_STATUSES = new Set([
  'deathWard',
  'freedomOfMovement',
  'fireShieldWarm',
  'fireShieldChill',
  'greaterInvisibility',
  'stoneskin',
  'shadowOfMoil',
  'auraOfLife',
  'auraOfPurity',
  'auraOfVitality',
  'fountOfMoonlight',
  'conjureMinorElementals',
  'conjureWoodlandBeings',
  'mantleOfMajesty',
  'divinationOmen',
  'shadowStep',
  'bastionWard1',
  'bastionWard2',
  'bastionWard3',
  'bastionWard4',
  'bastionWard5',
  'spiritGuardians',
  'quickenedSpellReady',
  'disengaged',
  'armorOfAgathys',
  'chargerMomentum',
  'twinnedSpellReady',
  'distantSpellReady',
  'transmutedSpellReady',
  'starChalice',
  'starArcher',
  'starDragon',
  'wildBear',
  'wildEagle',
  'wildWolf',
  'aspectOwl',
  'aspectPanther',
  'aspectSalmon',
  'seaAura',
  'seaAuraWide',
  'elementalStance',
  'strideOfTheElements',
  'thirdEye',
  'zealousPresence',
  'mistyEscapeVeil',
  'mindBlank',
  'heroesFeast',
  'holyAura',
  'bulwarkOfForce',
  'smiteOfProtection',
  'crownOfStars',
]);

const EXPLICIT_DEBUFF_STATUSES = new Set([
  'banished',
  'maze',
  'befuddlement',
  'gravitySuspended',
  'indigoRay',
  'violetRay',
  'confused',
  'compelled',
  'dominated',
  'phantasmalKiller',
  'waterySphereEngulfed',
  'vitriolicBurn',
  'enemyAnalyzed',
  'clairvoyantLink',
  'irrationalFear',
  'worldTreeRooted',
  'huntersMark',
  'searing',
  'hex',
  'acidResidue',
  'twinFirstTarget',
]);

/** Знак статуса для портрета: усиление, ослабление или нейтральный. */
function polarityOf(
  content: ContentBundle,
  statusId: string,
  params?: StatusInstance['params'],
): StatusChipVM['polarity'] {
  if (statusId === 'polymorph') return resolveBeastForm(params).harmless ? 'debuff' : 'buff';
  if (EXPLICIT_BUFF_STATUSES.has(statusId)) return 'buff';
  if (EXPLICIT_DEBUFF_STATUSES.has(statusId)) return 'debuff';
  const def = content.statuses[statusId];
  if (!def) return 'neutral';
  if (def.groups?.includes('condition') || def.groups?.includes('mastery') || def.implies?.length) return 'debuff';
  let score = 0;
  for (const m of def.modifiers ?? []) {
    if (m.m === 'rollMode' && m.on.roll === 'attack') {
      const by = 'side' in m.on && m.on.side === 'by';
      score += (m.mode === 'advantage') === by ? 1 : -1;
    } else if (m.m === 'rollMode') score += m.mode === 'advantage' ? 1 : -1;
    else if (m.m === 'rollBonus') {
      const neg =
        (typeof m.value === 'number' && m.value < 0) ||
        (typeof m.value === 'object' && 'mul' in m.value && m.value.mul[1] < 0);
      const against = m.on.roll === 'attack' && 'side' in m.on && m.on.side === 'against';
      score += neg === against ? 1 : -1;
    } else if (m.m === 'ac' || m.m === 'damageBonus' || m.m === 'grant') score += 1;
    else if (m.m === 'speed' && m.add) score += toMeters(m.add) >= 0 ? 1 : -1;
    else if (m.m === 'tag') {
      if (m.tags.includes('shillelagh') || m.tags.includes('innateSorcery')) score += 1;
      if (m.tags.includes('noHealing') || m.tags.includes('illuminated')) score -= 1;
    }
  }
  return score > 0 ? 'buff' : score < 0 ? 'debuff' : 'neutral';
}

function bellOf({ flags }: GameState): BellVM | undefined {
  if (!flags['bell.active']) return;
  const side = flags['bell.controller'];
  return {
    alpha: Number(flags['bell.scoreAlpha'] ?? 0),
    beta: Number(flags['bell.scoreBeta'] ?? 0),
    target: Number(flags['bell.target'] ?? 3),
    controller: side === 'alpha' || side === 'beta' || side === 'contested' || side === 'empty' ? side : 'unknown',
  };
}

export function createViewModels(deps: VmDeps): ViewModels {
  const { content, adapter } = deps;
  const { actionRange, actionReasons, dcOf } = adapter;
  const S = () => deps.state();
  // Each selector retains just one state revision. A load/branch can replace
  // the state at the same seq. UiText is language-neutral until rendered.
  function memoById<T>(build: (id: EntityId) => T, ...dependencies: (() => unknown)[]) {
    const values = new Map<EntityId, T>();
    let state: GameState | undefined;
    let seq = -1;
    let turn: EntityId | undefined;
    const revisions: unknown[] = [];
    return (id: EntityId) => {
      const s = S();
      const actor = s.combat?.turn.actorId;
      let dirty = state !== s || seq !== s.seq || actor !== turn;
      for (let i = 0; i < dependencies.length; i++) {
        const next = dependencies[i]?.();
        if (revisions[i] !== next) dirty = true;
        revisions[i] = next;
      }
      if (dirty) {
        state = s;
        seq = s.seq;
        turn = actor;
        values.clear();
      }
      if (values.has(id)) return values.get(id) as T;
      const value = build(id);
      if (values.size >= 128) values.clear();
      values.set(id, value);
      return value;
    };
  }
  function memo<T>(build: () => T, ...dependencies: (() => unknown)[]) {
    const read = memoById(build, ...dependencies);
    return () => read('');
  }
  const selection = () => deps.input()?.selection;
  const pending = () => deps.presentation.queued();
  function localBeta(s: GameState) {
    if (!deps.localPlayerId || !s.scenarioId?.startsWith('battle-sim:')) return;
    const team = Object.values(s.entities).filter((c) => matchSide(c).faction === 'hostile');
    if (team.some((c) => matchSide(c).controller === deps.localPlayerId)) return team.map((c) => c.id);
  }
  function localOutcome(result: string, beta: boolean) {
    if (result === 'betaVictory' || result === 'defeat') return beta ? 'victory' : 'defeat';
    return beta && result === 'victory' ? 'defeat' : result;
  }

  // ─── Существа ──────────────────────────────────────────────────────────────

  const chip = (s: GameState, c: Creature, st: StatusInstance): StatusChipVM => {
    const def = content.statuses[st.statusId];
    return {
      instanceId: st.id,
      statusId: st.statusId,
      name: { key: def?.name ?? `content.unknown.status.${st.statusId}.name` },
      ...(def?.icon ? { icon: def.icon } : {}),
      polarity: polarityOf(content, st.statusId, st.params),
      ...(typeof st.duration === 'object' && 'rounds' in st.duration ? { rounds: st.duration.rounds } : {}),
      duration: durationText(st.duration, s),
      sourceId: st.sourceId,
      ...(st.level !== undefined ? { level: st.level } : {}),
      ...(st.concentrationOf ? { concentrationOf: st.concentrationOf } : {}),
      tooltip: { kind: 'status', id: st.statusId, instanceId: st.id, on: c.id },
    };
  };

  const classLines = (c: Creature): ClassLineVM[] =>
    c.classes.map((cl) => {
      const sub = cl.subclassId ? content.subclasses[cl.subclassId] : undefined;
      return {
        classId: cl.classId,
        ...(cl.subclassId ? { subclassId: cl.subclassId } : {}),
        level: cl.level,
        name: { key: content.classes[cl.classId]?.name ?? `content.unknown.class.${cl.classId}.name` },
        ...(sub ? { subclassName: { key: sub.name } } : {}),
      };
    });

  /** Хиты «как показано»: текущие плюс ещё не показанный урон минус не показанное лечение. */
  const shownHp = (c: Creature): number => {
    let hp = c.hp.current;
    for (const e of deps.presentation.queued()) {
      if (e.t === 'damage' && e.target === c.id) hp += e.hpLost ?? e.amount;
      else if (e.t === 'healed' && e.target === c.id) hp -= e.amount;
    }
    return Math.max(0, Math.min(c.hp.max, hp));
  };

  const shownLife = (c: Creature, shown: number): Creature['life']['state'] => {
    if (c.life.state === 'alive' || shown <= 0) return c.life.state;
    const pending = deps.presentation
      .queued()
      .some((e) => e.t === 'life' && e.who === c.id && (e.state === 'dead' || e.state === 'downed'));
    return pending ? 'alive' : c.life.state;
  };

  const statusVisible = (statusId: string, where: 'portrait' | 'log' | 'overhead'): boolean =>
    content.statuses[statusId]?.visibility?.[where] !== false;

  const turnGroupMeta = memo(() => {
    const s = S();
    const cs = s.combat;
    if (!cs || s.mode !== 'combat') {
      return {
        groupSet: new Set<EntityId>(),
        doneSet: new Set<EntityId>(),
        inMultiGroup: false,
        canLocalSwitch: false,
        blockMinIndex: -1,
      };
    }
    const group = sharedTurnGroup(s);
    const groupSet = new Set<EntityId>(group);
    const doneSet = new Set<EntityId>(cs.groupDone ?? []);
    const blockIds = new Set<EntityId>([...group, ...doneSet, cs.turn.actorId]);
    const inMultiGroup = group.length >= 2 || (group.length >= 1 && doneSet.size > 0 && blockIds.size >= 2);
    const active = s.entities[cs.turn.actorId];
    const canLocalSwitch =
      !s.pendingReaction && (deps.localPlayerId === undefined || controllable(active, deps.localPlayerId, s));
    let blockMinIndex = cs.index;
    for (let i = 0; i < cs.order.length; i++) {
      const id = cs.order[i]?.entityId;
      if (
        !cs.order[cs.index]?.thiefReflexesSlot &&
        !cs.order[i]?.thiefReflexesSlot &&
        id &&
        (groupSet.has(id) || doneSet.has(id))
      ) {
        blockMinIndex = Math.min(blockMinIndex, i);
      }
    }
    return { groupSet, doneSet, inMultiGroup, canLocalSwitch, blockMinIndex };
  });

  const portrait = (id: EntityId): PortraitVM | null => {
    const s = S();
    const c = s.entities[id];
    if (!c) return null;
    const sel = deps.input()?.selection ?? [];
    const up = c.faction === 'party' ? levelUpTo(s, c) : undefined;
    const shown = shownHp(c);
    const cr = content.creatures[c.templateId]?.cr;
    const tg = turnGroupMeta();
    const isTurn =
      s.combat?.turn.actorId === id && (deps.localPlayerId === undefined || controllable(c, deps.localPlayerId, s));
    const inTurnGroup = tg.inMultiGroup && (tg.groupSet.has(id) || tg.doneSet.has(id));
    const turnDone = tg.doneSet.has(id);
    const canSwitchTurn =
      inTurnGroup &&
      !turnDone &&
      s.combat?.turn.actorId !== id &&
      tg.canLocalSwitch &&
      (deps.localPlayerId === undefined || controllable(c, deps.localPlayerId, s));
    const resolvedPortrait = resolveEntityPortrait(c);
    return {
      id,
      name: toUi(c.name),
      ...(resolvedPortrait ? { portrait: resolvedPortrait } : {}),
      modelKey: c.modelKey,
      faction: c.faction,
      controller: c.controller,
      level: levelOf(c),
      ...(cr !== undefined ? { cr } : {}),
      classes: classLines(c),
      hp: { current: c.hp.current, max: c.hp.max, temp: c.hp.temp, shown },
      bloodied: shown * 2 <= c.hp.max,
      ac: queries.ac(s, id, content),
      life: shownLife(c, shown),
      deathSaves: { ...c.life.deathSaves },
      statuses: c.statuses.filter((st) => statusVisible(st.statusId, 'portrait')).map((st) => chip(s, c, st)),
      ...(c.concentration
        ? {
            concentration: {
              actionId: c.concentration.actionId,
              name: { key: content.actions[c.concentration.actionId]?.name ?? c.concentration.actionId },
              tooltip: { kind: 'action', id: c.concentration.actionId, actor: id },
            },
          }
        : {}),
      inspiration: (c.resources.heroicInspiration?.current ?? 0) > 0,
      selected: sel.includes(id),
      leader: s.party.leader === id,
      group: s.party.groups.findIndex((g) => g.includes(id)),
      isTurn,
      ...(inTurnGroup ? { inTurnGroup: true } : {}),
      ...(canSwitchTurn ? { canSwitchTurn: true } : {}),
      ...(turnDone ? { turnDone: true } : {}),
      ...(c.summon ? { isSummon: true } : {}),
      ...(isBanished(s, c, content) ? { banished: true } : {}),
      ...(up ? { levelUp: { level: up } } : {}),
    };
  };

  // ─── Действия и хотбар ─────────────────────────────────────────────────────

  const costsOf = (s: GameState, c: Creature, def: ActionDef, slotLevel?: number, itemId?: string): CostVM[] => {
    const turn = s.combat?.turn;
    const mine = s.mode === 'combat' && turn?.actorId === c.id;
    const out: CostVM[] = [];
    const econ = def.economy;
    if (econ === 'action') {
      const extraAttackReady = mine && isAttackActionPart(def) && (turn?.attacksLeft ?? 0) > 0;
      out.push({
        kind: 'action',
        amount: 1,
        label: glossary('action'),
        available: !mine || extraAttackReady || (turn?.actionUsed ?? 0) < actionsAllowed(s, c.id, content),
      });
    } else if (econ === 'bonus')
      out.push({ kind: 'bonus', amount: 1, label: glossary('bonusAction'), available: !mine || !turn?.bonusUsed });
    else if (econ === 'reaction')
      out.push({ kind: 'reaction', amount: 1, label: glossary('reaction'), available: !turn?.reactionUsed[c.id] });
    else if (typeof econ === 'object' || (def.id === 'standUp' && s.combat)) {
      const m = typeof econ === 'object' ? toMeters(econ.movement) : (standUpCost(s, c.id, content) ?? 0);
      out.push({
        kind: 'movement',
        amount: m,
        label: glossary('movement'),
        available: (def.id !== 'standUp' || m > 0) && (!mine || (turn?.movementLeft ?? 0) >= m),
      });
    }
    // effectiveAction removes free slot costs. Keep a zero-cost row for the picker and tooltips.
    const level = slotLevel ?? def.spell?.level;
    if (
      level &&
      level <= 3 &&
      def.spell &&
      !spellSlotCost(c, def, level) &&
      !def.costs?.some((cost) => cost.res === 'spellSlot')
    ) {
      out.push({
        kind: 'spellSlot',
        amount: 0,
        level,
        label: { key: 'ui.cost.spellSlot', params: { level } },
        available: true,
      });
    }
    for (const cost of def.costs ?? []) {
      if (cost.res === 'spellSlot') {
        const level = typeof cost.level === 'number' ? cost.level : (slotLevel ?? def.spell?.level ?? 1);
        const amount = def.spell && !spellSlotCost(c, def, level) ? 0 : cost.amount;
        out.push({
          kind: 'spellSlot',
          amount,
          level,
          label: { key: 'ui.cost.spellSlot', params: { level } },
          available: (spellSlotsOf(c)[level - 1] ?? 0) >= amount,
        });
      } else {
        const r = c.resources[cost.res];
        out.push({
          kind: 'resource',
          amount: cost.amount,
          resource: cost.res,
          label: { key: content.resources[cost.res]?.name ?? cost.res },
          available: (r?.current ?? 0) >= cost.amount,
        });
      }
    }
    if (itemId)
      out.push({ kind: 'item', amount: 1, label: itemNameOf(s, itemId), available: c.inventory.includes(itemId) });
    return out;
  };

  const itemDefs = new Map<string, string>();
  const itemNameOf = (s: GameState, itemId: string): UiText => {
    const def = content.items[s.items[itemId]?.defId ?? itemDefs.get(itemId) ?? ''];
    return def ? { key: def.name } : { text: itemId };
  };

  const economyOf = (def: ActionDef): HotbarSlotVM['economy'] =>
    typeof def.economy === 'object' ? 'movement' : def.economy;

  const rangeOf = (s: GameState, c: Creature, def: ActionDef): number | undefined => {
    const t = def.targeting;
    if (t.type === 'self' || (t.type === 'area' && t.origin === 'self')) return undefined;
    return actionRange(s, c, def, content).long;
  };

  const slotOf = (
    s: GameState,
    c: Creature,
    def: ActionDef,
    itemId?: string,
    uses?: { current: number; max: number },
    smiteReady = false,
  ): HotbarSlotVM => {
    const mode = deps.input()?.mode;
    const active =
      mode?.kind === 'targeting' &&
      mode.actor === c.id &&
      mode.choice.action === def.id &&
      mode.choice.itemId === itemId;
    const variant = active ? mode.choice.variant : defaultVariantFor(s, c, def, content, deps.map);
    const upcast = upcastLevels(c, def, variant);
    const slotLevel = (active ? mode.choice.slotLevel : undefined) ?? upcast?.[0];
    const choice = {
      action: def.id,
      ...(itemId ? { itemId } : {}),
      ...(slotLevel ? { slotLevel } : {}),
      ...(variant ? { variant } : {}),
    };
    const reasons: Reason[] = actionReasons(s, c.id, def.id, content, choice, deps.map);
    if (s.mode === 'combat' && !controllable(c, deps.localPlayerId, s) && !reasons.length)
      reasons.push({ code: 'notYourTurn' });
    const enabled = reasons.length === 0;
    const tier = hotbarTier(def, smiteReady);
    const priced = effectiveAction(def, choice, c);
    const t = priced.targeting;
    const mass = priced.outcomes.always?.find((e) => e.e === 'massHeal');
    const resUses = (priced.costs ?? []).find((x) => x.res !== 'spellSlot');
    const pool = resUses ? c.resources[resUses.res] : undefined;
    const itemDef = itemId ? content.items[s.items[itemId]?.defId ?? ''] : undefined;
    const icon = itemDef?.use?.action === def.id ? (itemDef.icon ?? priced.icon) : priced.icon;
    const range = rangeOf(s, c, priced);
    const upcastHints = upcastHintsFor(priced, upcast, content);
    const variants = variantsForAction(s, c, def, content, adapter, choice, deps.map);
    const weapon =
      !itemDef && WEAPON_DISPLAY_ACTIONS.has(def.id) ? weaponDisplayForAction(s, content, c, def, itemId) : undefined;
    const breaksConcentration: UiText | undefined =
      c.concentration && priced.spell?.concentration
        ? {
            key: 'ui.warning.breaksConcentration',
            params: { action: { key: content.actions[c.concentration.actionId]?.name ?? c.concentration.actionId } },
          }
        : undefined;
    return {
      id: itemDef ? `${def.id}@${itemDef.id}` : def.id,
      choice,
      tier,
      ...(tier === 'urgent' && enabled ? { urgentGlow: true } : {}),
      name: itemDef && itemDef.use?.action === def.id ? { key: itemDef.name } : { key: def.name },
      ...(weapon ? { weaponName: weapon.name } : {}),
      ...(icon ? { icon } : {}),
      economy: economyOf(priced),
      costs: costsOf(s, c, priced, slotLevel, itemId),
      enabled,
      reasons,
      ...(priced.spell ? { spellLevel: priced.spell.level } : {}),
      ...(upcast ? { upcast, slotOptions: slotOptions(c, def, upcast) } : {}),
      ...(t.type === 'area' && t.maxPoints ? { maxPoints: t.maxPoints, minPoints: t.minPoints ?? 1 } : {}),
      ...(mass && t.type === 'creature' ? { healingPool: mass.pool ?? 700 } : {}),
      ...(upcastHints ? { upcastHints } : {}),
      ...(variants?.length ? { variants } : {}),
      concentration: priced.spell?.concentration === true,
      ...(breaksConcentration ? { breaksConcentration } : {}),
      ...(itemId && itemDef?.charges && !itemDef.use?.consume
        ? {
            uses: { current: s.items[itemId]?.charges ?? itemDef.charges.max, max: itemDef.charges.max },
            usesDisplay: 'ratio' as const,
            recharge: itemDef.charges.recharge,
          }
        : uses
          ? { uses, usesDisplay: itemDef ? ('count' as const) : ('ratio' as const) }
          : pool
            ? { uses: { current: pool.current, max: pool.max }, usesDisplay: 'ratio' as const }
            : {}),
      targeting: t.type,
      ...(range !== undefined ? { range } : {}),
      ...(t.type === 'area' ? { aoe: { shape: t.shape, size: toMeters(t.size) } } : {}),
      tags: [...def.tags],
      active,
      tooltip: itemDef
        ? { kind: 'action', id: def.id, actor: c.id, itemId }
        : {
            kind: 'action',
            id: def.id,
            actor: c.id,
            ...(slotLevel ? { slotLevel } : {}),
            ...(variant ? { variant } : {}),
          },
    };
  };

  const hotbar = (actorId: EntityId): HotbarVM => {
    const s = S();
    const c = s.entities[actorId];
    const tabs: Record<HotbarTabId, HotbarSlotVM[]> = { common: [], class: [], spells: [], items: [] };
    if (!c) return { actorId, tabs: [], quick: [], endTurn: { visible: false, enabled: false, reasons: [] } };
    const ids = adapter.actionIds(s, c, content);
    const statuses = activeStatusIds(c, content, s);
    const smiteReady = hasSmiteOpening(s, actorId);
    for (const id of ids) {
      if (id === 'standUp' && (!statuses.has('prone') || c.life.state !== 'alive' || statuses.has('unconscious')))
        continue;
      if (id === 'escapeGrapple' && !statuses.has('grappled')) continue;
      if (id === 'escapeRestraint' && !statuses.has('restrained')) continue;
      if (id === 'offhandAttack') {
        const offId = c.equipment.offHand;
        const offItem = offId ? content.items[s.items[offId]?.defId ?? ''] : undefined;
        if (!offItem?.weapon) continue;
      }
      const def = content.actions[id];
      if (!def || def.tags.includes('item')) continue;
      const slot = slotOf(s, c, def, undefined, undefined, smiteReady);
      if (def.spell) tabs.spells.push(slot);
      else if (COMMON_ACTIONS.has(id)) tabs.common.push(slot);
      else tabs.class.push(slot);
    }
    // Предметы с действием (зелья): один слот на вид предмета, `uses` — сколько их в сумке.
    for (const { action: actionId, ids } of usableItems(s, c, content)) {
      const action = content.actions[actionId];
      const first = ids[0];
      if (action && first) tabs.items.push(slotOf(s, c, action, first, { current: ids.length, max: ids.length }));
    }
    const isPrimaryCaster = c.classes.some((cl) => Boolean(content.classes[cl.classId]?.spellcasting));
    const order: HotbarTabId[] = isPrimaryCaster
      ? ['spells', 'class', 'common', 'items']
      : ['common', 'class', 'spells', 'items'];
    const visibleTabs = order
      .filter((id) => tabs[id].length > 0)
      .map((id) => ({ id, label: { key: `ui.hotbar.tab.${id}` }, slots: tabs[id] }));
    // Сохраняем порядок вкладок внутри ряда. Тактические действия не занимают цифровые клавиши.
    const slots = visibleTabs.flatMap((t) => t.slots);
    markCore(s, c, slots, content);
    const quick = [...slots.filter((x) => x.tier === 'urgent'), ...slots.filter((x) => x.tier === 'primary')]
      .slice(0, HOTKEYS.length)
      .map((slot, i) => {
        slot.hotkey = HOTKEYS[i] as string;
        return slot.id;
      });
    const inCombat = s.mode === 'combat';
    const local = controllable(c, deps.localPlayerId, s);
    const turn = s.combat?.turn;
    const isTurn = local && turn?.actorId === actorId;
    const waitingReaction = Boolean(s.pendingReaction);
    const endReasons: Reason[] = waitingReaction
      ? [{ code: 'reactionPending' }]
      : !inCombat
        ? [{ code: 'notInCombat' }]
        : !isTurn
          ? [{ code: 'notYourTurn' }]
          : [];
    const actionTotal = isTurn && turn ? actionsAllowed(s, actorId, content) - Math.min(0, turn.actionUsed) : 0;
    const actionLeft = isTurn && turn ? Math.max(0, actionTotal - Math.max(0, turn.actionUsed)) : 0;
    const bonusLeft = isTurn && turn && !turn.bonusUsed ? 1 : 0;
    const attacksLeft = isTurn && turn ? turn.attacksLeft : 0;
    const allSpent = isTurn && !waitingReaction && actionLeft === 0 && bonusLeft === 0 && attacksLeft === 0;
    return {
      actorId,
      tabs: visibleTabs,
      quick,
      endTurn: {
        visible: inCombat && local,
        enabled: endReasons.length === 0,
        reasons: endReasons,
        ...(waitingReaction ? { waitingReaction: true } : {}),
        ...(allSpent ? { allSpent: true } : {}),
        ...(isTurn
          ? {
              unused: {
                action: actionLeft > 0,
                bonus: bonusLeft > 0,
                attacks: attacksLeft,
                movement: turn?.movementLeft ?? 0,
              },
            }
          : {}),
      },
    };
  };

  const resources = (actorId: EntityId): ResourcesVM => {
    const s = S();
    const c = s.entities[actorId];
    const inCombat = s.mode === 'combat';
    const turn = s.combat?.turn;
    const active = turn?.actorId === actorId;
    const isTurn = active && (deps.localPlayerId === undefined || controllable(c, deps.localPlayerId, s));
    const speed = c ? queries.speed(s, actorId, content) : 0;
    // Spectators can inspect the real turn economy even though they cannot spend it.
    const live = inCombat && active && turn;
    const maxByLevel = c ? adapter.slotMax(c, content) : [];
    const cur = c ? spellSlotsOf(c) : [];
    const actionTotal = live ? actionsAllowed(s, actorId, content) - Math.min(0, turn.actionUsed) : 1;
    const actionLeft = live ? Math.max(0, actionTotal - Math.max(0, turn.actionUsed)) : 1;
    const maxAttacks = live ? attacksPerAction(s, actorId, content) : 0;
    return {
      actorId,
      inCombat,
      isTurn,
      action: { left: actionLeft, total: actionTotal },
      bonus: { left: live && turn.bonusUsed ? 0 : 1, total: 1 },
      reaction: { left: turn?.reactionUsed[actorId] ? 0 : 1, total: 1 },
      movement: { left: live ? turn.movementLeft : speed, max: speed },
      ...(live ? { attacks: { left: turn.attacksLeft || (actionLeft ? maxAttacks : 0), max: maxAttacks } } : {}),
      spellSlots: maxByLevel.map((max, i) => ({ level: i + 1, current: cur[i] ?? 0, max })),
      pools: Object.entries(c?.resources ?? {})
        .filter(([id]) => id !== 'spellSlot' && content.resources[id]?.ui?.panel !== false)
        .map(([id, r]) => {
          const def = content.resources[id];
          const die = resolveResourceDie(s, content, id, actorId);
          return {
            id,
            name: { key: def?.name ?? id },
            current: r.current,
            max: r.max,
            ...(die ? { die } : {}),
            ...(def ? { recharge: def.recharge } : {}),
            tooltip: { kind: 'resource' as const, id, actor: actorId },
          };
        }),
    };
  };

  const initiative = (): InitiativeVM => {
    const s = S();
    const cs = s.combat;
    if (!cs) return { inCombat: false, round: 0, currentIndex: -1, entries: [] };
    const inp = deps.input();
    const tg = turnGroupMeta();
    let prevParty = false;
    const entries = cs.order.map((o, i) => {
      const c = s.entities[o.entityId];
      const faction = c?.faction ?? 'hostile';
      const linked = faction === 'party' && prevParty;
      prevParty = faction === 'party';
      const normalBlock = !o.thiefReflexesSlot && !cs.order[cs.index]?.thiefReflexesSlot;
      const turnDone = normalBlock && tg.doneSet.has(o.entityId);
      const inCurrentBlock = normalBlock && (tg.groupSet.has(o.entityId) || turnDone);
      const inTurnGroup = tg.inMultiGroup && inCurrentBlock;
      const canSwitchTurn =
        inTurnGroup &&
        !turnDone &&
        cs.turn.actorId !== o.entityId &&
        tg.canLocalSwitch &&
        (deps.localPlayerId === undefined || controllable(c, deps.localPlayerId, s));
      const acted = inCurrentBlock ? turnDone : i < tg.blockMinIndex;
      const resolvedPortrait = resolveEntityPortrait(c);
      const shown = c ? shownHp(c) : 0;
      return {
        slotKey: `${o.entityId}:${o.thiefReflexesSlot ? 'reflexes' : 'normal'}`,
        entityId: o.entityId,
        name: nameOf(s, o.entityId),
        ...(resolvedPortrait ? { portrait: resolvedPortrait } : {}),
        faction,
        initiative: o.initiative,
        current: i === cs.index,
        acted,
        life: c ? shownLife(c, shown) : 'dead',
        linkedWithPrev: linked,
        ...(c
          ? {
              hp: { current: c.hp.current, max: c.hp.max, temp: c.hp.temp, shown },
              ac: queries.ac(s, o.entityId, content),
            }
          : {}),
        inspected: inp?.inspected === o.entityId,
        ...(inTurnGroup ? { inTurnGroup: true } : {}),
        ...(canSwitchTurn ? { canSwitchTurn: true } : {}),
        ...(turnDone ? { turnDone: true } : {}),
        ...(c?.summon ? { isSummon: true } : {}),
        ...(c && isBanished(s, c, content) ? { banished: true } : {}),
      };
    });
    const aiHalted = deps.aiHalted?.();
    return {
      inCombat: s.mode === 'combat',
      bell: bellOf(s),
      round: cs.round,
      currentIndex: cs.index,
      entries,
      ...(aiHalted ? { aiHalted } : {}),
    };
  };

  // ─── Журнал боя ────────────────────────────────────────────────────────────

  const rollKey = (r: RollBreakdown, propFallback?: string): UiText => {
    const s = S();
    const params: Record<string, UiText | number | string> = { who: nameOf(s, r.who), total: r.total };
    if (r.against) params.target = nameOf(s, r.against);
    else if (propFallback) params.target = propName(propFallback);
    else if (r.kind === 'attack') params.target = { text: '—' };
    if (r.target) params.vs = r.target.value;
    if (r.skill) params.what = glossary(`skill.${r.skill as Skill}`);
    else if (r.ability) params.what = glossary(`ability.${r.ability}`);
    return { key: `ui.log.roll.${r.kind}`, params };
  };

  const combatLog = (): CombatLogLineVM[] => {
    const s = S();
    const presented = deps.presentation.presentedSeq;
    const out: CombatLogLineVM[] = [];
    const declaredProps = new Map<EntityId, string[]>();
    // Cancellations reference the warning, not its action. Older logs can start mid-encounter.
    const warningActions = new Map<string, UiText>();
    const hazardName = (action?: ActionDef): UiText => ({ key: action?.name ?? 'ui.field.hazard' });
    const seenRolls = new Map<string, RollBreakdown>();
    const finalLines = new Map<string, CombatLogLineVM>();
    let fight = 0;
    let round: number | undefined;
    const line = (e: GameEvent, kind: CombatLogKind, text: UiText, extra: Partial<CombatLogLineVM> = {}) =>
      out.push({
        id: `log${e.seq}`,
        seq: e.seq,
        ...(round !== undefined ? { round } : {}),
        kind,
        text,
        presented: e.seq <= presented,
        ...extra,
      });
    const n = (id: EntityId) => nameOf(s, id);
    let legendary: Extract<GameEvent, { t: 'legendaryAction' }> | undefined;
    const history = deps.history();
    for (const e of history) if (e.t === 'item' && e.defId) itemDefs.set(e.itemId, e.defId);
    for (const e of history) {
      switch (e.t) {
        case 'fieldStarted':
          line(e, 'combat', { key: `ui.field.weather.${e.weather}` });
          break;
        case 'fieldWarning':
          warningActions.set(e.warning.id, hazardName(content.actions[e.warning.action]));
          line(e, 'hazard', warningFormula(e.warning, content.actions[e.warning.action]));
          break;
        case 'fieldResolved':
          line(e, 'hazard', { key: 'ui.field.resolved', params: { action: hazardName(content.actions[e.action]) } });
          warningActions.delete(e.id);
          break;
        case 'fieldCancelled':
          line(e, 'hazard', {
            key: 'ui.field.cancelled',
            params: { action: warningActions.get(e.id) ?? hazardName() },
          });
          warningActions.delete(e.id);
          break;
        case 'combatStarted':
          warningActions.clear();
          fight++;
          seenRolls.clear();
          round = 1;
          line(e, 'combat', { key: 'ui.log.combatStarted' });
          break;
        case 'combatEnded':
          line(e, 'combat', {
            key: `ui.log.combatEnded.${s.flags['scene.outcome'] === 'draw' ? 'draw' : localOutcome(e.result, !!localBeta(s))}`,
          });
          round = undefined;
          break;
        case 'roundStarted':
          round = e.round;
          line(e, 'round', { key: 'ui.log.round', params: { n: e.round } });
          break;
        case 'turnStarted':
          declaredProps.clear();
          line(e, 'turn', { key: 'ui.log.turn', params: { who: n(e.actor) } }, { actor: e.actor });
          break;
        case 'legendaryAction':
          legendary = e;
          line(
            e,
            'info',
            {
              key: 'ui.log.legendaryAction',
              params: { who: n(e.who), action: { key: content.actions[e.actionId]?.name ?? e.actionId } },
            },
            { actor: e.who },
          );
          break;
        case 'resource':
          if (e.delta < 0 && (e.res === 'legendaryResistance' || e.res === 'indomitable'))
            line(e, 'info', { key: `ui.log.${e.res}`, params: { who: n(e.who) } }, { actor: e.who });
          break;
        case 'actionDeclared':
          declaredProps.set(e.actor, [...(e.targets.props ?? [])]);
          if (legendary?.who === e.actor && legendary.actionId === e.action) {
            legendary = undefined;
            break;
          }
          legendary = undefined;
          line(
            e,
            'info',
            {
              key: 'ui.log.action',
              params: { who: n(e.actor), action: { key: content.actions[e.action]?.name ?? e.action } },
            },
            { actor: e.actor },
          );
          break;
        case 'roll': {
          const key = `${fight}:${e.roll.id}`;
          const prevRoll = seenRolls.get(e.roll.id);
          seenRolls.set(e.roll.id, e.roll);
          let text: UiText;
          if (prevRoll) {
            const totalChanged = prevRoll.total !== e.roll.total;
            const targetChanged = Boolean(
              e.roll.target && prevRoll.target && prevRoll.target.value !== e.roll.target.value,
            );
            const outcomeChanged = prevRoll.outcome !== e.roll.outcome;
            if (!totalChanged && !targetChanged && !outcomeChanged) {
              // Even an equal total can have different modifiers after a reroll.
              const previous = finalLines.get(key);
              if (previous && e.seq <= presented) previous.roll = e.roll;
              else finalLines.delete(key);
              break;
            }
            const kind: UiText | undefined = e.roll.target
              ? { key: e.roll.target.kind === 'AC' ? 'ui.fact.ac' : 'ui.fact.dcLabel' }
              : undefined;
            if (totalChanged && targetChanged && e.roll.target && prevRoll.target && kind) {
              text = {
                key: 'ui.log.roll.adjustedBoth',
                params: {
                  from: prevRoll.total,
                  to: e.roll.total,
                  kind,
                  targetFrom: prevRoll.target.value,
                  targetTo: e.roll.target.value,
                },
              };
            } else if (targetChanged && e.roll.target && prevRoll.target && kind) {
              text = {
                key: 'ui.log.roll.adjustedTarget',
                params: { total: e.roll.total, kind, from: prevRoll.target.value, to: e.roll.target.value },
              };
            } else if (totalChanged && e.roll.target && kind) {
              text = {
                key: 'ui.log.roll.adjusted',
                params: { from: prevRoll.total, to: e.roll.total, kind, vs: e.roll.target.value },
              };
            } else if (totalChanged) {
              text = {
                key: 'ui.log.roll.adjustedNoTarget',
                params: { from: prevRoll.total, to: e.roll.total },
              };
            } else {
              const propFallback =
                e.roll.kind === 'attack' && !e.roll.against ? declaredProps.get(e.roll.who)?.shift() : undefined;
              text = rollKey(e.roll, propFallback);
            }
          } else {
            const propFallback =
              e.roll.kind === 'attack' && !e.roll.against ? declaredProps.get(e.roll.who)?.shift() : undefined;
            text = rollKey(e.roll, propFallback);
          }
          line(e, 'roll', text, {
            actor: e.roll.who,
            ...(e.roll.against ? { target: e.roll.against } : {}),
            roll: e.roll,
            outcome: e.roll.outcome,
          });
          const latest = out.at(-1);
          if (latest) finalLines.set(key, latest);
          break;
        }
        case 'damage': {
          const cause = damageFieldCause(e);
          const base = {
            key: 'ui.log.damage',
            params: { target: n(e.target), amount: e.amount, type: glossary(`damage.${e.type}`) },
          };
          line(
            e,
            'damage',
            cause
              ? {
                  key: 'ui.field.damage',
                  params: {
                    base,
                    cause: { key: `ui.field.${cause}` },
                    both: e.resisted ? '' : { key: 'ui.field.both' },
                  },
                }
              : base,
            {
              ...(e.source ? { actor: e.source } : {}),
              target: e.target,
              damage: {
                amount: e.amount,
                type: e.type,
                crit: e.crit,
                parts: e.parts,
                ...(e.resisted ? { resisted: e.resisted } : {}),
              },
            },
          );
          break;
        }
        case 'healed':
          line(
            e,
            'heal',
            { key: 'ui.log.healed', params: { target: n(e.target), amount: e.amount } },
            { target: e.target, ...(e.source ? { actor: e.source } : {}) },
          );
          break;
        case 'tempHp':
          line(
            e,
            'heal',
            { key: 'ui.log.tempHp', params: { target: n(e.target), amount: e.amount } },
            { target: e.target },
          );
          break;
        case 'statusApplied':
        case 'statusRemoved': {
          if (!statusVisible(e.statusId, 'log')) break;
          const reason =
            e.t === 'statusRemoved' ? (e.reason ?? (e.statusId === 'hidden' ? 'revealed' : undefined)) : undefined;
          const reasonKey = `ui.log.statusRemoved.${reason}`;
          line(
            e,
            'status',
            {
              key: reason && content.loc.en[reasonKey] ? reasonKey : `ui.log.${e.t}`,
              params: { target: n(e.target), status: { key: content.statuses[e.statusId]?.name ?? e.statusId } },
            },
            { target: e.target },
          );
          break;
        }
        case 'concentration':
          line(
            e,
            'status',
            {
              key: `ui.log.concentration.${e.op}`,
              params: { who: n(e.who), action: { key: content.actions[e.actionId]?.name ?? e.actionId } },
            },
            { actor: e.who },
          );
          break;
        case 'life':
          line(e, 'life', { key: `ui.log.life.${e.state}`, params: { who: n(e.who) } }, { target: e.who });
          break;
        case 'reactionUsed':
          line(
            e,
            'reaction',
            {
              key: 'ui.log.reaction',
              params: { who: n(e.who), reaction: { key: content.reactions[e.reaction]?.name ?? e.reaction } },
            },
            { actor: e.who },
          );
          break;
        case 'hazard':
          line(e, 'hazard', {
            key: `ui.log.hazard.${e.op}`,
            params: {
              hazard: {
                key: content.hazards[e.hazard.hazard]?.name ?? `content.core-srd521.hazard.${e.hazard.hazard}.name`,
              },
            },
          });
          break;
        case 'prop':
          if (e.fx) line(e, 'prop', { key: `ui.log.prop.${e.fx}`, params: { prop: propName(e.prop) } });
          break;
        case 'item':
          line(
            e,
            'item',
            { key: `ui.log.item.${e.op}`, params: { who: n(e.who), item: itemNameOf(s, e.itemId) } },
            { actor: e.who },
          );
          break;
        case 'xp':
          line(e, 'xp', { key: 'ui.log.xp', params: { amount: e.amount, total: e.total } });
          break;
        case 'levelUpAvailable':
          line(e, 'xp', { key: 'ui.log.levelUp', params: { who: n(e.who), level: e.level } }, { actor: e.who });
          break;
        case 'dialogue':
          if (e.op === 'checkResult') {
            const p = e.payload as { success?: boolean; roll?: RollBreakdown } | undefined;
            const ok = p?.success ?? (p?.roll?.outcome === 'success' || p?.roll?.outcome === 'critSuccess');
            line(e, 'dialogue', { key: ok ? 'ui.log.check.success' : 'ui.log.check.failure' });
          }
          break;
        case 'spawned':
          if (s.mode === 'combat' || s.entities[e.who]?.summon) {
            line(e, 'info', { key: 'ui.log.spawned', params: { who: n(e.who) } }, { target: e.who });
          }
          break;
        case 'despawned':
          line(e, 'info', { key: 'ui.log.despawned', params: { who: n(e.who) } }, { target: e.who });
          break;
        case 'sceneEnded':
          line(e, 'info', { key: 'ui.log.sceneEnded', params: { outcome: { key: `ui.end.${e.outcome}.title` } } });
          break;
        default:
          break;
      }
    }
    // A later revision (e.g. Shield) supersedes even an already presented success.
    if (!s.pendingReaction) {
      for (const entry of finalLines.values()) {
        if (!entry.presented || !entry.roll) continue;
        const summary = decisiveBonus(s, entry.roll);
        if (summary) {
          entry.decisiveBonus = summary;
          entry.roll = { ...entry.roll, decisiveBonus: summary };
        }
      }
    }
    return out;
  };

  const propName = (propId: string): UiText => propNameOf(deps.map, propId, content);

  // ─── Тултипы ───────────────────────────────────────────────────────────────

  /** Ссылки из разметки описания (по английской строке: ид не зависят от языка) — для `keywords`. */
  const richLinks = (key: string | undefined): TooltipNode[] =>
    key ? parseRichText(content.loc.en[key] ?? '', content).filter((n) => n.t === 'link') : [];

  const collectRefs = (nodes: TooltipNode[], out: TooltipRef[]) => {
    for (const n of nodes) {
      if (n.t === 'link' && !out.some((r) => JSON.stringify(r) === JSON.stringify(n.ref))) out.push(n.ref);
      else if (n.t === 'para') collectRefs(n.children, out);
      else if (n.t === 'list') for (const it of n.items) collectRefs(it, out);
    }
  };

  const body = (key: string | undefined): TooltipNode[] => (key ? [{ t: 'text', text: { key, rich: true } }] : []);

  const finish = (vm: Omit<TooltipVM, 'keywords'>, descKey?: string): TooltipVM => {
    const keywords: TooltipRef[] = [];
    collectRefs(
      vm.facts.flatMap((f) => f.value),
      keywords,
    );
    collectRefs([...vm.body, ...richLinks(descKey)], keywords);
    return { ...vm, keywords };
  };

  const targetingFacts = (s: GameState, c: Creature | undefined, def: ActionDef): TooltipFactVM[] => {
    const t: Targeting = def.targeting;
    const out: TooltipFactVM[] = [];
    if (t.type === 'creature' || t.type === 'point') {
      if (t.type === 'creature' && (t.range === 'reach' || t.range === 'touch'))
        out.push(fact('range', [ruleLink('reach')]));
      else {
        const range = c ? actionRange(s, c, def, content) : undefined;
        if (
          range &&
          def.resolution.kind === 'attack' &&
          def.resolution.attack === 'rangedWeapon' &&
          range.normal > 0 &&
          range.normal < range.long - 1e-6
        ) {
          out.push(
            fact('range', [
              {
                t: 'text',
                text: { key: 'ui.fact.rangePair', params: { normal: range.normal, long: range.long } },
              },
            ]),
          );
        } else {
          out.push(
            fact('range', [
              {
                t: 'value',
                value: range ? range.long : toMeters(t.range as { ft: number }),
                unit: 'm',
              },
            ]),
          );
        }
      }
      if (t.type === 'creature' && c) {
        const count = targetCount(s, def, c.id, content);
        if (count > 1) out.push(fact('targets', [{ t: 'value', value: count }]));
      }
    } else if (t.type === 'area') {
      out.push(fact('area', [{ t: 'text', text: { key: `ui.shape.${t.shape}`, params: { m: toMeters(t.size) } } }]));
      if (t.range)
        out.push(
          fact('range', [
            { t: 'value', value: c ? actionRange(s, c, def, content).long : toMeters(t.range), unit: 'm' },
          ]),
        );
    }
    return out;
  };

  const actionTooltip = (ref: Extract<TooltipRef, { kind: 'action' }>): TooltipVM | null => {
    const s = S();
    const base = content.actions[ref.id];
    if (!base) return null;
    const c = ref.actor ? s.entities[ref.actor] : undefined;
    const def = c ? effectiveAction(base, ref, c) : base;
    const item = ref.itemId ? content.items[s.items[ref.itemId]?.defId ?? ''] : undefined;
    const itemDef = item?.use?.action === def.id ? item : undefined;
    const attack = c && attackOf(s, c, def, content, '', ref.itemId);
    const facts = targetingFacts(s, c, def);
    if (c && !itemDef && !def.spell && WEAPON_DISPLAY_ACTIONS.has(def.id)) {
      const w = weaponDisplayForAction(s, content, c, def, ref.itemId);
      if (w) {
        const wDefId = w.itemId ? s.items[w.itemId]?.defId : undefined;
        facts.unshift(
          fact('weapon', [wDefId ? link({ kind: 'itemDef', id: wDefId }, content) : { t: 'text', text: w.name }]),
        );
      }
    }
    const res = def.resolution;
    if (res.kind === 'attack') {
      const kind = res.attack;
      const bonus = c
        ? queries.attackBonus(s, c.id, content, {
            kind,
            ...(isNaturalAttackAction(def, c, content) ? { natural: true } : {}),
            ...(attack?.weapon.itemId !== undefined ? { itemId: attack.weapon.itemId } : {}),
            ...(attack?.ability ? { ability: attack.ability } : {}),
          })
        : undefined;
      facts.push(
        fact('attack', [
          ruleLink('attackRoll'),
          ...(bonus !== undefined ? [{ t: 'value' as const, value: bonus, signed: true }] : []),
        ]),
      );
    } else if (res.kind === 'save') {
      const dc = c ? dcOf(s, c.id, res.dc, content) : undefined;
      facts.push(
        fact('save', [
          ruleLink(`ability.${res.ability}`),
          ...(dc !== undefined ? [{ t: 'text' as const, text: { key: 'ui.fact.dc', params: { dc } } }] : []),
        ]),
      );
    } else if (attack && c) {
      const { kind } = attack;
      facts.push(
        fact('attack', [
          ruleLink('attackRoll'),
          { t: 'value', value: queries.attackBonus(s, c.id, content, { kind }), signed: true },
          { t: 'text', text: { key: 'ui.fact.times', params: { n: attack.count } } },
        ]),
      );
    }
    const dmgParts = c ? damageComponentsOf(s, content, c.id, def, undefined, ref.slotLevel, ref.itemId) : undefined;
    if (dmgParts && dmgParts.length > 0) {
      const nodes: TooltipNode[] = [];
      dmgParts.forEach((part, idx) => {
        if (idx > 0) nodes.push({ t: 'text', text: { text: ' + ' } });
        nodes.push({ t: 'dice', dice: part.dice, avg: part.avg, type: part.type }, ruleLink(`damage.${part.type}`));
      });
      facts.push(fact('damage', nodes));
      if (def.outcomes.onSaveSuccess === 'half')
        facts.push(fact('onSave', [{ t: 'text', text: { key: 'ui.fact.halfDamage' } }]));
    } else {
      const effs = (def.outcomes.onHit ?? def.outcomes.onSaveFail ?? def.outcomes.always ?? []).filter(
        (e): e is Extract<typeof e, { e: 'damage' }> => e.e === 'damage' && e.type !== 'weapon',
      );
      const types = [...new Set(effs.map((e) => e.type as DamageType))];
      if (types.length > 0)
        facts.push(
          fact(
            'damage',
            types.map((tp) => ruleLink(`damage.${tp}`)),
          ),
        );
    }
    const heal = c ? healOf(s, content, c.id, def, ref.slotLevel) : undefined;
    if (heal) facts.push(fact('heal', [{ t: 'dice', dice: heal.dice, avg: heal.avg }]));
    if (def.spell) {
      const d = def.spell.duration;
      if (d !== 'instant' && def.spell.concentration) {
        facts.push(
          fact('duration', [
            { t: 'text', text: durationText(d) },
            { t: 'text', text: { text: ' · ' } },
            ruleLink('concentration'),
          ]),
        );
      } else if (d !== 'instant') {
        facts.push(fact('duration', [{ t: 'text', text: durationText(d) }]));
      } else if (def.spell.concentration) {
        facts.push(fact('duration', [ruleLink('concentration')]));
      }
      if (def.spell.concentration && c?.concentration) {
        facts.push(
          fact('concentration', [
            {
              t: 'text',
              text: {
                key: 'ui.warning.breaksConcentration',
                params: {
                  action: { key: content.actions[c.concentration.actionId]?.name ?? c.concentration.actionId },
                },
              },
            },
          ]),
        );
      }
    }
    const subtitle: UiText = def.spell
      ? def.spell.level === 0
        ? { key: 'ui.tooltip.cantrip', params: { school: { key: `rules.school.${def.spell.school}` } } }
        : {
            key: 'ui.tooltip.spell',
            params: { level: def.spell.level, school: { key: `rules.school.${def.spell.school}` } },
          }
      : typeof def.economy === 'object' || def.id === 'standUp'
        ? glossary('movement')
        : def.economy === 'free'
          ? { key: 'ui.cost.freeAction' }
          : glossary(def.economy === 'bonus' ? 'bonusAction' : def.economy);
    const descKey = itemDef?.description ?? def.description;
    return finish(
      {
        ref,
        title: itemDef ? { key: itemDef.name } : { key: def.name },
        subtitle,
        ...((itemDef?.icon ?? def.icon) ? { icon: itemDef?.icon ?? def.icon } : {}),
        facts,
        body: body(descKey),
        costs: c ? costsOf(s, c, def, ref.slotLevel, ref.itemId) : [],
        reasons: c ? actionReasons(s, c.id, def.id, content, ref, deps.map) : [],
        source: { source: (itemDef ?? def).source, license: (itemDef ?? def).license },
      },
      descKey,
    );
  };

  const itemFacts = (def: ItemDef): TooltipFactVM[] => {
    const facts: TooltipFactVM[] = [];
    const w = def.weapon;
    if (w) {
      facts.push(
        fact('damage', [
          { t: 'dice', dice: w.damage, avg: avgDice(w.damage), type: w.damageType },
          ruleLink(`damage.${w.damageType}`),
        ]),
      );
      if (w.rangeNormal)
        facts.push(
          fact('range', [
            {
              t: 'text',
              text: {
                key: 'ui.fact.rangePair',
                params: { normal: toMeters(w.rangeNormal), long: toMeters(w.rangeLong ?? w.rangeNormal) },
              },
            },
          ]),
        );
      facts.push(fact('mastery', [ruleLink(`mastery.${w.mastery}`)]));
      if (w.properties.length > 0)
        facts.push(
          fact(
            'properties',
            w.properties.map((p) => ({ t: 'text' as const, text: { key: `rules.weaponProperty.${p}` } })),
          ),
        );
    }
    if (def.armor)
      facts.push(
        fact('ac', [
          { t: 'value', value: def.armor.base },
          { t: 'text', text: { key: `rules.armor.${def.armor.category}` } },
        ]),
      );
    if (def.shield) facts.push(fact('ac', [{ t: 'value', value: def.shield.bonus, signed: true }]));
    for (const m of def.modifiers ?? []) {
      if (m.m === 'ac' && typeof m.add === 'number')
        facts.push(fact('ac', [{ t: 'value', value: m.add, signed: true }]));
      if (m.m === 'rollBonus' && m.on.roll === 'save' && typeof m.value === 'number')
        facts.push(fact('saves', [ruleLink('savingThrow'), { t: 'value', value: m.value, signed: true }]));
    }
    if (def.weightLb !== undefined)
      facts.push(fact('weight', [{ t: 'text', text: { key: 'ui.fact.lb', params: { n: def.weightLb } } }]));
    if (def.costCp !== undefined)
      facts.push(fact('value', [{ t: 'text', text: { key: 'ui.fact.gp', params: { n: def.costCp / 100 } } }]));
    return facts;
  };

  const tooltip = (ref: TooltipRef): TooltipVM | null => {
    const s = S();
    switch (ref.kind) {
      case 'action':
        return actionTooltip(ref);
      case 'status': {
        const def = content.statuses[ref.id];
        if (!def) return null;
        const inst =
          ref.on && ref.instanceId ? s.entities[ref.on]?.statuses.find((x) => x.id === ref.instanceId) : undefined;
        const facts: TooltipFactVM[] = [];
        if (inst) {
          if (inst.concentrationOf) {
            facts.push(
              fact(
                'duration',
                inst.duration === 'concentration'
                  ? [ruleLink('concentration')]
                  : [
                      { t: 'text', text: durationText(inst.duration, s) },
                      { t: 'text', text: { text: ' · ' } },
                      ruleLink('concentration'),
                    ],
              ),
            );
          } else {
            facts.push(fact('duration', [{ t: 'text', text: durationText(inst.duration, s) }]));
          }
          facts.push(
            fact('source', [{ t: 'link', ref: { kind: 'entity', id: inst.sourceId }, text: nameOf(s, inst.sourceId) }]),
          );
        }
        return finish(
          {
            ref,
            title: { key: def.name },
            subtitle: { key: def.groups?.includes('condition') ? 'ui.tooltip.condition' : 'ui.tooltip.status' },
            ...(def.icon ? { icon: def.icon } : {}),
            facts,
            body: body(def.description),
            costs: [],
            reasons: [],
            source: { source: def.source, license: def.license },
          },
          def.description,
        );
      }
      case 'feature': {
        const def = content.features[ref.id];
        if (!def) return null;
        return finish(
          {
            ref,
            title: { key: def.name },
            subtitle: { key: `ui.tooltip.origin.${def.origin}` },
            facts: [],
            body: body(def.description),
            costs: [],
            reasons: [],
            source: { source: def.source, license: def.license },
          },
          def.description,
        );
      }
      case 'item':
      case 'itemDef': {
        const inst = ref.kind === 'item' ? s.items[ref.id] : undefined;
        const def = content.items[inst?.defId ?? ref.id];
        if (!def) return null;
        const facts = itemFacts(def);
        if (inst?.charges !== undefined) facts.push(fact('charges', [{ t: 'value', value: inst.charges }]));
        return finish(
          {
            ref,
            title: { key: def.name },
            subtitle: { key: `ui.item.kind.${def.kind}` },
            ...(def.icon ? { icon: def.icon } : {}),
            rarity: def.rarity ?? 'common',
            facts,
            body: body(def.description),
            costs: [],
            reasons: [],
            source: { source: def.source, license: def.license },
          },
          def.description,
        );
      }
      case 'resource': {
        const def = content.resources[ref.id];
        if (!def) return null;
        const r = ref.actor ? s.entities[ref.actor]?.resources[ref.id] : undefined;
        const facts: TooltipFactVM[] = [];
        if (r)
          facts.push(
            fact('uses', [{ t: 'text', text: { key: 'ui.fact.ofMax', params: { current: r.current, max: r.max } } }]),
          );
        const die = resolveResourceDie(s, content, ref.id, ref.actor);
        if (die) facts.push(fact('die', [{ t: 'dice', dice: die, avg: avgDice(die) }]));
        facts.push(
          fact('recharge', [
            {
              t: 'text',
              text: {
                key: `ui.recharge.${typeof def.recharge === 'string' ? def.recharge : 'dawn' in def.recharge ? 'dawn' : 'roll'}`,
              },
            },
          ]),
        );
        return finish(
          {
            ref,
            title: { key: def.name },
            facts,
            body: body(def.description),
            costs: [],
            reasons: [],
            source: { source: def.source, license: def.license },
          },
          def.description,
        );
      }
      case 'reaction': {
        const def = content.reactions[ref.id];
        if (!def) return null;
        const c = ref.actor ? s.entities[ref.actor] : undefined;
        const facts: TooltipFactVM[] = [];
        if (c)
          facts.push(
            fact('policy', [
              { t: 'text', text: { key: `ui.reactionPolicy.${c.reactionPolicy[ref.id] ?? def.prompt}` } },
            ]),
          );
        return finish(
          {
            ref,
            title: { key: def.name },
            subtitle: glossary('reaction'),
            facts,
            body: body(def.description),
            costs: def.cost.map((x) =>
              x.res === 'reaction'
                ? {
                    kind: 'reaction' as const,
                    amount: 1,
                    label: glossary('reaction'),
                    available: !s.combat?.turn.reactionUsed[c?.id ?? ''],
                  }
                : x.res === 'spellSlot'
                  ? (() => {
                      const level =
                        typeof x.level === 'number'
                          ? x.level
                          : (def.minSlotLevel ?? content.actions[def.id]?.spell?.level ?? 1);
                      const slots = c?.resources.spellSlot?.byLevel ?? [];
                      const free =
                        level === 3 &&
                        c?.signatureSpells?.includes(def.id) &&
                        !usageOf(c, 'shortRest', `signature:${def.id}`);
                      return {
                        kind: 'spellSlot' as const,
                        amount: free ? 0 : x.amount,
                        level,
                        label: { key: 'ui.cost.spellSlot', params: { level } },
                        available: free || slots.some((n, i) => i + 1 >= level && n >= x.amount),
                      };
                    })()
                  : {
                      kind: 'resource' as const,
                      amount: x.amount,
                      resource: x.res,
                      label: { key: content.resources[x.res]?.name ?? x.res },
                      available: (c?.resources[x.res]?.current ?? 0) >= x.amount,
                    },
            ),
            reasons: [],
            source: { source: def.source, license: def.license },
          },
          def.description,
        );
      }
      case 'entity': {
        const c = s.entities[ref.id];
        if (!c) return null;
        const tpl = content.creatures[c.templateId];
        const visibleStatuses = c.statuses.filter((st) => statusVisible(st.statusId, 'portrait'));
        const facts: TooltipFactVM[] = [
          fact('hp', [{ t: 'text', text: { key: 'ui.fact.ofMax', params: { current: shownHp(c), max: c.hp.max } } }]),
          fact('ac', [{ t: 'value', value: queries.ac(s, c.id, content) }]),
        ];
        if (visibleStatuses.length)
          facts.push(
            fact(
              'statuses',
              visibleStatuses.map((st) =>
                link({ kind: 'status', id: st.statusId, instanceId: st.id, on: c.id }, content),
              ),
            ),
          );
        const resolvedIcon = resolveEntityPortrait(c);
        return finish(
          {
            ref,
            title: toUi(c.name),
            subtitle: { key: `ui.creatureType.${tpl?.creatureType ?? 'humanoid'}` },
            ...(resolvedIcon ? { icon: resolvedIcon } : {}),
            facts,
            body: body(tpl?.description),
            costs: [],
            reasons: [],
          },
          tpl?.description,
        );
      }
      case 'prop': {
        const prop = deps.map.def.props.find((p) => p.id === ref.id);
        if (!prop) return null;
        const st = { ...prop.state, ...s.props[ref.id] };
        const desc =
          content.props?.[prop.kind]?.description ?? `${deps.map.def.name.split('.map.')[0]}.prop.${prop.kind}.desc`;
        const facts: TooltipFactVM[] = [];
        if (st.locked)
          facts.push(fact('lock', [{ t: 'text', text: { key: 'ui.fact.lockDc', params: { dc: prop.lockDc ?? 10 } } }]));
        if (prop.hazardOnBreak) facts.push(fact('hazard', [ruleLink(`damage.${prop.hazardOnBreak as DamageType}`)]));
        return finish(
          {
            ref,
            title: propName(prop.id),
            facts,
            body: body(desc),
            costs: [],
            reasons: [],
          },
          desc,
        );
      }
      case 'rule':
        return finish(
          {
            ref,
            title: glossary(ref.id),
            facts: [],
            body: body(`rules.glossary.${ref.id}.desc`),
            costs: [],
            reasons: [],
          },
          `rules.glossary.${ref.id}.desc`,
        );
    }
  };

  // ─── Лист персонажа и инвентарь ────────────────────────────────────────────

  const defenses = (id: EntityId, mods = collectModifiers(S(), id, content)): CharacterSheetVM['defenses'] => {
    const result: CharacterSheetVM['defenses'] = [];
    const c = S().entities[id];
    if (!c) return result;
    for (const type of content.creatures[c.templateId]?.immunities ?? []) result.push({ type, level: 'immune' });
    for (const { mod } of mods) {
      if (mod.m !== 'resistance') continue;
      for (const type of mod.types === 'all' ? DAMAGE_TYPES : mod.types)
        if (!result.some((d) => d.type === type && d.level === mod.level)) result.push({ type, level: mod.level });
    }
    return result;
  };

  const characterSheet = (id: EntityId): CharacterSheetVM | null => {
    const s = S();
    const c = s.entities[id];
    if (!c) return null;
    const pb = queries.pb(s, id, content);
    const casterClass = c.classes.map((cl) => content.classes[cl.classId]?.spellcasting).find(Boolean);
    const spellAbility: Ability | undefined =
      casterClass?.ability ?? content.creatures[c.templateId]?.spellcasting?.ability;
    const level = levelOf(c);
    const masteries: CharacterSheetVM['masteries'] = [];
    if (featuresOf(c, content).includes('weaponMastery')) {
      for (const slot of ['mainHand', 'offHand', 'ranged'] as const) {
        const def = content.items[s.items[c.equipment[slot] ?? '']?.defId ?? ''];
        if (def?.weapon && !masteries.some((m) => m.mastery === def.weapon?.mastery)) {
          masteries.push({
            weapon: { key: def.name },
            mastery: def.weapon.mastery,
            tooltip: { kind: 'rule', id: `mastery.${def.weapon.mastery}` },
          });
        }
      }
    }
    const mods = collectModifiers(s, id, content);
    const conditionImmunities = new Set(content.creatures[c.templateId]?.conditionImmunities ?? []);
    for (const { mod } of mods) {
      if (mod.m === 'conditionImmunity')
        for (const cond of mod.conditions) {
          if (typeof cond === 'string') conditionImmunities.add(cond);
          else
            for (const status of Object.values(content.statuses))
              if (status.groups?.includes(cond.group)) conditionImmunities.add(status.id);
        }
    }
    const resolvedPortrait = resolveEntityPortrait(c);
    const tpl = content.creatures[c.templateId];
    const isPartyMember = s.party.members.includes(id);
    const cr = tpl?.cr;
    const creatureType = tpl?.creatureType;
    const description: UiText | undefined = tpl?.description ? { key: tpl.description, rich: true } : undefined;
    const rawActions = adapter
      .actionIds(s, c, content)
      .map((aid) => content.actions[aid])
      .filter((def): def is ActionDef => !!def && !def.tags.includes('item'));
    const uniqueActions = [...new Map(rawActions.map((def) => [def.id, def])).values()];
    const focusedActions = uniqueActions.filter((def) => !SHEET_HIDDEN_ACTIONS.has(def.id));
    const sheetActionDefs = (focusedActions.length > 0 ? focusedActions : uniqueActions).sort((a, b) => {
      const aSpell = a.spell ? 1 : 0;
      const bSpell = b.spell ? 1 : 0;
      if (aSpell !== bSpell) return aSpell - bSpell;
      if (a.spell && b.spell) return a.spell.level - b.spell.level;
      const aAtk = a.tags.includes('attack') || a.resolution.kind === 'attack' ? 0 : 1;
      const bAtk = b.tags.includes('attack') || b.resolution.kind === 'attack' ? 0 : 1;
      return aAtk - bAtk;
    });
    const actions: NonNullable<CharacterSheetVM['actions']> = sheetActionDefs.map((def) => ({
      id: def.id,
      name: { key: def.name },
      tooltip: { kind: 'action', id: def.id, actor: id },
      ...(def.spell ? { isSpell: true, spellLevel: def.spell.level } : {}),
    }));
    const equipment: NonNullable<CharacterSheetVM['equipment']> = [];
    for (const slot of SHEET_EQUIP_ORDER) {
      const itemId = c.equipment[slot];
      if (!itemId) continue;
      const inst = s.items[itemId];
      const def = inst ? content.items[inst.defId] : undefined;
      if (!def) continue;
      equipment.push({
        slot,
        name: { key: def.name },
        tooltip: { kind: 'item', id: itemId },
      });
    }
    return {
      id,
      name: toUi(c.name),
      ...(resolvedPortrait ? { portrait: resolvedPortrait } : {}),
      faction: c.faction,
      isPartyMember,
      level,
      ...(cr !== undefined ? { cr } : {}),
      ...(creatureType ? { creatureType } : {}),
      ...(description ? { description } : {}),
      classes: classLines(c),
      xp: { current: s.xp, nextLevelAt: nextLevelAt(level) },
      abilities: ABILITIES.map((ability) => {
        const score = queries.abilityScore(s, id, content, ability);
        return {
          ability,
          score,
          mod: abilityMod(score),
          save: queries.saveBonus(s, id, content, ability),
          saveProficient: c.proficiencies.saves.includes(ability),
        };
      }),
      skills: (Object.keys(SKILL_ABILITY) as Skill[]).map((skill) => {
        const ability = SKILL_ABILITY[skill];
        const rank = c.proficiencies.skills[skill] ?? 0;
        return { skill, ability, bonus: queries.checkBonus(s, id, content, ability, skill), rank };
      }),
      ac: queries.ac(s, id, content),
      hp: { ...c.hp },
      speed: queries.speed(s, id, content),
      initiative: initiativeBonus(s, id, content),
      proficiencyBonus: pb,
      passivePerception: 10 + queries.checkBonus(s, id, content, 'wis', 'perception'),
      ...(spellAbility
        ? {
            spellcasting: {
              ability: spellAbility,
              saveDc: queries.spellSaveDc(s, id, content) ?? 8 + pb + abilityMod(c.abilities[spellAbility]),
              attackBonus: queries.attackBonus(s, id, content, { kind: 'rangedSpell' }),
            },
          }
        : {}),
      features: featuresOf(c, content)
        .map((f) => content.features[f])
        .filter((f): f is NonNullable<typeof f> => !!f && !f.hidden)
        .map((f) => ({ id: f.id, name: { key: f.name }, tooltip: { kind: 'feature' as const, id: f.id, actor: id } })),
      actions,
      equipment,
      proficiencies: {
        armor: c.proficiencies.armor.map((a) => ({ key: `rules.armor.${a}` })),
        weapons: c.proficiencies.weapons.map((w) => ({ key: `rules.weapon.${w}` })),
        saves: [...c.proficiencies.saves],
      },
      masteries,
      defenses: defenses(id, mods),
      conditionImmunities: [...conditionImmunities],
      statuses: c.statuses.filter((st) => statusVisible(st.statusId, 'portrait')).map((st) => chip(s, c, st)),
      reactions: reactionsOf(s, c, content).map((r) => ({
        id: r,
        name: { key: content.reactions[r]?.name ?? r },
        policy: c.reactionPolicy[r] ?? content.reactions[r]?.prompt ?? 'ask',
        tooltip: { kind: 'reaction' as const, id: r, actor: id },
      })),
    };
  };

  const itemVM = (s: GameState, owner: Creature | undefined, itemId: string, slotHint?: EquipSlot): ItemVM | null => {
    const inst = s.items[itemId];
    const def = inst ? content.items[inst.defId] : undefined;
    if (!inst || !def) return null;
    const equippedIn = slotHint ?? (owner ? EQUIP_SLOTS.find((x) => owner.equipment[x] === itemId) : undefined);
    const reasons: Reason[] = [];
    if (!def.slots?.length) reasons.push({ code: 'notEquippable' });
    else if (s.mode === 'combat') reasons.push({ code: 'inCombat' });
    if (owner && def.armor && !owner.proficiencies.armor.includes(def.armor.category))
      reasons.push({ code: 'notProficient' });
    if (owner && def.shield && !owner.proficiencies.armor.includes('shield')) reasons.push({ code: 'notProficient' });
    let compare: ItemVM['compare'];
    const slot = def.slots?.[0];
    if (owner && !equippedIn && slot && (def.armor || def.shield || def.modifiers?.some((m) => m.m === 'ac'))) {
      const probe = structuredClone(s);
      const who = probe.entities[owner.id];
      if (who) {
        who.equipment[slot] = itemId;
        compare = { slot, ac: queries.ac(probe, owner.id, content) - queries.ac(s, owner.id, content) };
      }
    }
    return {
      id: itemId,
      defId: def.id,
      name: { key: def.name },
      ...(def.icon ? { icon: def.icon } : {}),
      kind: def.kind,
      rarity: def.rarity ?? 'common',
      slots: [...(def.slots ?? [])],
      ...(equippedIn ? { equippedIn } : {}),
      ...(inst.charges !== undefined ? { charges: inst.charges } : {}),
      identified: inst.identified ?? true,
      weight: def.weightLb ?? 0,
      value: def.costCp ?? 0,
      canEquip: reasons.length === 0,
      reasons,
      ...(compare ? { compare } : {}),
      tooltip: { kind: 'item', id: itemId },
    };
  };

  const inventory = (id: EntityId, container?: ContainerRef): InventoryVM | null => {
    const s = S();
    const c = s.entities[id];
    if (!c) return null;
    const equipment = EQUIP_SLOTS.map((slot) => {
      const itemId = c.equipment[slot];
      const item = itemId ? itemVM(s, c, itemId, slot) : null;
      return { slot, ...(item ? { item } : {}) };
    });
    const bag = c.inventory.map((x) => itemVM(s, c, x)).filter((x): x is ItemVM => !!x);
    const weight = [...equipment.map((e) => e.item?.weight ?? 0), ...bag.map((b) => b.weight)].reduce(
      (a, b) => a + b,
      0,
    );
    let box: InventoryVM['container'];
    if (container && 'prop' in container) {
      const prop = deps.map.def.props.find((p) => p.id === container.prop);
      const st = { ...prop?.state, ...s.props[container.prop] };
      box = {
        ref: container,
        name: propName(container.prop),
        items: (st.locked ? [] : (st.lootIds ?? [])).map((x) => itemVM(s, c, x)).filter((x): x is ItemVM => !!x),
        locked: st.locked === true,
      };
    } else if (container && 'entity' in container) {
      const body = s.entities[container.entity];
      if (body) {
        const ids = [...Object.values(body.equipment), ...body.inventory].filter((x): x is string => !!x);
        box = {
          ref: container,
          name: toUi(body.name),
          items: ids.map((x) => itemVM(s, c, x)).filter((x): x is ItemVM => !!x),
          locked: false,
        };
      }
    }
    return {
      ownerId: id,
      name: toUi(c.name),
      equipment,
      bag,
      gold: s.party.gold !== undefined ? s.party.gold / 100 : Number(s.flags['party.gold'] ?? 0),
      weight: { carried: Math.round(weight * 10) / 10, capacity: queries.abilityScore(s, id, content, 'str') * 15 },
      ac: queries.ac(s, id, content),
      ...(box ? { container: box } : {}),
      party: s.party.members
        .map((m) => s.entities[m])
        .filter((m): m is Creature => !!m)
        .map((m) => ({ id: m.id, name: toUi(m.name), ...(m.portrait ? { portrait: m.portrait } : {}) })),
    };
  };

  // ─── Диалог, бросок, итоги ─────────────────────────────────────────────────

  const speakerOf = (s: GameState, speaker: string | undefined): DialogueVM['speaker'] => {
    if (!speaker || speaker === 'narrator') return undefined;
    const c = s.entities[speaker];
    return { entity: speaker, name: nameOf(s, speaker), ...(c?.portrait ? { portrait: c.portrait } : {}) };
  };

  const dialogue = (): DialogueVM | null => {
    const s = S();
    const dlg = s.dialogue;
    const def = dlg ? content.dialogues[dlg.dialogueId] : undefined;
    const node = dlg && def ? def.nodes[dlg.nodeId] : undefined;
    if (!dlg || !def || !node) return null;
    const history: DialogueVM['history'] = [];
    let started = false;
    for (const e of deps.history()) {
      if (e.t !== 'dialogue' || e.dialogueId !== dlg.dialogueId) continue;
      if (e.op === 'start') {
        started = true;
        history.length = 0;
      }
      const p = e.payload as { speaker?: string; text?: string } | undefined;
      if (started && e.op === 'line' && p?.text) {
        const sp = p.speaker && p.speaker !== 'narrator' ? nameOf(s, p.speaker) : undefined;
        history.push({ ...(sp ? { speaker: sp } : {}), text: { key: p.text } });
      }
    }
    const options =
      node.kind === 'choice'
        ? node.options
            .filter((o) => {
              const next = def.nodes[o.next];
              return (
                !s.scenarioId?.startsWith('stage0-echo-') ||
                next?.kind !== 'line' ||
                !next.speaker.startsWith('teamA_') ||
                canSpeak(s, next.speaker)
              );
            })
            .filter(
              (o) =>
                !o.if ||
                evaluateCondition(
                  o.if,
                  {
                    state: s,
                    content,
                    roles: { self: dlg.actor, target: dlg.npc },
                    lineOfSight: (a, b) => {
                      const x = s.entities[a],
                        y = s.entities[b];
                      return !!x && !!y && hasLineOfSight(deps.map, x.pos, y.pos);
                    },
                  },
                  'fast',
                ).ok,
            )
            .map((o) => {
              const next = def.nodes[o.next];
              let check: DialogueVM['options'][number]['check'];
              if (next?.kind === 'check') {
                const who = dialogueRoller(s, content, dlg.actor, next);
                const dc = dcOf(s, who, next.dc, content);
                const bonus = queries.checkBonus(s, who, content, next.ability, next.skill);
                const mode = rollModeFor(s, who, content, 'check', next.ability);
                check = {
                  who,
                  ability: next.ability,
                  ...(next.skill ? { skill: next.skill as Skill } : {}),
                  dc,
                  bonus,
                  chance: successChance(bonus + diceBonusAvg(s, who, content, 'check'), dc, mode),
                };
              }
              return { id: o.id, text: { key: o.text }, ...(check ? { check } : {}), enabled: true, reasons: [] };
            })
        : [];
    const speaker =
      node.kind === 'line'
        ? speakerOf(s, node.speaker)
        : node.kind === 'choice'
          ? speakerOf(s, node.speaker ?? dlg.npc)
          : speakerOf(s, dlg.npc);
    const line =
      node.kind === 'line' ? { key: node.text } : node.kind === 'choice' && node.text ? { key: node.text } : undefined;
    return {
      dialogueId: dlg.dialogueId,
      nodeId: dlg.nodeId,
      ...(speaker ? { speaker } : {}),
      actor: dlg.actor,
      ...(line ? { line } : {}),
      options,
      canContinue: node.kind === 'line' || (node.kind === 'check' && dlg.lastCheck?.nodeId === dlg.nodeId),
      history,
    };
  };

  const pendingRoll = (): RollVM | null => {
    const s = S();
    const last = s.dialogue?.lastCheck;
    if (!last) return null;
    const r = last.roll;
    const ability = r.ability ?? 'cha';
    const bonusFlat = r.mods.reduce((a, m) => a + (m.dice ? 0 : m.value), 0);
    const dc = r.target?.value ?? 10;
    const success = r.outcome === 'success' || r.outcome === 'critSuccess';
    const insp = s.entities[r.who]?.resources.heroicInspiration?.current ?? 0;
    const inspirationReasons: Reason[] = [];
    if (last.rerolled) inspirationReasons.push({ code: 'alreadyRerolled' });
    if (insp < 1) inspirationReasons.push({ code: 'noInspiration' });
    if (success) inspirationReasons.push({ code: 'alreadySucceeded' });
    return {
      id: r.id,
      kind: r.kind,
      who: r.who,
      whoName: nameOf(s, r.who),
      ...(r.ability ? { ability: r.ability } : {}),
      ...(r.skill ? { skill: r.skill as Skill } : {}),
      label: r.skill ? glossary(`skill.${r.skill as Skill}`) : glossary(`ability.${ability}`),
      dc,
      mode: r.mode,
      bonuses: r.mods.map((m) => ({ label: toUi(m.label), value: m.value, ...(m.dice ? { dice: m.dice } : {}) })),
      chance: successChance(bonusFlat, dc, r.mode),
      roll: r,
      success,
      canUseInspiration: inspirationReasons.length === 0,
      inspirationReasons,
      rerolled: last.rerolled,
      canContinue: true,
    };
  };

  const presentedSeq = () => deps.presentation.presentedSeq;
  const historyLength = () => deps.history().length;
  const cachedLog = memo(combatLog, presentedSeq, historyLength);
  const endScreen = (): EndScreenVM | null => {
    const s = S();
    if (s.mode !== 'ended') return null;
    const events = deps.history();
    const ended = [...events].reverse().find((e) => e.t === 'sceneEnded');
    const beta = localBeta(s);
    const result =
      s.flags['scene.outcome'] === 'draw'
        ? 'draw'
        : ended?.t === 'sceneEnded'
          ? ended.outcome
          : String(s.flags['scene.outcome'] ?? 'trialPassed');
    const outcome = s.scenarioId?.startsWith('battle-sim:') ? localOutcome(result, !!beta) : result;
    const gained = events.reduce((a, e) => a + (e.t === 'xp' ? e.amount : 0), 0);
    const ids = beta ?? s.party.members;
    const members = ids.map((m) => s.entities[m]).filter((m): m is Creature => !!m);
    const level = Math.max(...members.map(levelOf), 1);
    const sum = (pred: (e: GameEvent) => number) => events.reduce((a, e) => a + pred(e), 0);
    const party = new Set(ids);
    const partial = deps.partialStats?.();
    const decisiveHighlights = cachedLog()
      .flatMap(({ roll, decisiveBonus: summary }) =>
        roll && summary ? [{ rollId: roll.id, actorName: nameOf(s, roll.who), summary }] : [],
      )
      .sort(
        (a, b) =>
          b.summary.mods.length - a.summary.mods.length ||
          b.summary.target - b.summary.withoutTotal - (a.summary.target - a.summary.withoutTotal),
      )
      .slice(0, 3);
    const loot = events
      .filter(
        (e): e is Extract<GameEvent, { t: 'item' }> => e.t === 'item' && e.op === 'transferred' && party.has(e.who),
      )
      .map((e) => itemVM(s, s.entities[e.who], e.itemId))
      .filter((x): x is ItemVM => !!x);
    const notes: UiText[] = [];
    for (const [flag, value] of Object.entries(s.flags))
      if (value && content.loc.en[`ui.end.note.${flag}`]) notes.push({ key: `ui.end.note.${flag}` });
    return {
      outcome,
      bell: bellOf(s),
      ...(partial ? { partialStatsAfterLoad: true } : {}),
      ...(decisiveHighlights.length ? { decisiveHighlights } : {}),
      title: {
        key: s.scenarioId?.startsWith('battle-sim:') ? `ui.log.combatEnded.${outcome}` : `ui.end.${outcome}.title`,
      },
      xp: { gained, total: s.xp, nextLevelAt: nextLevelAt(level) },
      levelUps: members
        .map((m) => ({ m, to: levelUpTo(s, m) }))
        .filter((x): x is { m: Creature; to: number } => x.to !== undefined)
        .map(({ m, to }) => ({
          who: m.id,
          name: toUi(m.name),
          ...(m.portrait ? { portrait: m.portrait } : {}),
          level: to,
          choices:
            to % 4 === 0 || (to === 6 && m.classes.some((cl) => cl.classId === 'fighter'))
              ? (['asi', 'feat'] as const).slice()
              : [],
        })),
      stats: [
        {
          label: { key: 'ui.end.stat.rounds' },
          value: totalRounds(events, s.combat?.round ?? 0, partial?.loadedRound),
        },
        {
          label: { key: 'ui.end.stat.damageDealt' },
          value: sum((e) => (e.t === 'damage' && e.source && party.has(e.source) ? e.amount : 0)),
        },
        {
          label: { key: 'ui.end.stat.damageTaken' },
          value: sum((e) => (e.t === 'damage' && party.has(e.target) ? e.amount : 0)),
        },
        {
          label: { key: 'ui.end.stat.enemiesDefeated' },
          value: sum((e) => {
            if (e.t !== 'life' || e.state !== 'dead' || party.has(e.who)) return 0;
            const faction = deps.deathFaction?.(e.seq) ?? s.entities[e.who]?.faction;
            return faction === (beta ? 'party' : 'hostile') ? 1 : 0;
          }),
        },
        {
          label: { key: 'ui.end.stat.healed' },
          value: sum((e) => (e.t === 'healed' && party.has(e.target) ? e.amount : 0)),
        },
      ],
      loot,
      notes,
    };
  };

  const reactionPrompt: ViewModels['reactionPrompt'] = (prompt = S().pendingReaction) => {
    if (!prompt) return null;
    const { reaction } = prompt;
    const target = reaction === 'deflectRedirect' || reaction === 'energyRedirection';
    const effect = ['boonOfFate', 'cunningStrike', 'openHandTechnique'].includes(reaction);
    const entityName = (id: string): UiText => (S().entities[id] ? nameOf(S(), id) : { key: 'ui.option.target' });
    const label = (value: string): UiText => {
      switch (reaction) {
        case 'boonOfFate':
          return { text: value === 'add' ? '+2d4' : '−2d4' };
        case 'openHandTechnique':
          return { key: `ui.option.${value}` };
        case 'cunningStrike': {
          const name = content.actions[value]?.name ?? content.features[value]?.name ?? content.statuses[value]?.name;
          return {
            key: 'ui.option.strike',
            params: { name: { key: name ?? 'ui.option.effect' }, n: CUNNING_STRIKE_COSTS[value] ?? 1 },
          };
        }
        case 'deflectRedirect':
          return entityName(value);
        case 'energyRedirection': {
          const i = value.indexOf(':');
          const type = value.slice(0, i) as DamageType;
          return {
            key: 'ui.option.redirect',
            params: { type: glossary(`damage.${type}`), name: entityName(value.slice(i + 1)) },
          };
        }
        default:
          return { text: value };
      }
    };
    return {
      optionLabel:
        reaction === 'portent'
          ? { text: 'd20' }
          : { key: target ? 'ui.option.target' : effect ? 'ui.option.effect' : 'ui.option.slot' },
      options: (prompt.options ?? []).map((value) => ({ value, label: label(value) })),
    };
  };

  const cachedPortrait = memoById(portrait, selection, pending);
  const party = (): PartyVM => {
    const s = S();
    const active = s.combat?.turn.actorId;
    const beta = localBeta(s);
    return {
      members: (beta ?? s.party.members).map(cachedPortrait).filter((p): p is PortraitVM => !!p),
      leader: beta?.[0] ?? s.party.leader,
      groups: beta ? [beta] : s.party.groups.map((g) => [...g]),
      selection: [...(deps.input()?.selection ?? [])],
      ...(active && controllable(s.entities[active], deps.localPlayerId, s) ? { active } : {}),
    };
  };

  return {
    get aiHalted() {
      return deps.aiHalted?.();
    },
    party: memo(party, selection, pending),
    portrait: cachedPortrait,
    hotbar: memoById(hotbar, () => deps.input()?.mode),
    resources: memoById(resources),
    initiative: memo(
      initiative,
      pending,
      () => deps.input()?.inspected,
      () => deps.aiHalted?.(),
    ),
    combatLog: cachedLog,
    tooltip,
    hoverInfo: () => deps.hover(),
    defenses: memoById((id) => (S().entities[id] ? defenses(id) : [])),
    characterSheet: memoById(characterSheet),
    inventory,
    dialogue: memo(dialogue, historyLength),
    reactionPrompt,
    pendingRoll: memo(pendingRoll),
    endScreen: memo(endScreen, historyLength, presentedSeq),
  };
}

function avgDice(dice: string): number {
  const m = /^(\d+)d(\d+)$/.exec(dice);
  return m ? (Number(m[1]) * (Number(m[2]) + 1)) / 2 : 0;
}
