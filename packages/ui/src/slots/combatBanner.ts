/**
 * Центральные боевые уведомления (баннер поверх арены): объясняют игроку ключевые события боя
 * простым языком — доп. атаки и мультиатаки призывов, Всплеск действий, пересчёт броска от реакций
 * («Точный удар: 12 → 16 · Попадание!», «Щит: КД 11 → 16 · Промах!»), Контрзаклинание, потерю
 * концентрации, Защиту от смерти, Изгнание/Превращение и выбывание бойцов.
 *
 * Чистая логика без React: легко тестируется и не блокирует ввод (`pointer-events: none`).
 */
import type { GameSession, UiText } from '@luprodo/game';
import { summonIconFor } from '../art';
import type { ContentBundle, EntityId, GameEvent, GameState, RollBreakdown } from '../gameTypes';
import { roman } from '../i18n/useT';

export type CombatBannerTone = 'turn' | 'gold' | 'arcane' | 'good' | 'warn' | 'danger';

export interface CombatBannerItem {
  /** Уникальный ключ для React-анимации. */
  id: string;
  tone: CombatBannerTone;
  /** Главная строка (например: «Эйрен Лупродо · Точный удар»). */
  title: UiText;
  /** Пояснение (например: «Бросок 12 → 16 против КД 16 · Попадание!»). */
  subtitle?: UiText;
  description?: UiText;
  /** Портрет бойца (если есть). */
  portrait?: string;
  /** Иконка действия/заклинания (для бейджа). */
  icon?: string;
  /** Отображаемое имя бойца для fallback портрета. */
  actorName?: UiText;
  /** Длительность показа (мс). */
  durationMs: number;
  /** Приоритет внутри одного пакета событий. */
  priority: number;
}

export interface BannerTracker {
  /** Сколько атак совершил каждый боец с начала своего текущего хода. */
  attacksThisTurn: Map<EntityId, number>;
  /** Использовал ли боец Всплеск действий в текущий ход. */
  surgedThisTurn: Set<EntityId>;
  /** Последний снимок броска по `roll.id`, чтобы видеть точное изменение после реакции. */
  seenRolls: Map<string, RollBreakdown>;
  /** Имя последнего действия для контекста Контрзаклинания. */
  lastActionName: Map<EntityId, UiText>;
  /** Последний кастер заклинания для точной фильтрации спасброска при Контрзаклинании. */
  lastSpellActor: EntityId | null;
  /** Уже обработанные `seq` событий, чтобы `start` + `impact` одного пакета никогда не дублировали счётчики. */
  processedSeqs: Set<number>;
  /** `seq` событий `concentration:end`, вызванных добровольной заменой заклинания в том же пакете. */
  replacedConcEndSeqs: Set<number>;
}

const MAX_TRACKED_SEQS = 500;
const MAX_TRACKED_ROLLS = 500;
const MAX_REPLACED_CONC = 200;

function addBoundedSet<T>(set: Set<T>, value: T, limit: number): void {
  if (set.has(value)) return;
  set.add(value);
  while (set.size > limit) {
    const first = set.values().next().value;
    if (first === undefined) break;
    set.delete(first);
  }
}

function setBoundedMap<K, V>(map: Map<K, V>, key: K, value: V, limit: number): void {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > limit) {
    const first = map.keys().next().value;
    if (first === undefined) break;
    map.delete(first);
  }
}

const kebab = (id: string) => id.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

export function createBannerTracker(): BannerTracker {
  return {
    attacksThisTurn: new Map(),
    surgedThisTurn: new Set(),
    seenRolls: new Map(),
    lastActionName: new Map(),
    lastSpellActor: null,
    processedSeqs: new Set(),
    replacedConcEndSeqs: new Set(),
  };
}

export function resetBannerTracker(t: BannerTracker): void {
  t.attacksThisTurn.clear();
  t.surgedThisTurn.clear();
  t.seenRolls.clear();
  t.lastActionName.clear();
  t.lastSpellActor = null;
  t.processedSeqs.clear();
  t.replacedConcEndSeqs.clear();
}

const KEY_CLASS_ACTIONS = new Set([
  'rage',
  'wildShape',
  'flurryOfBlows',
  'secondWind',
  'layOnHands',
  'wholenessOfBody',
  'shadowStep',
  'sorceryIncarnate',
  'environmentalBurst',
  'divineSpark',
  'preserveLife',
  'turnUndead',
  'bardicInspiration',
  'mantleOfMajesty',
  'bastionOfLaw',
  'knowYourEnemy',
  'clairvoyantCombatant',
  'resonantToll',
  'innateSorcery',
  'steadyAim',
  'stepOfTheWind',
  'patientDefense',
  'tidesOfChaos',
  'feyStep',
  'radianceOfTheDawn',
  'starryForm',
  'summonPrimalBeast',
  'summonFamiliar',
  'trickstersTransposition',
  'beguilingMagic',
  'convertSlot',
  'createSlot',
  'divineSmite',
  'searingSmite',
  'staggeringSmite',
  'eldritchSmite',
  // L6–8 class & subclass actions
  'aspectOfTheWilds',
  'inspiringMovementStep',
  'naturalRecoveryCircle',
  'phantasmalBeast',
  'phantasmalFey',
  'psiPoweredLeap',
  'psionicSorcery',
  'seaPulse',
  'seaPulseWide',
  'wildResurgence',
  'wildResurgenceSlot',
  'tacticalShift',
  'withdrawStep',
  'summonTrainedBeast',
  'warBlessingShield',
  'warBlessingWeapon',
  // Level 13–14 powers, persistent spell actions and signature monster actions.
  'brutalStrike',
  'improvedBlessedStrikes',
  'naturesVeil',
  'psychicVeil',
  'versatileTrickster',
  'cunningStrikeDaze',
  'cunningStrikeObscure',
  'cunningStrikeKnockOut',
  'intimidatingPresence',
  'powerOfTheWilds',
  'travelAlongTheTree',
  'rageOfTheGods',
  'unbreakableMajesty',
  'battleMagic',
  'naturesSanctuary',
  'moveSanctuary',
  'oceanicGift',
  'grandCarillon',
  'carillonChime',
  'dragonWings',
  'revelationInFlesh',
  'tranceOfOrder',
  'createThrall',
  'overchannel',
  'illusoryReality',
  'bewitchingMagic',
  'detonateFireball',
  'strikeMordenkainenSword',
  'launchStar',
  'moveCelestial',
  'moveWhirlwind',
  'escapeWhirlwind',
  'lightningStrike',
  'tempestFlurry',
  'vampireCombo',
  'eyeRayVolley',
  'antimagicConeSweep',
  'frightfulPresence',
  'crimsonFireBreath',
  'crimsonRendCombo',
  'arcaneCharge',
  'bulwarkOfForce',
  'seraphFlurry',
  'searingBurst',
  'epicTeleport',
  'lichTouch',
  'disruptLife',
  'balorCombo',
  'eclipseFlurry',
  'eclipseWave',
]);

const DRAMATIC_STATUSES = new Set([
  'maze',
  'holyAura',
  'antimagicField',
  'powerWordStun',
  'wordHalt',
  'sunburst',
  'befuddlement',
  'mindBlank',
  'banished',
  'polymorph',
  'dominated',
  'confused',
  'resilientSphere',
  'phantasmalKiller',
  'waterySphereEngulfed',
  'worldTreeRooted',
  'gravitySuspended',
  'whirlwindCaught',
  'indigoRay',
  'violetRay',
  'eyeRayParalyzed',
  'cunningKnockOut',
  'hellPassage',
  'compelled',
  'stunned',
  'paralyzed',
]);

const DAMAGE_SHIELD_REACTIONS = new Set([
  'deflectAttacks',
  'stonesEndurance',
  'interception',
  'maneuverParry',
  'heavyArmorMaster',
  'shieldDeflect',
  'chainMasterResistance',
]);

const textOf = (v: string | { text: string }): UiText => (typeof v === 'string' ? { key: v } : v);

function entityInfo(state: Readonly<GameState>, id: EntityId | undefined) {
  const c = id ? state.entities[id] : undefined;
  if (!c) return undefined;
  const summonIcon = summonIconFor(c.templateId);
  const portrait = summonIcon ? undefined : c.portrait;
  return { c, name: textOf(c.name), ...(portrait ? { portrait } : {}), ...(summonIcon ? { summonIcon } : {}) };
}

function collectActorFeatures(state: Readonly<GameState>, who: EntityId, content: ContentBundle): Set<string> {
  const c = state.entities[who];
  const featSet = new Set<string>(c?.features ?? []);
  if (!c) return featSet;
  for (const cl of c.classes) {
    const cdef = content.classes[cl.classId];
    for (const lv of cdef?.levels ?? []) {
      if (lv.level > cl.level) continue;
      for (const g of lv.grants ?? []) {
        if ('feature' in g) featSet.add(g.feature);
      }
    }
    const sdef = cl.subclassId ? content.subclasses[cl.subclassId] : undefined;
    for (const lv of sdef?.levels ?? []) {
      if (lv.level > cl.level) continue;
      for (const g of lv.grants ?? []) {
        if ('feature' in g) featSet.add(g.feature);
      }
    }
  }
  return featSet;
}

function hasHasteStatus(state: Readonly<GameState>, who: EntityId): boolean {
  const c = state.entities[who];
  if (!c) return false;
  return c.statuses.some((s) => s.statusId === 'haste' || s.statusId === 'hasted');
}

function hasNickWeapon(state: Readonly<GameState>, who: EntityId, content: ContentBundle): boolean {
  const c = state.entities[who];
  if (!c?.equipment) return false;
  for (const itemId of [c.equipment.offHand, c.equipment.mainHand]) {
    if (!itemId) continue;
    const weapon = content.items[state.items[itemId]?.defId ?? itemId]?.weapon;
    if (
      weapon?.mastery === 'nick' &&
      weapon.kind &&
      (c.weaponMasteries ?? content.creatures[c.templateId]?.weaponMasteries ?? []).includes(weapon.kind)
    )
      return true;
  }
  return false;
}

function turnAttackKey(isSummonOrMonster: boolean, count: number): string {
  const many = count === 0 || count >= 5;
  if (isSummonOrMonster) return many ? 'ui.banner.turnMultiattackMany' : 'ui.banner.turnMultiattack';
  return many ? 'ui.banner.turnExtraAttackMany' : 'ui.banner.turnExtraAttack';
}

function reactionRollKind(
  rdef: ContentBundle['reactions'][string] | undefined,
  content: ContentBundle,
): 'ac' | 'roll' | null {
  if (!rdef) return null;
  let changesAc = false;
  let changesRoll = false;
  for (const e of rdef.do) {
    if (e.e === 'adjustRoll') changesRoll = true;
    if (e.e === 'applyStatus') {
      const st = content.statuses[e.status];
      if (st?.modifiers?.some((m) => m.m === 'ac')) changesAc = true;
    }
  }
  if (changesAc) return 'ac';
  if (changesRoll) return 'roll';
  return null;
}

function reactionEffectSubtitle(
  r: Extract<GameEvent, { t: 'reactionUsed' }>,
  events: readonly GameEvent[],
  content: ContentBundle,
): UiText {
  const reduction = content.reactions[r.reaction]?.do.find((e) => e.e === 'modifyWindow' && e.op === 'reduceDamage');
  // A configured reduction is a cap (Shield Deflect uses 1000), not the amount actually absorbed.
  if (reduction?.e === 'modifyWindow' && reduction.fromResource) {
    for (const ev of events) {
      if (ev.seq <= r.seq) continue;
      if (ev.t === 'reactionUsed' || ev.t === 'damage') break;
      if (ev.t === 'resource' && ev.who === r.who && ev.res === reduction.fromResource && ev.delta < 0)
        return { key: 'ui.banner.reactDamageReduced', params: { n: -ev.delta } };
    }
  }
  if (r.reaction === 'shieldDeflect') return { key: 'ui.banner.reactShieldAbsorb' };
  if (r.reaction === 'uncannyDodge') return { key: 'ui.banner.reactDamageHalved' };
  if (r.reaction === 'projectedWard') return { key: 'ui.banner.reactWardAbsorb' };
  if (r.reaction === 'personalField' || r.reaction === 'protectiveField') {
    return { key: 'ui.banner.reactFieldAbsorb' };
  }
  if (r.reaction.startsWith('bastionShield') || DAMAGE_SHIELD_REACTIONS.has(r.reaction)) {
    return { key: 'ui.banner.reactShieldAbsorb' };
  }
  if (r.reaction === 'hellishRebuke') {
    let dmg = 0;
    for (const ev of events) {
      if (ev.t === 'damage' && ev.seq > r.seq && ev.target !== r.who) dmg += ev.amount;
    }
    if (dmg > 0) return { key: 'ui.banner.reactDamageBack', params: { n: dmg } };
  }
  return { key: 'ui.banner.reactionTriggered' };
}

/** Оценка числа атак в одном действии «Атака» без прямого импорта `@luprodo/rules`. */
export function attacksPerActionEstimate(
  state: Readonly<GameState>,
  who: EntityId,
  content: ContentBundle,
): { count: number; isSummonOrMonster: boolean } {
  const c = state.entities[who];
  if (!c) return { count: 1, isSummonOrMonster: false };
  const tpl = content.creatures[c.templateId];
  const isSummonOrMonster = Boolean(c.summon || tpl?.kind === 'monster');

  if (c.summon?.slotLevel !== undefined && tpl?.summonScaling?.multiattackHalfSlotLevel) {
    return { count: Math.max(1, Math.floor(c.summon.slotLevel / 2)), isSummonOrMonster: true };
  }

  let extra = 0;
  const featSet = new Set<string>(c.features);
  for (const cl of c.classes) {
    const cdef = content.classes[cl.classId];
    for (const lv of cdef?.levels ?? []) {
      if (lv.level > cl.level) continue;
      for (const g of lv.grants ?? []) {
        if ('feature' in g) featSet.add(g.feature);
        if ('modifier' in g && g.modifier.m === 'resourceMax' && g.modifier.res === 'attack') {
          if (typeof g.modifier.add === 'number') extra += g.modifier.add;
        }
      }
    }
    const sdef = cl.subclassId ? content.subclasses[cl.subclassId] : undefined;
    for (const lv of sdef?.levels ?? []) {
      if (lv.level > cl.level) continue;
      for (const g of lv.grants ?? []) {
        if ('feature' in g) featSet.add(g.feature);
        if ('modifier' in g && g.modifier.m === 'resourceMax' && g.modifier.res === 'attack') {
          if (typeof g.modifier.add === 'number') extra += g.modifier.add;
        }
      }
    }
  }
  for (const fid of featSet) {
    const fdef = content.features[fid];
    for (const m of fdef?.modifiers ?? []) {
      if (m.m === 'resourceMax' && m.res === 'attack') {
        if (typeof m.add === 'number') extra += m.add;
        else if (fid === 'thirstingBlade' && featSet.has('pactOfTheBlade')) extra += 1;
        else if (fid === 'devouringBlade' && featSet.has('thirstingBlade') && featSet.has('pactOfTheBlade')) extra += 1;
      }
    }
  }
  for (const st of c.statuses) {
    const sdef = content.statuses[st.statusId];
    for (const m of sdef?.modifiers ?? []) {
      if (m.m === 'resourceMax' && m.res === 'attack' && typeof m.add === 'number') {
        extra += m.add;
      }
    }
  }
  if (extra > 0) return { count: 1 + extra, isSummonOrMonster };
  if (c.actions.includes('multiattack') || c.actions.includes('multiattackRanged')) {
    return { count: 2, isSummonOrMonster: true };
  }
  return { count: 1, isSummonOrMonster };
}

function isAttackPartAction(actionId: string, content: ContentBundle): boolean {
  const def = content.actions[actionId];
  if (def?.economy !== 'action') return false;
  if (
    def.resolution.kind === 'save' &&
    (def.id === 'unarmedStrike' || def.extends === 'unarmedStrike' || def.id === 'grapple' || def.id === 'shove')
  ) {
    return true;
  }
  if (def.spell || def.tags.includes('spell') || !def.tags.includes('attack')) return false;
  if (def.resolution.kind !== 'attack') return false;
  const k = def.resolution.attack;
  return k === 'meleeWeapon' || k === 'rangedWeapon' || k === 'unarmed' || k === 'meleeSpell' || k === 'rangedSpell';
}

function outcomeBadgeKey(roll: RollBreakdown): string {
  return roll.kind === 'attack' ? `ui.combatLog.attack.${roll.outcome}` : `ui.combatLog.outcome.${roll.outcome}`;
}

export type BannerPhase = 'start' | 'impact';

/**
 * Извлекает одно главное понятное уведомление из пакета событий подачи.
 * При `phase === 'start'` обрабатывает объявления действий, смену хода, реакции и броски;
 * при `phase === 'impact'` — последствия попадания (Защита от смерти, срыв концентрации,
 * критические статусы, падение бойца), чтобы не спойлерить исход до прилёта снаряда.
 * Каждое `e.seq` учитывается в `tracker.processedSeqs` ровно один раз.
 */
export function extractCombatBanners(
  events: readonly GameEvent[],
  state: Readonly<GameState>,
  content: ContentBundle,
  tracker: BannerTracker,
  phase?: BannerPhase,
): CombatBannerItem[] {
  const out: CombatBannerItem[] = [];
  const inCombat = state.mode === 'combat' || events.some((e) => e.t === 'combatStarted' || e.t === 'combatEnded');
  if (!inCombat) return out;

  const doStart = phase !== 'impact';
  const doImpact = phase !== 'start';

  // Сначала обновляем трекер и собираем события для корреляции (например, reactionUsed + adjusted roll).
  const reactions: Extract<GameEvent, { t: 'reactionUsed' }>[] = [];
  const adjustedRolls: { prev: RollBreakdown; cur: RollBreakdown; seq: number }[] = [];
  const freshRolls: { roll: RollBreakdown; seq: number }[] = [];
  const declaredActions: Extract<GameEvent, { t: 'actionDeclared' }>[] = [];
  const startedTurns: Extract<GameEvent, { t: 'turnStarted' }>[] = [];

  if (doStart) {
    const concStartsByActor = new Map<EntityId, { seq: number; actionId: string }[]>();
    for (const e of events) {
      if (e.t === 'concentration' && e.op === 'start') {
        const arr = concStartsByActor.get(e.who) ?? [];
        arr.push({ seq: e.seq, actionId: e.actionId });
        concStartsByActor.set(e.who, arr);
      }
    }
    if (concStartsByActor.size > 0) {
      for (const e of events) {
        if (e.t !== 'concentration' || e.op !== 'end') continue;
        const starts = concStartsByActor.get(e.who);
        if (starts?.some((s) => e.seq < s.seq && e.actionId !== s.actionId)) {
          addBoundedSet(tracker.replacedConcEndSeqs, e.seq, MAX_REPLACED_CONC);
        }
      }
    }

    for (const e of events) {
      if (
        e.t !== 'legendaryAction' &&
        e.t !== 'resource' &&
        e.t !== 'turnStarted' &&
        e.t !== 'actionDeclared' &&
        e.t !== 'reactionUsed' &&
        e.t !== 'roll'
      ) {
        continue;
      }
      if (tracker.processedSeqs.has(e.seq)) continue;
      addBoundedSet(tracker.processedSeqs, e.seq, MAX_TRACKED_SEQS);
      if (e.t === 'legendaryAction') {
        const info = entityInfo(state, e.who),
          act = content.actions[e.actionId],
          pool = content.resources.legendaryActions;
        const left = state.entities[e.who]?.resources.legendaryActions;
        if (info && act && pool)
          out.push({
            id: `banner:legendary:${e.seq}`,
            tone: 'gold',
            icon: act.icon ?? 'legendary-actions',
            description: { key: act.description },
            title: { key: 'ui.banner.actorAction', params: { who: info.name, action: { key: act.name } } },
            subtitle: left
              ? {
                  key: 'ui.banner.legendaryCost',
                  params: { name: { key: pool.name }, cost: e.cost, current: left.current, max: left.max },
                }
              : { key: pool.name },
            ...(info.portrait ? { portrait: info.portrait } : {}),
            actorName: info.name,
            durationMs: 2400,
            priority: 98,
          });
      }
      if (e.t === 'resource' && e.delta < 0 && (e.res === 'legendaryResistance' || e.res === 'indomitable')) {
        const info = entityInfo(state, e.who);
        const resource = content.resources[e.res];
        const left = state.entities[e.who]?.resources[e.res];
        if (info && resource)
          out.push({
            id: `banner:save:${e.seq}`,
            tone: 'gold',
            icon: kebab(e.res),
            title: {
              key: 'ui.banner.actorAction',
              params: {
                who: info.name,
                action: left
                  ? {
                      key: 'ui.banner.pool',
                      params: { name: { key: resource.name }, current: left.current, max: left.max },
                    }
                  : { key: resource.name },
              },
            },
            subtitle: { key: `ui.banner.${e.res}` },
            ...(info.portrait ? { portrait: info.portrait } : {}),
            actorName: info.name,
            durationMs: 2600,
            priority: 99,
          });
      }
      if (e.t === 'turnStarted') {
        tracker.attacksThisTurn.set(e.actor, 0);
        tracker.surgedThisTurn.delete(e.actor);
        startedTurns.push(e);
      } else if (e.t === 'actionDeclared') {
        declaredActions.push(e);
      } else if (e.t === 'reactionUsed') {
        reactions.push(e);
      } else if (e.t === 'roll') {
        const prev = tracker.seenRolls.get(e.roll.id);
        if (prev) {
          if (
            prev.total !== e.roll.total ||
            prev.outcome !== e.roll.outcome ||
            prev.target?.value !== e.roll.target?.value
          ) {
            adjustedRolls.push({ prev, cur: e.roll, seq: e.seq });
          }
        } else {
          freshRolls.push({ roll: e.roll, seq: e.seq });
        }
        setBoundedMap(tracker.seenRolls, e.roll.id, e.roll, MAX_TRACKED_ROLLS);
      }
    }
  }

  // 1. Реакции (и особенно те, что изменили итог броска или прервали заклинание!) — наивысший приоритет.
  const reactionBanners: CombatBannerItem[] = [];
  for (const r of reactions) {
    const info = entityInfo(state, r.who);
    if (!info) continue;
    const rdef = content.reactions[r.reaction];
    const rName: UiText = { key: rdef?.name ?? r.reaction };
    const reactIcon = kebab(r.reaction === 'shield' ? 'shieldSpell' : r.reaction);
    const media = info.portrait ? { portrait: info.portrait } : info.summonIcon ? { icon: info.summonIcon } : {};
    const rollKind = reactionRollKind(rdef, content);

    if (r.reaction === 'counterspell') {
      const priorSpell = [...declaredActions].reverse().find((a) => a.seq < r.seq && content.actions[a.action]?.spell);
      const casterId = priorSpell?.actor ?? tracker.lastSpellActor ?? undefined;
      const saveRoll = freshRolls.find(
        (x) => x.roll.kind === 'save' && x.seq > r.seq && (!casterId || x.roll.who === casterId),
      );
      const finalSave = saveRoll && (tracker.seenRolls.get(saveRoll.roll.id) ?? saveRoll.roll);
      const interrupted = finalSave?.outcome === 'failure' || finalSave?.outcome === 'critFailure';
      const declaredName = priorSpell && content.actions[priorSpell.action]?.name;
      const spellName = declaredName
        ? { key: declaredName }
        : casterId
          ? tracker.lastActionName.get(casterId)
          : undefined;
      const subtitle: UiText = !saveRoll
        ? { key: 'ui.banner.reactionTriggered' }
        : spellName
          ? {
              key: interrupted ? 'ui.banner.counterInterruptedSpell' : 'ui.banner.counterResistedSpell',
              params: { action: spellName },
            }
          : { key: interrupted ? 'ui.banner.counterInterrupted' : 'ui.banner.counterResisted' };
      reactionBanners.push({
        id: `banner:react:${r.seq}`,
        tone: interrupted ? 'arcane' : 'warn',
        title: { key: 'ui.banner.actorAction', params: { who: info.name, action: rName } },
        subtitle,
        ...media,
        icon: 'counterspell',
        actorName: info.name,
        durationMs: 2800,
        priority: 96,
      });
      continue;
    }

    const adj =
      rollKind === null
        ? undefined
        : (adjustedRolls.find((x) => {
            if (x.seq <= r.seq) return false;
            if (rollKind === 'ac') return x.cur.target?.value !== x.prev.target?.value;
            return x.cur.total !== x.prev.total;
          }) ??
          adjustedRolls.find((x) => x.seq > r.seq) ??
          adjustedRolls[0]);

    if (adj) {
      const { prev, cur } = adj;
      const hitGood = cur.outcome === 'success' || cur.outcome === 'critSuccess';
      const outcomeText: UiText = { key: outcomeBadgeKey(cur) };
      const totalChanged = prev.total !== cur.total;
      const targetChanged = Boolean(cur.target && prev.target && prev.target.value !== cur.target.value);
      let subtitle: UiText;
      if (totalChanged && targetChanged && cur.target && prev.target) {
        subtitle = {
          key: 'ui.banner.rollBothShift',
          params: {
            from: prev.total,
            to: cur.total,
            acFrom: prev.target.value,
            acTo: cur.target.value,
            outcome: outcomeText,
          },
        };
      } else if (targetChanged && cur.target && prev.target) {
        subtitle = {
          key: 'ui.banner.rollAcShift',
          params: {
            from: prev.target.value,
            to: cur.target.value,
            total: cur.total,
            outcome: outcomeText,
          },
        };
      } else if (cur.target) {
        subtitle = {
          key: 'ui.banner.rollShiftVs',
          params: {
            from: prev.total,
            to: cur.total,
            vs: { key: `ui.combatLog.vs.${cur.target.kind}`, params: { n: cur.target.value } },
            outcome: outcomeText,
          },
        };
      } else {
        subtitle = {
          key: 'ui.banner.rollShift',
          params: { from: prev.total, to: cur.total, outcome: outcomeText },
        };
      }
      const helpfulForReactor = cur.who === r.who ? hitGood : !hitGood;
      reactionBanners.push({
        id: `banner:react:${r.seq}`,
        tone: helpfulForReactor ? 'good' : 'warn',
        title: { key: 'ui.banner.actorAction', params: { who: info.name, action: rName } },
        subtitle,
        ...media,
        icon: reactIcon,
        actorName: info.name,
        durationMs: 2800,
        priority: 95,
      });
      continue;
    }

    reactionBanners.push({
      id: `banner:react:${r.seq}`,
      tone: 'gold',
      title: { key: 'ui.banner.actorAction', params: { who: info.name, action: rName } },
      subtitle: reactionEffectSubtitle(r, events, content),
      ...media,
      icon: reactIcon,
      actorName: info.name,
      durationMs: 2300,
      priority: 88,
    });
  }
  out.push(...reactionBanners);

  // 2. Действия (Всплеск действий, доп. атаки 2/2 и мультиатака, заклинания, ключевые классовые умения).
  for (const e of declaredActions) {
    const info = entityInfo(state, e.actor);
    const def = content.actions[e.action];
    if (!info || !def) continue;
    const actionName: UiText = { key: def.name };
    const media = info.portrait ? { portrait: info.portrait } : info.summonIcon ? { icon: info.summonIcon } : {};
    tracker.lastActionName.set(e.actor, actionName);
    if (def.spell) tracker.lastSpellActor = e.actor;

    if (e.action === 'actionSurge') {
      tracker.surgedThisTurn.add(e.actor);
      out.push({
        id: `banner:surge:${e.seq}`,
        tone: 'gold',
        title: { key: 'ui.banner.actorAction', params: { who: info.name, action: actionName } },
        subtitle: { key: 'ui.banner.actionSurge' },
        ...media,
        ...(def.icon ? { icon: def.icon } : {}),
        actorName: info.name,
        durationMs: 2700,
        priority: 92,
      });
      continue;
    }

    const actorFeats = collectActorFeatures(state, e.actor, content);
    const isCantripExtraAttack =
      def.spell?.level === 0 &&
      def.economy === 'action' &&
      (def.resolution.kind === 'attack' || def.resolution.kind === 'save') &&
      (actorFeats.has('cantripExtraAttack') || actorFeats.has('valorExtraAttack') || actorFeats.has('warMagic'));
    const isNickOffhand = e.action === 'offhandAttack' && hasNickWeapon(state, e.actor, content);

    if (isAttackPartAction(e.action, content) || isCantripExtraAttack || isNickOffhand) {
      const nextCount = (tracker.attacksThisTurn.get(e.actor) ?? 0) + 1;
      tracker.attacksThisTurn.set(e.actor, nextCount);
      const { count: perAction, isSummonOrMonster } = attacksPerActionEstimate(state, e.actor, content);
      const surged = tracker.surgedThisTurn.has(e.actor);
      const hasted = hasHasteStatus(state, e.actor);
      if (nextCount >= 2 || perAction >= 2 || isCantripExtraAttack || isNickOffhand) {
        let subtitle: UiText;
        if (isNickOffhand) {
          subtitle = { key: 'ui.banner.attackNick', params: { n: nextCount } };
        } else if (surged && nextCount > perAction) {
          subtitle = { key: 'ui.banner.attackSurge', params: { n: nextCount } };
        } else if (hasted && nextCount > perAction) {
          subtitle = { key: 'ui.banner.attackHaste', params: { n: nextCount } };
        } else if (isCantripExtraAttack && perAction >= 2) {
          subtitle = {
            key: 'ui.banner.attackCantrip',
            params: { n: Math.min(nextCount, perAction), total: perAction },
          };
        } else if (perAction >= 2) {
          subtitle = {
            key: isSummonOrMonster ? 'ui.banner.multiattackStep' : 'ui.banner.extraAttackStep',
            params: { n: Math.min(nextCount, perAction), total: perAction },
          };
        } else {
          subtitle = { key: 'ui.banner.attackStep', params: { n: nextCount } };
        }
        // Показываем баннер со 2-й атаки (или 1-й, если это мультиатака призыва/босса — сразу ясно, что их 2!).
        if (nextCount >= 2 || isSummonOrMonster || isCantripExtraAttack || isNickOffhand) {
          out.push({
            id: `banner:atk:${e.seq}`,
            tone: surged || hasted ? 'gold' : isCantripExtraAttack ? 'arcane' : 'turn',
            title: { key: 'ui.banner.actorAction', params: { who: info.name, action: actionName } },
            subtitle,
            ...media,
            ...(def.icon ? { icon: def.icon } : {}),
            actorName: info.name,
            durationMs: 2250,
            priority: nextCount >= 2 ? 78 : 62,
          });
        }
      }
      continue;
    }

    if (def.spell && def.spell.level >= 1) {
      const slotLv = e.slotLevel ?? def.spell.level;
      const arcanum =
        (slotLv === 6 || slotLv === 7 || slotLv === 8 || slotLv === 9) &&
        state.entities[e.actor]?.mysticArcanum?.[slotLv] === e.action
          ? content.resources[`mysticArcanum${slotLv}`]
          : undefined;
      out.push({
        id: `banner:spell:${e.seq}`,
        tone: 'arcane',
        title: { key: 'ui.banner.actorAction', params: { who: info.name, action: actionName } },
        subtitle: arcanum
          ? {
              key: def.spell.concentration ? 'ui.banner.arcanumConc' : 'ui.banner.arcanum',
              params: { name: { key: arcanum.name } },
            }
          : {
              key: def.spell.concentration ? 'ui.banner.spellConc' : 'ui.banner.spell',
              params: { level: roman(slotLv) },
            },
        ...media,
        ...(def.icon ? { icon: def.icon } : {}),
        actorName: info.name,
        durationMs: 2500,
        priority: 80,
      });
      continue;
    }

    if (KEY_CLASS_ACTIONS.has(e.action)) {
      const targetId = e.targets.entities?.[0];
      const targetInfo = targetId && targetId !== e.actor ? entityInfo(state, targetId) : undefined;
      out.push({
        id: `banner:ability:${e.seq}`,
        tone: 'gold',
        title: { key: 'ui.banner.actorAction', params: { who: info.name, action: actionName } },
        ...(targetInfo ? { subtitle: { key: 'ui.banner.target', params: { target: targetInfo.name } } } : {}),
        ...media,
        ...(def.icon ? { icon: def.icon } : {}),
        actorName: info.name,
        durationMs: 2300,
        priority: 74,
      });
    }
  }

  // 3. Особые переломные события (при impact): Защита от смерти, потеря концентрации, Изгнание/Превращение, падение бойца.
  if (doImpact) {
    for (const e of events) {
      if (e.t !== 'statusRemoved' && e.t !== 'concentration' && e.t !== 'statusApplied' && e.t !== 'life') {
        continue;
      }
      if (tracker.processedSeqs.has(e.seq)) continue;
      addBoundedSet(tracker.processedSeqs, e.seq, MAX_TRACKED_SEQS);
      if (e.t === 'statusRemoved' && e.statusId === 'deathWard') {
        if (e.reason === 'dispelled' || e.reason === 'expired') continue;
        const info = entityInfo(state, e.target);
        const media = info?.portrait ? { portrait: info.portrait } : info?.summonIcon ? { icon: info.summonIcon } : {};
        const hadDamageInBatch = events.some((ev) => ev.t === 'damage' && ev.target === e.target);
        if (
          info &&
          (e.reason === 'triggered' || (info.c.life.state === 'alive' && info.c.hp.current === 1) || hadDamageInBatch)
        ) {
          out.push({
            id: `banner:dw:${e.seq}`,
            tone: 'good',
            title: { key: 'ui.banner.deathWard', params: { who: info.name } },
            subtitle: { key: 'ui.banner.deathWardSub' },
            ...media,
            icon: 'death-ward',
            actorName: info.name,
            durationMs: 2900,
            priority: 94,
          });
        }
      } else if (e.t === 'concentration' && e.op === 'end' && !tracker.replacedConcEndSeqs.has(e.seq)) {
        const info = entityInfo(state, e.who);
        if (info) {
          const media = info.portrait ? { portrait: info.portrait } : info.summonIcon ? { icon: info.summonIcon } : {};
          const spellName: UiText = { key: content.actions[e.actionId]?.name ?? e.actionId };
          out.push({
            id: `banner:conc:${e.seq}`,
            tone: 'warn',
            title: { key: 'ui.banner.concLost', params: { who: info.name } },
            subtitle: { key: 'ui.banner.concLostSub', params: { action: spellName } },
            ...media,
            actorName: info.name,
            durationMs: 2500,
            priority: 72,
          });
        }
      } else if (e.t === 'statusApplied' && DRAMATIC_STATUSES.has(e.statusId)) {
        const info = entityInfo(state, e.target);
        const sdef = content.statuses[e.statusId];
        if (info && sdef) {
          const media = info.portrait ? { portrait: info.portrait } : info.summonIcon ? { icon: info.summonIcon } : {};
          out.push({
            id: `banner:st:${e.seq}`,
            tone: 'arcane',
            title: { key: 'ui.banner.actorAction', params: { who: info.name, action: { key: sdef.name } } },
            subtitle: { key: `ui.banner.status.${e.statusId}` },
            ...media,
            ...(sdef.icon ? { icon: sdef.icon } : {}),
            actorName: info.name,
            durationMs: 2600,
            priority: 82,
          });
        }
      } else if (e.t === 'life' && (e.state === 'downed' || e.state === 'dead')) {
        const info = entityInfo(state, e.who);
        if (info) {
          const media = info.portrait ? { portrait: info.portrait } : info.summonIcon ? { icon: info.summonIcon } : {};
          out.push({
            id: `banner:life:${e.seq}`,
            tone: 'danger',
            title: { key: `ui.log.life.${e.state}`, params: { who: info.name } },
            ...media,
            actorName: info.name,
            durationMs: 2400,
            priority: 76,
          });
        }
      }
    }
  }

  // 4. Начало хода: показываем только если в пакете нет более важного события (и подсвечиваем мультиатаку/доп. атаку!).
  if (out.length === 0) {
    for (const e of startedTurns) {
      const info = entityInfo(state, e.actor);
      if (!info) continue;
      const media = info.portrait ? { portrait: info.portrait } : info.summonIcon ? { icon: info.summonIcon } : {};
      const { count, isSummonOrMonster } = attacksPerActionEstimate(state, e.actor, content);
      out.push({
        id: `banner:turn:${e.seq}`,
        tone: 'turn',
        title: { key: 'ui.log.turn', params: { who: info.name } },
        ...(count >= 2
          ? {
              subtitle: {
                key: turnAttackKey(isSummonOrMonster, count),
                params: { n: count },
              },
            }
          : {}),
        ...media,
        actorName: info.name,
        durationMs: count >= 2 ? 2300 : 1700,
        priority: 40,
      });
    }
  }

  // Если в одном пакете сработало 2 реакции, возвращаем обе для короткого последовательного показа через очередь.
  if (reactionBanners.length >= 2) {
    return reactionBanners.slice(0, 2);
  }
  if (out.length <= 1) return out;
  out.sort((a, b) => b.priority - a.priority);
  return [out[0] as CombatBannerItem];
}

export class CombatBannerDirector {
  private current: CombatBannerItem | null = null;
  private queue: CombatBannerItem[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private paused = false;
  private shownAt = 0;
  private remainingMs = 0;
  private readonly listeners = new Set<() => void>();
  private readonly seenIds = new Set<string>();
  readonly tracker = createBannerTracker();

  get = (): CombatBannerItem | null => this.current;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private emit() {
    for (const fn of this.listeners) fn();
  }

  private scheduleHide(ms: number) {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.remainingMs = Math.max(0, ms);
    if (this.paused) return;
    this.shownAt = Date.now();
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.remainingMs = 0;
      const next = this.queue.shift() ?? null;
      if (next) {
        this.current = next;
        this.emit();
        this.scheduleHide(next.durationMs);
      } else {
        this.current = null;
        this.emit();
      }
    }, this.remainingMs);
  }

  setPaused(paused: boolean) {
    if (this.paused === paused) return;
    this.paused = paused;
    if (!this.current) return;
    if (paused) {
      if (this.timer !== undefined) {
        clearTimeout(this.timer);
        this.timer = undefined;
        this.remainingMs = Math.max(0, this.remainingMs - (Date.now() - this.shownAt));
      }
    } else if (this.remainingMs > 0) {
      this.scheduleHide(this.remainingMs);
    }
  }

  private recordSeen(id: string): boolean {
    if (this.seenIds.has(id)) return false;
    addBoundedSet(this.seenIds, id, 400);
    return true;
  }

  show(item: CombatBannerItem) {
    this.enqueue([item]);
  }

  enqueue(items: readonly CombatBannerItem[]) {
    const fresh = items.filter((it) => this.recordSeen(it.id));
    if (fresh.length === 0) return;
    // Keep an active cast through impact; never let fast AI turns build an unbounded backlog.
    const first = this.current ? undefined : fresh.shift();
    this.queue = [...this.queue, ...fresh.map((it) => ({ ...it, durationMs: Math.min(it.durationMs, 1900) }))].slice(
      -3,
    );
    if (!first) return;
    this.current = first;
    this.emit();
    this.scheduleHide(first.durationMs);
  }

  reset() {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    this.current = null;
    this.queue = [];
    this.remainingMs = 0;
    this.seenIds.clear();
    resetBannerTracker(this.tracker);
    this.emit();
  }

  dispose() {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    this.current = null;
    this.queue = [];
    this.remainingMs = 0;
    this.listeners.clear();
  }

  bind(
    session: Pick<GameSession, 'getState' | 'subscribe' | 'content'> & {
      presentation: Pick<GameSession['presentation'], 'subscribe'>;
    },
  ): () => void {
    const init = session.getState();
    let lastSeq = init.seq;
    let lastMapId = init.mapId;
    let lastScenarioId = init.scenarioId;
    const offPres = session.presentation.subscribe((progress) => {
      if (progress.phase !== 'start' && progress.phase !== 'impact') return;
      const items = extractCombatBanners(
        progress.events,
        session.getState(),
        session.content,
        this.tracker,
        progress.phase,
      );
      if (items.length > 1) this.enqueue(items);
      else if (items[0]) this.show(items[0]);
    });
    const offState = session.subscribe((state) => {
      const seqDropped = state.seq < lastSeq;
      const mapChanged = state.mapId !== lastMapId || state.scenarioId !== lastScenarioId;
      lastSeq = state.seq;
      lastMapId = state.mapId;
      lastScenarioId = state.scenarioId;
      if (seqDropped || mapChanged || state.mode !== 'combat') {
        if (this.current || this.queue.length > 0 || seqDropped || mapChanged) this.reset();
      }
    });
    return () => {
      offPres();
      offState();
    };
  }
}
