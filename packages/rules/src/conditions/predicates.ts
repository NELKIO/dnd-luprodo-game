/**
 * Предикаты условий (документ 11 §4): вычисление и коды причин отказа (`rules.reason.<code>`).
 *
 * Соглашения:
 * - Субъект не привязан в `roles` или существа нет — результат «неизвестно» (`noSubject`): условие не выполняется
 *   ни прямо, ни под `not` (модификатор, который нельзя проверить, не действует).
 * - Предикаты события (`attack`, `outcome`, `rollHad`, `damageType`, `action`) без `ctx.event` — тоже «неизвестно»
 *   (`noEvent`); если событие есть, а нужного поля нет — просто ложь (сохранение — не атака).
 * - Дистанция между существами — от края до края следов (`spatial/footprint`), в метрах, граница включительна;
 *   так же считаются `allyAdjacentTo` и дальность слепого/истинного зрения в `canSee`. `inHazard` истинен,
 *   если след существа задевает круг поверхности.
 * - Модификаторы внутри предикатов (`hasTag`, `canSee`, `canReact`) берутся без `when`
 *   (`collectModifiers({ unconditionalOnly })`), чтобы условие о себе не зациклилось.
 */

import { suppressed } from '../combat/antimagic';
import { touchesHazard } from '../combat/hazards';
import { toMeters } from '../math/abilities';
import { evaluateValue } from '../math/values';
import { collectModifiers, hasDirectTag } from '../modifiers/collect';
import { equippedItem, equippedItems, featuresOf, templateOf } from '../queries/creature';
import { creatureDistance } from '../spatial/footprint';
import { hazardObscures, wallBlocks } from '../spatial/walls';
import type { ContentBundle, Modifier, Predicate, Reason, WeaponInfo } from '../types/content';
import type { Distance, EntityId, Size, Subject, Vec3, WeaponFilter } from '../types/core';
import type { Creature, EquipSlot, GameState, HazardInstance } from '../types/state';
import type { EvalContext } from './evaluate';

/** Допуск сравнения дистанций (м). */
const EPS = 1e-6;

export const SIZE_ORDER: readonly Size[] = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'];

/** Результат предиката: значение или «неизвестно» с причиной. */
export type PredicateValue = { value: boolean } | { unknown: Reason };

// ─── Помощники (экспортируются для статусов и эффектов) ─────────────────────

/** Активные статусы существа: свои экземпляры + замыкание по `implies` (Paralyzed → incapacitated). */
export function activeStatusIds(c: Creature, content: ContentBundle, state?: GameState): Set<string> {
  const out = new Set<string>();
  const visit = (id: string) => {
    if (out.has(id)) return;
    out.add(id);
    for (const implied of content.statuses[id]?.implies ?? []) visit(implied);
  };
  for (const inst of c.statuses) if (!state || !suppressed(state, c, inst, content)) visit(inst.statusId);
  return out;
}

/** Есть ли у существа активный статус `id` или статус из группы `{ group }`. */
export function hasActiveStatus(
  c: Creature,
  content: ContentBundle,
  status: string | { group: string },
  state?: GameState,
): boolean {
  const active = activeStatusIds(c, content, state);
  if (typeof status === 'string') return active.has(status);
  for (const id of active) if (content.statuses[id]?.groups?.includes(status.group)) return true;
  return false;
}

export function charmedBy(c: Creature, source: EntityId, content: ContentBundle, state?: GameState): boolean {
  return c.statuses.some(
    (s) =>
      s.sourceId === source &&
      (!state || !suppressed(state, c, s, content)) &&
      (s.statusId === 'charmed' || content.statuses[s.statusId]?.implies?.includes('charmed')),
  );
}

export type Relation = 'self' | 'ally' | 'enemy' | 'neutral';

/** Отношение `b` к `a`: та же фракция — союзник, нейтральная сторона — нейтрал, иначе враг. */
export function relationOf(a: Creature, b: Creature): Relation {
  if (a.id === b.id) return 'self';
  if (a.faction === b.faction) return 'ally';
  if (a.faction === 'neutral' || b.faction === 'neutral') return 'neutral';
  return 'enemy';
}

function weaponMatches(w: WeaponInfo, f: WeaponFilter): boolean {
  return (
    (f.category === undefined || f.category.includes(w.category)) &&
    (f.range === undefined || f.range === w.range) &&
    (f.properties === undefined || f.properties.every((p) => w.properties.includes(p))) &&
    (f.kinds === undefined || f.kinds.includes(w.kind))
  );
}

function segmentsIntersect2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number,
): boolean {
  const cross = (ux: number, uz: number, vx: number, vz: number) => ux * vz - uz * vx;
  const rX = bx - ax,
    rZ = bz - az;
  const sX = dx - cx,
    sZ = dz - cz;
  const denom = cross(rX, rZ, sX, sZ);
  if (Math.abs(denom) <= EPS) return false;
  const t = cross(cx - ax, cz - az, sX, sZ) / denom;
  const u = cross(cx - ax, cz - az, rX, rZ) / denom;
  return t >= -EPS && t <= 1 + EPS && u >= -EPS && u <= 1 + EPS;
}

const MAGICAL_DARKNESS_HAZARDS = new Set(['darkness', 'shadowDarkness', 'voidHunger', 'hungerOfHadar']);

export function isMagicalDarknessHazard(hazardId: string, content: ContentBundle): boolean {
  return content.hazards[hazardId]?.magicalDarkness === true || MAGICAL_DARKNESS_HAZARDS.has(hazardId);
}

/** Shadow Arts is a property of this cast, not a feature that pierces every Darkness. */
export function seesOwnShadow(c: Creature, h: HazardInstance): boolean {
  return (
    h.ownerId === c.id && (h.hazard === 'shadowDarkness' || (h.hazard === 'darkness' && h.ownerShadowSight === true))
  );
}

/** Legacy packs apply the same penalty both directly from the volume and via a status.
 * Give both a sight condition in the runtime view, without changing the catalog or stealth. */
export function withShadowSight(content: ContentBundle): ContentBundle {
  const zone = content.hazards.darkness;
  const status = content.statuses.darknessObscured;
  if (!zone || !content.actions.shadowDarkness) return content;
  const adapt = (m: Modifier): Modifier => {
    if (m.m !== 'rollMode' || m.mode !== 'disadvantage' || m.on.roll !== 'attack' || m.on.side !== 'by') return m;
    if (m.when && (!('p' in m.when) || m.when.p !== 'inHazard' || m.when.hazard !== 'darkness' || m.when.sightOnly))
      return m;
    return { ...m, when: { p: 'inHazard', who: 'self', hazard: 'darkness', sightOnly: true } };
  };
  const view = <T extends { modifiers?: Modifier[] }>(def: T): T => {
    const mods = def.modifiers;
    if (!mods) return def;
    const modifiers = mods.map(adapt);
    return modifiers.some((m, i) => m !== mods[i]) ? { ...def, modifiers } : def;
  };
  const darkness = view(zone);
  const darknessObscured = status && view(status);
  if (darkness === zone && darknessObscured === status) return content;
  return {
    ...content,
    hazards: { ...content.hazards, darkness },
    ...(darknessObscured ? { statuses: { ...content.statuses, darknessObscured } } : {}),
  };
}

function hasDevilsSight(state: GameState, c: Creature, content: ContentBundle): boolean {
  return (
    featuresOf(c, content).includes('devilsSight') ||
    hasDirectTag(state, c, content, 'devilsSight') ||
    hasDirectTag(state, c, content, 'seeThroughMagicalDarkness')
  );
}

/** Проверяет, перекрыт ли обзор `c` до точки `to` непрозрачной поверхностью (с учётом Blindsight, Truesight, Devil's Sight и владельца `shadowDarkness`). */
export function obscured(
  state: GameState,
  content: ContentBundle,
  c: Creature,
  to: Vec3,
  d: number,
  except?: string,
): boolean {
  if (!state.hazards.length) return false;
  const from = c.pos;
  if (wallBlocks(state, content, from, to, 'blocksSight', except)) return true;
  const dx = to.x - from.x,
    dy = to.y - from.y,
    dz = to.z - from.z;
  const length2 = dx * dx + dy * dy + dz * dz;
  const blindsight = senseRange(state, c, content, 'blindsight');
  if (blindsight > 0 && d <= blindsight + EPS) return false;
  const truesight = senseRange(state, c, content, 'truesight');
  const devils = hasDevilsSight(state, c, content);
  const devilsRange = toMeters({ ft: 120 });
  return state.hazards.some((h) => {
    if (!content.hazards[h.hazard]?.blocksSight) return false;
    if (h.id === except) return false;
    if (seesOwnShadow(c, h)) return false;
    if (isMagicalDarknessHazard(h.hazard, content)) {
      if (truesight > 0 && d <= truesight + EPS) return false;
      if (devils && d <= devilsRange + EPS) return false;
    }
    if (h.spellLevel !== undefined || h.concentrationOf || content.hazards[h.hazard]?.blocksMovement) {
      return hazardObscures(state, content, h, from, to);
    }
    if (h.shape === 'line' && h.end) {
      return segmentsIntersect2D(from.x, from.z, to.x, to.z, h.center.x, h.center.z, h.end.x, h.end.z);
    }
    if (h.shape === 'ring') {
      const halfWidth = (h.width ?? 1.5) / 2;
      const rInner = Math.max(0, h.radius - halfWidth);
      const rOuter = h.radius + halfWidth;
      const dFrom = Math.sqrt((from.x - h.center.x) ** 2 + (from.z - h.center.z) ** 2);
      const dTo = Math.sqrt((to.x - h.center.x) ** 2 + (to.z - h.center.z) ** 2);
      // Both strictly inside the hollow center: line segment stays inside hollow interior!
      if (dFrom < rInner - EPS && dTo < rInner - EPS) return false;
      const x = h.center.x - from.x;
      const z = h.center.z - from.z;
      const len2d = dx * dx + dz * dz;
      const t = len2d > EPS ? Math.max(0, Math.min(1, (x * dx + z * dz) / len2d)) : 0;
      const closest = Math.sqrt((x - t * dx) ** 2 + (z - t * dz) ** 2);
      return closest <= rOuter + EPS;
    }
    const x = h.center.x - from.x,
      y = h.center.y - from.y,
      z = h.center.z - from.z;
    const t = length2 ? Math.max(0, Math.min(1, (x * dx + y * dy + z * dz) / length2)) : 0;
    const ox = x - t * dx;
    const oy = y - t * dy;
    const oz = z - t * dz;
    return Math.sqrt(ox * ox + oy * oy + oz * oz) <= h.radius + EPS;
  });
}

export function senseRange(state: GameState, c: Creature, content: ContentBundle, sense: string): number {
  let best = 0;
  for (const s of templateOf(c, content)?.senses ?? []) if (s.sense === sense) best = Math.max(best, toMeters(s.range));
  for (const { mod } of collectModifiers(state, c.id, content, { unconditionalOnly: true })) {
    if (mod.m === 'sense' && mod.sense === sense) best = Math.max(best, toMeters(mod.range));
  }
  return best;
}

// ─── Вычисление ─────────────────────────────────────────────────────────────

function noSubject(who: Subject): PredicateValue {
  return { unknown: { code: 'noSubject', who } };
}

const NO_EVENT: PredicateValue = { unknown: { code: 'noEvent' } };

function creatureOf(ctx: EvalContext, s: Subject): Creature | undefined {
  const id: EntityId | undefined = ctx.roles[s];
  return id === undefined ? undefined : ctx.state.entities[id];
}

const yes = (value: boolean): PredicateValue => ({ value });

const HAND_SLOTS: Record<'main' | 'off' | 'any', EquipSlot[]> = {
  main: ['mainHand'],
  off: ['offHand'],
  any: ['mainHand', 'offHand', 'ranged'],
};

function within(a: Creature, b: Creature, d: Distance): boolean {
  return creatureDistance(a, b) <= toMeters(d) + EPS;
}

export function testPredicate(p: Predicate, ctx: EvalContext): PredicateValue {
  const { content } = ctx;
  switch (p.p) {
    case 'flagEquals':
      return yes(Object.hasOwn(ctx.state.flags, p.flag) && ctx.state.flags[p.flag] === p.value);
    case 'hasStatus':
    case 'hasCondition':
    case 'hasFeature':
    case 'hasTag':
    case 'creatureType':
    case 'size':
    case 'hp':
    case 'wielding':
    case 'armor':
    case 'resource':
    case 'canReact':
    case 'isConcentrating':
    case 'inCombat':
    case 'isOwnTurn':
    case 'inHazard':
    case 'allyAdjacentTo':
    case 'canSee': {
      const c = creatureOf(ctx, p.who);
      if (!c) return noSubject(p.who);
      return testCreature(p, c, ctx);
    }
    case 'relation': {
      const a = creatureOf(ctx, p.a);
      const b = creatureOf(ctx, p.b);
      if (!a) return noSubject(p.a);
      if (!b) return noSubject(p.b);
      return yes(relationOf(a, b) === p.is);
    }
    case 'distance': {
      const a = creatureOf(ctx, p.a);
      const b = creatureOf(ctx, p.b);
      if (!a) return noSubject(p.a);
      if (!b) return noSubject(p.b);
      const near = within(a, b, p.d);
      return yes(p.cmp === '<=' ? near : !near);
    }
    case 'attack': {
      if (!ctx.event) return NO_EVENT;
      const a = ctx.event.attack;
      return yes(
        a !== undefined && (p.kind === undefined || p.kind === a.range) && (p.via === undefined || p.via === a.via),
      );
    }
    case 'outcome': {
      if (!ctx.event) return NO_EVENT;
      const o = ctx.event.outcome;
      return yes(p.is === 'hit' ? o === 'hit' || o === 'crit' : o === p.is);
    }
    case 'rollHad':
      if (!ctx.event) return NO_EVENT;
      return yes(ctx.event.rollMode === p.mode);
    case 'damageType':
      if (!ctx.event) return NO_EVENT;
      return yes((ctx.event.damageTypes ?? []).some((t) => p.in.includes(t)));
    case 'action': {
      if (!ctx.event) return NO_EVENT;
      const id = ctx.event.action;
      if (id === undefined) return yes(false);
      if (p.id !== undefined && p.id !== id) return yes(false);
      if (p.spentSlot !== undefined && Boolean(ctx.event.spentSlot) !== p.spentSlot) return yes(false);
      const needsDef =
        p.tag !== undefined || p.isSpell !== undefined || p.spellLevelMin !== undefined || p.spellSchool !== undefined;
      if (!needsDef) return yes(true);
      const def = content.actions[id];
      if (!def) {
        const REACTION_SPELLS: Readonly<Record<string, { level: number; school: string }>> = {
          shield: { level: 1, school: 'abjuration' },
          initiateShield: { level: 1, school: 'abjuration' },
          counterspell: { level: 3, school: 'abjuration' },
          absorbElements: { level: 1, school: 'abjuration' },
          hellishRebuke: { level: 1, school: 'evocation' },
          featherFall: { level: 1, school: 'transmutation' },
        };
        const rdef = content.reactions[id];
        const rxSpell =
          REACTION_SPELLS[id] ??
          (rdef && (rdef.minSlotLevel !== undefined || rdef.cost.some((x) => x.res === 'spellSlot'))
            ? { level: rdef.minSlotLevel ?? 1, school: '' }
            : undefined);
        if (!rxSpell) return yes(false);
        if (p.tag !== undefined && p.tag !== 'spell') return yes(false);
        if (p.isSpell !== undefined && !p.isSpell) return yes(false);
        if (p.spellSchool !== undefined && rxSpell.school !== p.spellSchool) return yes(false);
        if (p.spellLevelMin !== undefined) {
          const level = ctx.event.slotLevel ?? rxSpell.level;
          if (level < p.spellLevelMin) return yes(false);
        }
        return yes(true);
      }
      if (p.tag !== undefined && !(def.tags as string[]).includes(p.tag)) return yes(false);
      const isSpell = def.spell !== undefined || def.tags.includes('spell');
      if (p.isSpell !== undefined && p.isSpell !== isSpell) return yes(false);
      if (p.spellSchool !== undefined && def.spell?.school !== p.spellSchool) return yes(false);
      if (p.spellLevelMin !== undefined) {
        const level = ctx.event.slotLevel ?? def.spell?.level;
        if (level === undefined || level < p.spellLevelMin) return yes(false);
      }
      return yes(true);
    }
  }
}

type CreaturePredicate = Exclude<
  Predicate,
  { p: 'flagEquals' | 'relation' | 'distance' | 'attack' | 'outcome' | 'rollHad' | 'damageType' | 'action' }
>;

function testCreature(p: CreaturePredicate, c: Creature, ctx: EvalContext): PredicateValue {
  const { state, content } = ctx;
  switch (p.p) {
    case 'hasStatus':
      return yes(
        hasActiveStatus(
          p.from ? { ...c, statuses: c.statuses.filter((s) => s.sourceId === ctx.roles[p.from ?? 'self']) } : c,
          content,
          p.status,
          state,
        ),
      );
    case 'hasCondition':
      return yes(activeStatusIds(c, content, state).has(p.condition));
    case 'hasFeature':
      return yes(featuresOf(c, content).includes(p.feature));
    case 'hasTag': {
      if (templateOf(c, content)?.tags?.includes(p.tag)) return yes(true);
      const mods = collectModifiers(state, c.id, content, { unconditionalOnly: true });
      return yes(mods.some((a) => a.mod.m === 'tag' && a.mod.tags.includes(p.tag)));
    }
    case 'creatureType': {
      const type = templateOf(c, content)?.creatureType;
      return yes(type !== undefined && p.in.includes(type));
    }
    case 'size': {
      let want = SIZE_ORDER.indexOf(p.size);
      if (p.relativeTo !== undefined) {
        const rel = creatureOf(ctx, p.relativeTo);
        if (!rel) return noSubject(p.relativeTo);
        want = SIZE_ORDER.indexOf(rel.size) + want - SIZE_ORDER.indexOf('medium');
      }
      const have = SIZE_ORDER.indexOf(c.size);
      return yes(p.cmp === '<=' ? have <= want : p.cmp === '>=' ? have >= want : have === want);
    }
    case 'hp': {
      const v = p.value;
      const limit =
        typeof v === 'object' && 'percent' in v
          ? (c.hp.max * v.percent) / 100
          : evaluateValue(v, { state, content, roles: ctx.roles });
      const hp = c.hp.current;
      return yes(p.cmp === '<' ? hp < limit : p.cmp === '<=' ? hp <= limit : hp > limit);
    }
    case 'wielding': {
      const needWeapon = p.weapon !== undefined || p.shield === undefined;
      const weaponOk =
        !needWeapon ||
        HAND_SLOTS[p.hand ?? 'any'].some((slot) => {
          const w = equippedItem(state, c, slot, content)?.def.weapon;
          return w !== undefined && weaponMatches(w, p.weapon ?? {});
        });
      const shield = equippedItems(state, c, content).some(
        (it) => it.def.shield !== undefined || it.def.kind === 'shield',
      );
      return yes(weaponOk && (p.shield === undefined || p.shield === shield));
    }
    case 'armor': {
      const cat = equippedItem(state, c, 'body', content)?.def.armor?.category;
      if (p.is === 'none') return yes(cat === undefined);
      if (p.is === 'notHeavy') return yes(cat !== 'heavy');
      return yes(cat === p.is);
    }
    case 'resource': {
      const r = c.resources[p.res];
      const have = r === undefined ? 0 : p.level !== undefined ? (r.byLevel?.[p.level - 1] ?? 0) : r.current;
      return yes(have >= p.atLeast);
    }
    case 'canReact': {
      if (state.combat?.extraTurns && state.combat.extraTurns.actorId !== c.id) return yes(false);
      if (c.life.state !== 'alive') return yes(false);
      if (activeStatusIds(c, content, state).has('incapacitated')) return yes(false);
      if (activeStatusIds(c, content, state).has('confused')) return yes(false);
      if (state.combat?.turn.reactionUsed[c.id]) return yes(false);
      const mods = collectModifiers(state, c.id, content, { unconditionalOnly: true });
      return yes(
        !mods.some(
          (a) =>
            (a.mod.m === 'block' && a.mod.what === 'reactions') ||
            (a.mod.m === 'tag' && a.mod.tags.includes('preventReactions')),
        ),
      );
    }
    case 'canSee': {
      const blind = activeStatusIds(c, content, state).has('blinded');
      const blindsight = senseRange(state, c, content, 'blindsight');
      if (p.target === undefined) return yes(blindsight > 0 || (!blind && !obscured(state, content, c, c.pos, 0)));
      const t = creatureOf(ctx, p.target);
      if (!t) return noSubject(p.target);
      const d = creatureDistance(c, t);
      // чувство есть (дальность > 0) и цель в его пределах (от края до края; вплотную — 0)
      const reaches = (range: number) => range > 0 && d <= range + EPS;
      if (obscured(state, content, c, t.pos, d)) return yes(false);
      if (blind && !reaches(blindsight)) return yes(false);
      if (c.id !== t.id && hasDirectTag(state, t, content, 'heavilyObscured')) {
        if (!reaches(blindsight) && !reaches(senseRange(state, c, content, 'truesight'))) return yes(false);
      }
      if (
        activeStatusIds(t, content, state).has('invisible') ||
        (relationOf(c, t) === 'enemy' && activeStatusIds(t, content).has('hidden'))
      ) {
        const revealed =
          activeStatusIds(t, content, state).has('faerieFire') ||
          collectModifiers(state, t.id, content, { unconditionalOnly: true }).some(
            (a) => a.mod.m === 'tag' && a.mod.tags.includes('illuminated'),
          );
        if (!revealed && !reaches(blindsight) && !reaches(senseRange(state, c, content, 'truesight')))
          return yes(false);
      }
      return yes(ctx.lineOfSight ? ctx.lineOfSight(c.id, t.id) : true);
    }
    case 'isConcentrating': {
      const id = c.concentration?.actionId;
      if (!id) return yes(false);
      if (!p.schools && !p.actions) return yes(true);
      const school = content.actions[id]?.spell?.school;
      return yes(!!p.actions?.includes(id) || !!(school && p.schools?.includes(school)));
    }
    case 'inCombat':
      return yes(state.combat?.order.some((o) => o.entityId === c.id) ?? false);
    case 'isOwnTurn':
      return yes(state.combat?.turn.actorId === c.id);
    case 'inHazard':
      return yes(
        state.hazards.some((h) => {
          // Only the visibility penalty ignores this volume. It is still dark for Shadow Step/stealth.
          if (p.sightOnly && seesOwnShadow(c, h)) return false;
          const layer = content.hazards[h.hazard]?.layer;
          if (typeof p.hazard === 'string' && h.hazard !== p.hazard) return false;
          if (typeof p.hazard === 'object' && layer !== p.hazard.layer) return false;
          return touchesHazard(c, c.pos, h, content, state);
        }),
      );
    case 'allyAdjacentTo': {
      const self = creatureOf(ctx, 'self');
      if (!self) return noSubject('self');
      return yes(
        Object.values(state.entities).some(
          (x) =>
            x.id !== self.id &&
            x.id !== c.id &&
            x.life.state !== 'dead' &&
            relationOf(self, x) === 'ally' &&
            within(x, c, p.within) &&
            !(p.excludeIncapacitated && activeStatusIds(x, content, state).has('incapacitated')),
        ),
      );
    }
  }
}

// ─── Причины ────────────────────────────────────────────────────────────────

/** Коды причин: [нарушено прямое условие, нарушено отрицание]. */
const CODES: Record<Exclude<Predicate['p'], 'relation' | 'distance'>, [string, string]> = {
  flagEquals: ['conditionFailed', 'conditionFailed'],
  hasStatus: ['missingStatus', 'hasStatus'],
  hasCondition: ['missingCondition', 'hasCondition'],
  hasFeature: ['missingFeature', 'hasFeature'],
  hasTag: ['missingTag', 'hasTag'],
  creatureType: ['wrongCreatureType', 'excludedCreatureType'],
  size: ['wrongSize', 'wrongSize'],
  hp: ['hpOutOfRange', 'hpOutOfRange'],
  wielding: ['notWielding', 'wielding'],
  armor: ['wrongArmor', 'wrongArmor'],
  attack: ['wrongAttack', 'wrongAttack'],
  outcome: ['wrongOutcome', 'wrongOutcome'],
  rollHad: ['wrongRollMode', 'wrongRollMode'],
  damageType: ['wrongDamageType', 'wrongDamageType'],
  action: ['wrongAction', 'wrongAction'],
  resource: ['noResource', 'hasResource'],
  canReact: ['cannotReact', 'canReact'],
  canSee: ['cannotSee', 'canSee'],
  isConcentrating: ['notConcentrating', 'concentrating'],
  inCombat: ['notInCombat', 'inCombat'],
  isOwnTurn: ['notOwnTurn', 'ownTurn'],
  inHazard: ['notInHazard', 'inHazard'],
  allyAdjacentTo: ['noAllyAdjacent', 'allyAdjacent'],
};

const RELATION_CODES: Record<Relation, [string, string]> = {
  self: ['notSelf', 'isSelf'],
  ally: ['notAlly', 'isAlly'],
  enemy: ['notEnemy', 'isEnemy'],
  neutral: ['notNeutral', 'isNeutral'],
};

type Params = Record<string, string | number>;

function clean(params: Record<string, string | number | undefined>): Params | undefined {
  const out: Params = {};
  for (const [k, v] of Object.entries(params)) if (v !== undefined) out[k] = v;
  return Object.keys(out).length > 0 ? out : undefined;
}

function details(p: Predicate): { who?: Subject; params?: Params } {
  const withWho = (who: Subject, params: Record<string, string | number | undefined> = {}) => {
    const cleaned = clean(params);
    return cleaned ? { who, params: cleaned } : { who };
  };
  const only = (params: Record<string, string | number | undefined>) => {
    const cleaned = clean(params);
    return cleaned ? { params: cleaned } : {};
  };
  switch (p.p) {
    case 'flagEquals':
      return only({ flag: p.flag });
    case 'hasStatus':
      return withWho(p.who, typeof p.status === 'string' ? { status: p.status } : { group: p.status.group });
    case 'hasCondition':
      return withWho(p.who, { condition: p.condition });
    case 'hasFeature':
      return withWho(p.who, { feature: p.feature });
    case 'hasTag':
      return withWho(p.who, { tag: p.tag });
    case 'relation':
      return withWho(p.b, { is: p.is });
    case 'creatureType':
      return withWho(p.who, { types: p.in.join(',') });
    case 'size':
      return withWho(p.who, { cmp: p.cmp, size: p.size });
    case 'hp':
      return withWho(p.who, {
        cmp: p.cmp,
        value: typeof p.value === 'number' ? p.value : undefined,
        percent: typeof p.value === 'object' && 'percent' in p.value ? p.value.percent : undefined,
      });
    case 'distance':
      return withWho(p.b, { m: toMeters(p.d) });
    case 'wielding':
    case 'canReact':
    case 'isConcentrating':
    case 'inCombat':
    case 'isOwnTurn':
      return withWho(p.who);
    case 'canSee':
      return withWho(p.who, { target: p.target });
    case 'armor':
      return withWho(p.who, { is: p.is });
    case 'attack':
      return only({ kind: p.kind, via: p.via });
    case 'outcome':
      return only({ is: p.is });
    case 'rollHad':
      return only({ mode: p.mode });
    case 'damageType':
      return only({ types: p.in.join(',') });
    case 'action':
      return only({ id: p.id, tag: p.tag, spellLevelMin: p.spellLevelMin });
    case 'resource':
      return withWho(p.who, { res: p.res, atLeast: p.atLeast, level: p.level });
    case 'inHazard':
      return withWho(p.who, {
        hazard: typeof p.hazard === 'string' ? p.hazard : undefined,
        layer: typeof p.hazard === 'object' ? p.hazard.layer : undefined,
      });
    case 'allyAdjacentTo':
      return withWho(p.who, { m: toMeters(p.within) });
  }
}

/** Причина отказа предиката. `positive` — требовалось истинное значение (иначе — ложное, под `not`). */
export function predicateReason(p: Predicate, positive: boolean): Reason {
  let codes: [string, string];
  if (p.p === 'relation') codes = RELATION_CODES[p.is];
  else if (p.p === 'distance') codes = p.cmp === '<=' ? ['tooFar', 'tooClose'] : ['tooClose', 'tooFar'];
  else codes = CODES[p.p];
  return { code: positive ? codes[0] : codes[1], ...details(p) };
}
