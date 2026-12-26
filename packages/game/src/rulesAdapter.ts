/** Queries shared by the input preview, ViewModels and tactical planner. No rolls or draft mutation. */
import {
  type ActionDef,
  actionSource,
  activeStatusIds,
  attackInfoOf,
  type CompiledMap,
  type ContentBundle,
  type Creature,
  coverAgainst,
  creatureDistance,
  type DcExpr,
  evaluateCondition,
  evaluateDc,
  findPath,
  flatDistance,
  footprintRadius,
  type GameState,
  HIGH_GROUND_MIN_DELTA,
  hasLineOfSight,
  heightDelta,
  isNaturalAttackAction,
  mapView,
  movementBlockers,
  movementCost,
  ownActions,
  queries,
  type Reason,
  actionRange as rangeFor,
  type TargetSpec,
  toMeters,
  type ValidateOptions,
  type Vec3,
  validateAction,
  weaponFor,
} from '@luprodo/rules';
import { heldBy } from '@luprodo/rules/src/combat/grapple';
// A5 doesn't re-export these pure helpers at the package root. Keep the pipeline boundary here:
// the preview must use exactly the same footprint samples, ray heights and exclusions as resolveAction.
import { holyWeaponBearer } from '@luprodo/rules/src/combat/qa5';
import { attackRequestFor, fromAction } from '@luprodo/rules/src/pipeline/attack';
import {
  coverBonus,
  creaturesInArea,
  hostileAdjacent,
  pointInArea,
  resolveArea,
} from '@luprodo/rules/src/pipeline/targets';

export const EPS = 1e-6;
export interface Context {
  content: ContentBundle;
  map: CompiledMap;
}
export interface PathPlan {
  points: Vec3[];
  length: number;
  cost: number;
}
export interface TargetPlan {
  origin: Vec3;
  dir?: Vec3;
  size?: number;
  targets: string[];
  reasons: Reason[];
}

export function actionIds(s: GameState, c: Creature, content: ContentBundle) {
  const ids = new Set(ownActions(s, c, content));
  for (const g of c.grantedActions ?? []) {
    const id = swapped(s, content, g.action);
    if (actionSource(s, c, id, content)) ids.add(id);
  }
  return [...ids];
}
function swapped(s: GameState, content: ContentBundle, id: string) {
  for (const rule of Object.values(content.houseRules ?? {}))
    if (s.houseRules[rule.id]) {
      const swap = rule.swaps?.find((x) => x.replace === id);
      if (swap) return swap.with;
    }
  return id;
}
export function usableItems(s: GameState, c: Creature, content: ContentBundle) {
  const groups = new Map<string, { action: string; ids: string[] }>();
  for (const id of new Set([...c.inventory, ...Object.values(c.equipment)])) {
    const def = content.items[s.items[id]?.defId ?? ''];
    if (!def?.use) continue;
    const rawActions = [def.use.action, ...(def.use.altActions ?? [])];
    for (const raw of rawActions) {
      const action = swapped(s, content, raw);
      if (actionSource(s, c, action, content, id)?.via !== 'item') continue;
      const key = `${def.id}:${action}`;
      const group = groups.get(key) ?? { action, ids: [] };
      group.ids.push(id);
      groups.set(key, group);
    }
  }
  return [...groups.values()];
}

export function actionRange(s: GameState, c: Creature, def: ActionDef, content: ContentBundle) {
  const w = weaponFor(s, c, def, content);
  const t = def.targeting;
  const long = t.type === 'area' ? toMeters(t.range ?? t.size) : rangeFor(s, c, def, w, content);
  return { long, normal: w.def?.weapon?.rangeNormal ? toMeters(w.def.weapon.rangeNormal) : long };
}
/** Declaration without a target checks economy, grants, swaps, conditions and costs, not cursor position. */
export function actionReasons(
  s: GameState,
  id: string,
  action: string,
  content: ContentBundle,
  opts: ValidateOptions = {},
): Reason[] {
  const reasons = validateAction(s, id, action, {}, opts, content).reasons.filter(
    (r) => !['noTarget', 'noPoint', 'noDirection'].includes(r.code),
  );
  if (s.mode === 'dialogue' || s.mode === 'ended') reasons.push({ code: 'busy' });
  return reasons;
}
export function dcOf(s: GameState, id: string, dc: DcExpr, content: ContentBundle) {
  return evaluateDc(dc, { state: s, content, roles: { self: id, target: s.dialogue?.npc } });
}
export function attackOf(
  s: GameState,
  c: Creature,
  def: ActionDef,
  content: ContentBundle,
  target = '',
  itemId?: string,
) {
  const attacks = def.outcomes.always?.filter((e) => e.e === 'attack') ?? [];
  const first = attacks[0];
  const req = first
    ? attackRequestFor(s, c, first.with, target, content)
    : fromAction(s, c, def, target, content, itemId);
  return req && { ...req, count: attacks.length || 1 };
}
export function attackPreview(
  s: GameState,
  c: Creature,
  target: Creature,
  def: ActionDef,
  ctx: Context,
  itemId?: string,
) {
  const { content, map } = ctx;
  const req = attackOf(s, c, def, content, target.id, itemId);
  if (!req) return;
  const { kind, weapon } = req;
  const w = weapon.def?.weapon;
  const cover = coverAgainst(s, map, c.pos, target, [c.id]);
  const coverAc = coverBonus(cover);
  const dh = heightDelta(c.pos, target.pos);
  const elevation =
    s.houseRules.highGroundAdvantage && kind === 'rangedWeapon' && Math.abs(dh) >= HIGH_GROUND_MIN_DELTA - EPS
      ? Math.sign(dh) * 2
      : 0;
  const ranged = attackInfoOf(kind).range === 'ranged';
  const long = !!(ranged && w?.rangeNormal && creatureDistance(c, target) > toMeters(w.rangeNormal) + EPS);
  const pinned =
    ranged &&
    hostileAdjacent(
      s,
      c,
      (x) =>
        evaluateCondition(
          { p: 'canSee', who: 'self', target: 'target' },
          {
            state: s,
            content,
            roles: { self: x.id, target: c.id },
            lineOfSight: () => hasLineOfSight(map, x.pos, c.pos),
          },
          'fast',
        ).ok,
      (x) => activeStatusIds(x, content).has('incapacitated'),
    );
  const heavy =
    w?.properties.includes('heavy') &&
    queries.abilityScore(s, c.id, content, w.range === 'ranged' ? 'dex' : 'str') < 13;
  const chance = queries.hitChance(
    s,
    c.id,
    target.id,
    content,
    {
      kind,
      ...(isNaturalAttackAction(req.action ? (content.actions[req.action] ?? def) : def, c, content)
        ? { natural: true }
        : {}),
      ...(weapon.itemId !== undefined ? { itemId: weapon.itemId } : {}),
      ...(req.ability ? { ability: req.ability } : {}),
    },
    {
      ac: queries.ac(s, target.id, content) + coverAc,
      disadvantage: long || pinned || heavy,
      mods: [{ label: 'rules.roll.highGround', value: elevation }],
    },
  );
  return {
    cover,
    coverAc,
    elevation,
    long,
    pinned,
    heavy: Boolean(heavy),
    kind,
    weapon,
    count: req.count,
    chance: Math.max(0.05, Math.min(0.95, chance)),
  };
}
export function areaTargets(
  s: GameState,
  c: Creature,
  t: Extract<ActionDef['targeting'], { type: 'area' }>,
  spec: TargetSpec,
  { map, content }: Context,
  burst = false,
) {
  const area = resolveArea(c, t, spec.point, spec.direction);
  if (!area) return;
  if (burst) area.fromHeight = 0.5;
  const targets = creaturesInArea(s, map, area).filter(
    (target) =>
      !t.filter || evaluateCondition(t.filter, { state: s, content, roles: { self: c.id, target } }, 'fast').ok,
  );
  const view = mapView(map, s);
  const props = map.def.props.filter(
    (p) =>
      content.props?.[p.kind]?.breakable?.burst &&
      !s.props[p.id]?.destroyed &&
      pointInArea(p.pos, area) &&
      hasLineOfSight({ ...view, blockers: view.blockers.filter((b) => b.propId !== p.id) }, area.origin, p.pos, {
        fromHeight: area.fromHeight,
        toHeight: 0.5,
      }),
  );
  return { ...area, targets, props };
}
function planTargets(
  s: GameState,
  id: string,
  def: ActionDef,
  spec: TargetSpec,
  ctx: Context,
  opts: ValidateOptions,
): TargetPlan {
  const actor = s.entities[id];
  if (!actor) throw Error('game.noActor');
  const center = def.id === 'holyBurst' ? holyWeaponBearer(s, id) : actor;
  const area = center && def.targeting.type === 'area' && areaTargets(s, center, def.targeting, spec, ctx);
  const reasons = validateAction(s, id, def.id, spec, opts, ctx.content, ctx.map).reasons;
  return area ? { ...area, reasons } : { origin: spec.point ?? actor.pos, targets: spec.entities ?? [], reasons };
}

export function planPath(s: GameState, id: string, dest: Vec3, ctx: Context): PathPlan | null {
  const actor = s.entities[id];
  if (!actor || queries.speed(s, id, ctx.content) <= 0) return null;
  const map = mapView(ctx.map, s);
  const entities = Object.values(s.entities);
  const others = entities.filter((x) => x.id !== id && !x.fled && x.life.state !== 'dead' && !heldBy(x, id));
  const radius = footprintRadius(actor.size);
  const { blockedBy, passableOccupants } = movementBlockers(s, actor);
  const path = findPath(map, actor.pos, dest, { radius, blockedBy, passableOccupants });
  const end = path?.points.at(-1);
  if (
    !path ||
    !end ||
    others.some(
      (o) => Math.abs(o.pos.y - end.y) < 1.5 && flatDistance(o.pos, end) + EPS < radius + footprintRadius(o.size),
    )
  )
    return null;
  const drag = entities.filter((x) => heldBy(x, id)).map((x) => x.id);
  return { ...path, cost: movementCost(s, ctx.content, map, id, path.points, drag) };
}
export const directions = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
  [Math.SQRT1_2, Math.SQRT1_2],
  [-Math.SQRT1_2, Math.SQRT1_2],
  [Math.SQRT1_2, -Math.SQRT1_2],
  [-Math.SQRT1_2, -Math.SQRT1_2],
] as const;
export function ring(center: Vec3, r: number) {
  return directions.map(([x, z]) => ({ x: center.x + x * r, y: center.y, z: center.z + z * r }));
}
export function atPosition(s: GameState, c: Creature, pos: Vec3): GameState {
  return { ...s, entities: { ...s.entities, [c.id]: { ...c, pos } } };
}
/** Sample approach points around the target, not its occupied (and usually blocked) centre. */
export function approachPoint(
  s: GameState,
  c: Creature,
  target: Vec3,
  radius: number,
  ctx: Context,
  valid: (dest: Vec3) => boolean,
) {
  const d = flatDistance(c.pos, target) || 1;
  for (const r of [radius, Math.min(radius, 1.5)]) {
    const points = [
      { x: target.x + ((c.pos.x - target.x) * r) / d, z: target.z + ((c.pos.z - target.z) * r) / d, y: target.y },
      ...ring(target, r),
    ];
    for (const point of points.sort((a, b) => flatDistance(a, c.pos) - flatDistance(b, c.pos))) {
      const p = planPath(s, c.id, point, ctx);
      const dest = p?.points.at(-1);
      if (p && dest && valid(dest)) return { ...p, dest };
    }
  }
  return null;
}
function approach(s: GameState, id: string, def: ActionDef, target: string, ctx: Context, opts: ValidateOptions) {
  const a = s.entities[id],
    b = s.entities[target];
  if (!a || !b) return null;
  const r = actionRange(s, a, def, ctx.content).long + footprintRadius(a.size) + footprintRadius(b.size);
  return approachPoint(
    s,
    a,
    b.pos,
    Math.min(r, flatDistance(a.pos, b.pos)),
    ctx,
    (p) => validateAction(atPosition(s, a, p), id, def.id, { entities: [target] }, opts, ctx.content, ctx.map).ok,
  );
}
export const rulesAdapter = {
  actionIds,
  actionRange,
  actionReasons,
  dcOf,
  planTargets,
  planPath,
  approach,
  slotMax: (c: Creature, _content: ContentBundle) =>
    c.resources.spellSlot?.byLevelMax ?? c.resources.spellSlot?.byLevel ?? [],
};
export type Adapter = typeof rulesAdapter;
