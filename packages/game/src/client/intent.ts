/** One analysis drives hover text, cursor, 3D overlays and click commands. */
import {
  type ActionDef,
  type ActiveModifier,
  abilityMod,
  activeStatusIds,
  BASE_REACH,
  type Command,
  type CompiledMap,
  type Creature,
  collectModifiers,
  computeVisionConePolygon,
  coverAgainst,
  creatureDistance,
  distanceToPoint,
  effectiveAction,
  evaluateValue,
  fieldAt,
  flatDistance,
  footprintRadius,
  type GameState,
  groundHeightAt,
  isBanished,
  isPointInVisionCone,
  levelFactor,
  mapView,
  previewDevice,
  previewWarning,
  queries,
  type Reason,
  relationOf,
  resistanceOf,
  sharedTurnGroup,
  spellCircle,
  TARGET_CENTER_HEIGHT,
  type TargetSpec,
  toMeters,
  type Vec3,
  VISION_CONE_HALF_ANGLE,
  visionRangeOf,
} from '@luprodo/rules';
import { coverBonus } from '@luprodo/rules/src/pipeline/targets';
import {
  type Adapter,
  approachPoint,
  atPosition,
  attackPreview,
  type Context,
  EPS,
  type PathPlan,
  ring,
} from '../rulesAdapter';
import type {
  ActionChoice,
  AoeOverlay,
  ContainerRef,
  CursorKind,
  HealingPlanVM,
  HoverInfoVM,
  InputMode,
  OverlayState,
  PickResult,
} from '../types';
import {
  actionName,
  damageComponentsOf,
  damageOf,
  healOf,
  isSelfConfirmAction,
  nameOf,
  propName,
  rollModeFor,
  successChance,
  weaponDisplayForAction,
} from './common';
import { canCompareShots, knownProvocations } from './compareShots';
import { warningFormula } from './fieldView';
import { partialMove } from './partialMove';

export interface Analysis {
  hover: HoverInfoVM | null;
  cursor: CursorKind;
  path?: OverlayState['path'];
  aoe?: AoeOverlay;
  aoes?: AoeOverlay[];
  addPoint?: Vec3;
  highlights: OverlayState['highlights'];
  markers: OverlayState['markers'];
  rangeRings: OverlayState['rangeRings'];
  visionCones?: OverlayState['visionCones'];
  click: Command[];
  addTarget?: string;
  castFrom?: Vec3;
  select?: string;
  inspect?: string;
  loot?: ContainerRef;
}
export function healingPlan(
  s: GameState,
  def: ActionDef,
  ids: string[],
  manual?: Record<string, number>,
): HealingPlanVM | undefined {
  const effect = def.outcomes.always?.find((e) => e.e === 'massHeal');
  if (!effect || def.targeting.type !== 'creature') return;
  const pool = effect.pool ?? 700;
  const targets = ids.map((id) => {
    const hp = s.entities[id]?.hp;
    return { id, missing: hp ? hp.max - hp.current : 0 };
  });
  let remaining = pool;
  const allocation: Record<string, number> = Object.create(null);
  if (manual) {
    for (const [id, amount] of Object.entries(manual)) {
      if (!ids.includes(id) || !Number.isSafeInteger(amount) || amount < 0 || amount > remaining) return;
      if (amount) allocation[id] = amount;
      remaining -= amount;
    }
    if (remaining === pool) return;
  } else {
    // Equal shares, redistributing surplus from small wounds. Keep one point for cleansing a full-health ally.
    const byNeed = [...targets].sort((a, b) => a.missing - b.missing);
    for (const [i, target] of byNeed.entries()) {
      const amount = Math.min(Math.max(1, target.missing), Math.floor(remaining / (byNeed.length - i)));
      if (amount) allocation[target.id] = amount;
      remaining -= amount;
    }
  }
  return { pool, remaining, allocation, automatic: !manual, targets };
}

interface AnalyzeInput {
  s: GameState;
  ctx: Context & { adapter: Adapter };
  mode: InputMode;
  actor?: string;
  pick?: PickResult;
  shownHp?: (c: Creature) => number;
  comparingShots?: boolean;
  visionOverlay?: boolean;
}
const round = (n: number) => Math.round(n * 10) / 10;
function isWalkableCell(map: CompiledMap, p: Vec3): boolean {
  const c = Math.floor(p.x / map.def.cell);
  const r = Math.floor(p.z / map.def.cell);
  if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) return false;
  return map.walkable[r * map.cols + c] === 1;
}
function snapWalkableDest(
  s: GameState,
  actor: Creature,
  dest: Vec3,
  ctx: Context & { adapter: Adapter },
): { dest: Vec3; path: PathPlan } | null {
  if (!isWalkableCell(ctx.map, dest)) return null;
  const directDist = flatDistance(actor.pos, dest);
  const maxDetour = Math.max(directDist * 2.0 + 2.0, directDist + 6.0);
  for (const r of [0.5, 0.85, 1.1]) {
    const candidates = ring(dest, r)
      .map((p) => ({ x: p.x, y: groundHeightAt(ctx.map, p.x, p.z), z: p.z }))
      .filter((p) => isWalkableCell(ctx.map, p) && Math.abs(p.y - dest.y) < 0.6);
    let best: { dest: Vec3; path: PathPlan; score: number } | null = null;
    for (const cand of candidates) {
      const path = ctx.adapter.planPath(s, actor.id, cand, ctx);
      if (!path || path.length > maxDetour) continue;
      const score = path.length + flatDistance(cand, dest) * 2;
      if (!best || score < best.score) best = { dest: cand, path, score };
    }
    if (best) return { dest: best.dest, path: best.path };
  }
  return null;
}

const APPROACH_DIRS = Array.from({ length: 16 }, (_, i) => {
  const a = (i * Math.PI * 2) / 16;
  return [Math.sin(a), Math.cos(a)] as const;
});

/** Ищет ближайшую достижимую точку в пределах `budget`, откуда проходит `point`/`area(origin='point')` действие. */
function approachPointForSpec(
  s: GameState,
  actor: Creature,
  def: ActionDef,
  spec: TargetSpec,
  rangeLong: number,
  budget: number,
  ctx: Context & { adapter: Adapter },
  choice: ActionChoice,
): (PathPlan & { dest: Vec3 }) | null {
  const targetPt = spec.point;
  if (!targetPt || budget < 0.5) return null;
  const maxBudget = Number.isFinite(budget) ? budget : 12;
  const isValidAt = (p: Vec3) =>
    ctx.adapter.planTargets(atPosition(s, actor, p), actor.id, def, spec, ctx, choice).reasons.length === 0;

  const dist = flatDistance(actor.pos, targetPt);
  const directCandidates: Vec3[] = [];
  if (dist > rangeLong && dist > EPS) {
    const ux = (targetPt.x - actor.pos.x) / dist;
    const uz = (targetPt.z - actor.pos.z) / dist;
    const need = dist - rangeLong;
    for (const step of [need + 0.5, need + 1.5, maxBudget]) {
      if (step < 0.5 || step > maxBudget + EPS) continue;
      const x = actor.pos.x + ux * step;
      const z = actor.pos.z + uz * step;
      const cand = { x, y: groundHeightAt(ctx.map, x, z), z };
      if (isWalkableCell(ctx.map, cand) && isValidAt(cand)) directCandidates.push(cand);
    }
  }

  let best: (PathPlan & { dest: Vec3 }) | null = null;
  const consider = (cand: Vec3) => {
    const path = ctx.adapter.planPath(s, actor.id, cand, ctx);
    const dest = path?.points.at(-1);
    if (!path || !dest || path.cost > maxBudget + EPS) return;
    if (!isValidAt(dest)) return;
    if (!best || path.cost < best.cost - EPS) best = { ...path, dest };
  };

  for (const cand of directCandidates) consider(cand);
  if (best) return best;

  for (const r of [1.0, 2.0, 3.0, 4.5, 6.0, 7.5, 9.0, 12.0]) {
    if (r > maxBudget + EPS) break;
    const valid = APPROACH_DIRS.map(([dx, dz]) => {
      const x = actor.pos.x + dx * r;
      const z = actor.pos.z + dz * r;
      return { x, y: groundHeightAt(ctx.map, x, z), z };
    })
      .filter((p) => isWalkableCell(ctx.map, p) && isValidAt(p))
      .sort((a, b) => flatDistance(a, targetPt) - flatDistance(b, targetPt));
    for (const cand of valid) consider(cand);
    if (best) return best;
  }
  return null;
}
function pickDefaultAttack(
  s: GameState,
  actor: Creature,
  target: Creature,
  ctx: Context & { adapter: Adapter },
): ActionDef | undefined {
  const { content, adapter } = ctx;
  const dist = creatureDistance(actor, target);
  const all = adapter
    .actionIds(s, actor, content)
    .map((aid) => content.actions[aid])
    .filter((d): d is ActionDef => {
      if (!d || d.id === 'throw') return false;
      if (d.spell?.level && d.spell.level > 0) return false;
      if (d.costs?.length) return false;
      if (d.targeting.type !== 'creature') return false;
      const isFreeAttack = d.tags.includes('attack');
      const isDamageCantrip =
        d.spell?.level === 0 &&
        d.tags.includes('harmful') &&
        (d.resolution.kind === 'attack' || d.resolution.kind === 'save');
      if (!isFreeAttack && !isDamageCantrip) return false;
      return adapter.actionReasons(s, actor.id, d.id, content, {}, ctx.map).length === 0;
    });
  if (all.length === 0) return undefined;

  const inRange = (d: ActionDef) => dist <= adapter.actionRange(s, actor, d, content).long + EPS;
  const isMelee = (d: ActionDef) =>
    d.id === 'meleeAttack' ||
    d.id === 'offhandAttack' ||
    d.id === 'multiattack' ||
    d.id === 'bite' ||
    d.id === 'beastBite' ||
    d.id === 'direBite' ||
    d.id === 'direWolfBite' ||
    d.id === 'spiritualWeaponStrike' ||
    (d.resolution.kind === 'attack' && d.resolution.attack === 'meleeWeapon');
  const isRangedWeapon = (d: ActionDef) =>
    d.id === 'rangedAttack' ||
    d.id === 'multiattackRanged' ||
    (d.resolution.kind === 'attack' && d.resolution.attack === 'rangedWeapon');
  const isCantrip = (d: ActionDef) => d.spell?.level === 0;

  const meleePrimary =
    all.find((d) => d.id === 'meleeAttack') ??
    all.find((d) => isMelee(d) && d.id !== 'unarmedStrike' && d.id !== 'offhandAttack');
  const meleeFallback = all.find((d) => d.id === 'offhandAttack') ?? all.find((d) => d.id === 'unarmedStrike');
  const rangedWeapon = all.find((d) => isRangedWeapon(d));
  const cantrip = all.find((d) => isCantrip(d));

  // 1. В рукопашной досягаемости — всегда предпочитаем рукопашное оружие (без помехи дальних атак вплотную).
  if (meleePrimary && inRange(meleePrimary)) return meleePrimary;
  if (meleeFallback && inRange(meleeFallback)) return meleeFallback;
  // 2. Вне досягаемости — свободный выстрел (никогда не авто-бросаем метательное оружие!).
  if (rangedWeapon && inRange(rangedWeapon)) return rangedWeapon;
  // 3. Иначе — бесплатный боевой заговор (включая спасброски вроде Sacred Flame / Toll the Dead).
  if (cantrip && inRange(cantrip)) return cantrip;
  // 4. За пределами мгновенной дальности — сближение к дальнобойной/заговору или рукопашная.
  if (rangedWeapon) return rangedWeapon;
  if (cantrip) return cantrip;
  if (meleePrimary) return meleePrimary;
  return all[0];
}

function selfSummaryFor(
  s: GameState,
  a: Creature,
  def: ActionDef,
  ctx: Context,
  budget: number,
  affectedCount: number,
): HoverInfoVM['selfSummary'] {
  const { content } = ctx;
  const speed = queries.speed(s, a.id, content);
  switch (def.id) {
    case 'dash':
    case 'cunningDash':
      return Number.isFinite(budget)
        ? { key: 'ui.self.dash', params: { from: round(budget), to: round(budget + speed) } }
        : { key: 'ui.self.dashExplore', params: { m: round(speed) } };
    case 'disengage':
    case 'cunningDisengage':
      return { key: 'ui.self.disengage' };
    case 'dodge':
      return { key: 'ui.self.dodge' };
    case 'hide':
    case 'cunningHide': {
      const bonus = queries.checkBonus(s, a.id, content, 'dex', 'stealth');
      const mode = rollModeFor(s, a.id, content, 'check', 'dex');
      return { key: 'ui.self.hide', params: { pct: Math.round(successChance(bonus, 15, mode) * 100) } };
    }
    case 'steadyAim':
      return { key: 'ui.self.steadyAim' };
    case 'actionSurge':
      return { key: 'ui.self.actionSurge' };
    case 'sacredWeapon':
      return {
        key: 'ui.self.sacredWeapon',
        params: { bonus: Math.max(1, abilityMod(queries.abilityScore(s, a.id, content, 'cha'))) },
      };
    case 'turnUndead':
      return { key: 'ui.self.turnUndead', params: { count: affectedCount } };
    case 'spiritGuardians':
      return { key: 'ui.self.spiritGuardians', params: { count: affectedCount } };
    case 'goodberry':
      return { key: 'ui.self.goodberry' };
    case 'escapeRestraint':
      return { key: 'ui.self.escapeRestraint' };
    default:
      return undefined;
  }
}

function computeVisionCones(
  s: GameState,
  ctx: Context,
  mode: InputMode,
  actor: Creature | undefined,
  pick: PickResult | undefined,
  path: OverlayState['path'] | undefined,
  visionOverlay: boolean | undefined,
) {
  if (s.mode === 'dialogue' || s.mode === 'ended') return undefined;
  const isHideTargeting =
    mode.kind === 'targeting' && (mode.choice.action === 'hide' || mode.choice.action === 'cunningHide');
  const isHidden = Boolean(actor && activeStatusIds(actor, ctx.content).has('hidden'));
  if (!visionOverlay && !isHidden && !isHideTargeting) return undefined;

  const view = mapView(ctx.map, s);
  const checkPoints: Vec3[] = [];
  if (actor && actor.life.state === 'alive') checkPoints.push(actor.pos);
  if (path && path.points.length >= 2) {
    for (const [i, p] of path.points.entries()) {
      if (i > path.reachableUpTo) break;
      const prev = path.points[i - 1];
      if (prev) {
        const n = Math.ceil(Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z) / 0.5);
        for (let j = 1; j < n; j++) {
          const f = j / n;
          checkPoints.push({
            x: prev.x + f * (p.x - prev.x),
            y: prev.y + f * (p.y - prev.y),
            z: prev.z + f * (p.z - prev.z),
          });
        }
      }
      checkPoints.push(p);
    }
  } else if ((mode.kind === 'select' || mode.kind === 'move') && pick?.point && !pick.entity) {
    checkPoints.push(pick.point);
  }

  let first = Infinity;
  const cones: NonNullable<OverlayState['visionCones']> = [];
  for (const e of Object.values(s.entities)) {
    if (e.life.state !== 'alive' || e.fled) continue;
    const isEnemy = actor ? relationOf(actor, e) === 'enemy' : e.faction === 'hostile';
    if (!isEnemy) continue;
    const range = visionRangeOf(e, ctx.content, s);
    if (range <= 0) continue;
    const points = computeVisionConePolygon(view, e.pos, e.facing, range);
    if (points.length < 3) continue;
    const risk = checkPoints.findIndex((pt) =>
      isPointInVisionCone(view, e, pt, range, VISION_CONE_HALF_ANGLE, { state: s, content: ctx.content }),
    );
    if (risk >= 0) first = Math.min(first, risk);
    cones.push({ entityId: e.id, points, ...(risk >= 0 ? { alert: true } : {}) });
  }
  return { cones, risk: path && checkPoints[first] };
}

// A ground ray can miss the board. Never pass its extrapolated position to
// the pathfinder or let it become a tentative (or committed) spell center.
export function mapPick(map: CompiledMap, pick: PickResult): PickResult | undefined {
  const p = pick.point;
  if (p && Number.isFinite(p.y) && p.x >= 0 && p.x < map.def.size.w && p.z >= 0 && p.z < map.def.size.d) return pick;
  if (pick.entity || pick.prop) {
    const { point: _outside, ...target } = pick;
    return target;
  }
  return undefined;
}

/** Hover only. Commits and safety checks must analyse the exact point, not a cell centre. */
export function sameHoverCell(a: PickResult, b: PickResult): boolean {
  if (a.entity !== b.entity || a.prop !== b.prop) return false;
  const p = a.point,
    q = b.point;
  if (!p || !q) return p === q;
  return (
    Math.floor(p.x * 2) === Math.floor(q.x * 2) &&
    Math.floor(p.z * 2) === Math.floor(q.z * 2) &&
    Math.floor(p.y * 2) === Math.floor(q.y * 2)
  );
}

export function analyze(input: AnalyzeInput): Analysis {
  const out = analyzeCore(input);
  const { s, ctx, mode, actor: id, pick, visionOverlay } = input;
  const actor = s.entities[mode.kind === 'targeting' || mode.kind === 'move' ? mode.actor : (id ?? '')];
  const visionCones = computeVisionCones(s, ctx, mode, actor, pick, out.path, visionOverlay);
  if (visionCones) {
    out.visionCones = visionCones.cones;
    if (visionCones.risk) {
      out.markers.push({ at: visionCones.risk, kind: 'invalid' });
      out.hover?.warnings.push({ kind: 'visionRisk', text: { key: 'ui.warning.visionRisk' }, at: [visionCones.risk] });
    }
  }
  return out;
}

function analyzeCore({ s, ctx, mode, actor: id, pick, shownHp, comparingShots }: AnalyzeInput): Analysis {
  const { content, adapter } = ctx;
  const map = mapView(ctx.map, s);
  const actor = s.entities[mode.kind === 'targeting' || mode.kind === 'move' ? mode.actor : (id ?? '')];
  const turn = s.combat?.turn;
  const budget = turn?.movementLeft ?? Infinity;
  const out: Analysis = { hover: null, cursor: 'default', highlights: [], markers: [], rangeRings: [], click: [] };
  if (!actor || s.mode === 'dialogue' || s.mode === 'ended') return out;
  if (turn?.actorId === actor.id) out.rangeRings.push({ center: actor.pos, radius: budget, kind: 'move' });
  const castFrom = mode.kind === 'targeting' ? mode.castFrom : undefined;
  const plannedWalk = castFrom && adapter.planPath(s, actor.id, castFrom, ctx);
  const hasPick = !!(pick && (pick.entity || pick.prop || pick.point));
  const rawArmed = mode.kind === 'targeting' ? content.actions[mode.choice.action] : undefined;
  const armedDef = mode.kind === 'targeting' && rawArmed ? effectiveAction(rawArmed, mode.choice, actor) : undefined;
  const armedSelf = Boolean(armedDef && isSelfConfirmAction(armedDef));
  if (!hasPick) {
    if (mode.kind === 'targeting' && armedDef) {
      const t = armedDef.targeting;
      const range = adapter.actionRange(s, actor, armedDef, content);
      if (t.type === 'creature' || t.type === 'point' || (t.type === 'area' && t.origin === 'point')) {
        if (
          armedDef.resolution.kind === 'attack' &&
          armedDef.resolution.attack === 'rangedWeapon' &&
          range.normal > 0 &&
          range.normal < range.long - EPS
        ) {
          out.rangeRings.push({ center: actor.pos, radius: range.normal, kind: 'action' });
        }
        const primary = armedDef.id === 'chainLightning' && mode.picked[0] ? s.entities[mode.picked[0]] : undefined;
        if (Number.isFinite(range.long))
          out.rangeRings.push({
            center: primary?.pos ?? castFrom ?? actor.pos,
            radius: primary ? 9 : range.long,
            kind: 'action',
          });
      }
      for (const eid of new Set(mode.picked)) out.highlights.push({ entity: eid, kind: 'target' });
      if (plannedWalk)
        out.path = {
          points: plannedWalk.points,
          total: plannedWalk.length,
          reachableUpTo: plannedWalk.points.length - 1,
          warnOA: knownProvocations(s, actor, plannedWalk.points, content, map).map((r) => r.at),
        };
      if (!armedSelf && !mode.points?.length) return out;
    } else {
      return out;
    }
  }
  const activePick: PickResult = pick ? { ...pick } : {};
  if (
    armedDef?.tags.includes('harmful') &&
    armedDef.targeting.type === 'creature' &&
    !activePick.prop &&
    !activePick.entity &&
    activePick.point
  ) {
    const point = activePick.point;
    const panel = map.def.props
      .filter(
        (p) =>
          (['stonePanel', 'icePanel', 'earthPillar'].includes(p.kind) ||
            (p.kind === 'forcePanel' && armedDef.id === 'disintegrate')) &&
          flatDistance(point, p.pos) <= 1.55,
      )
      .sort((a, b) => flatDistance(point, a.pos) - flatDistance(point, b.pos))[0];
    if (panel) activePick.prop = panel.id;
  }
  const entity = hasPick ? s.entities[activePick.entity ?? ''] : undefined;
  const prop = hasPick ? map.def.props.find((p) => p.id === activePick.prop) : undefined;
  const hover: HoverInfoVM = {
    actor: actor.id,
    mode: mode.kind,
    target: activePick,
    cover: 'none',
    highGround: false,
    valid: true,
    preview: [],
    cursor: 'default',
    warnings: [],
    reasons: [],
    modifiers: [],
  };
  out.hover = hover;
  if (entity && !armedSelf) {
    hover.title = nameOf(s, entity.id);
    hover.targetHp = { current: shownHp ? shownHp(entity) : entity.hp.current, max: entity.hp.max };
    hover.targetAc = queries.ac(s, entity.id, content);
  }
  if (prop && !armedSelf) hover.title = propName(map, prop.id, content);
  const done = (cursor: CursorKind, reasons: Reason[] = []) => {
    hover.reasons = reasons;
    hover.valid = !reasons.length;
    out.cursor = hover.cursor = hover.valid || cursor === 'busy' ? cursor : 'invalid';
    if (!hover.valid) out.click = [];
    if (turn && out.path) {
      // Trace the approach and jump together, but never a partial move's dashed tail.
      const { points, reachableUpTo } = out.path;
      const route = reachableUpTo === points.length - 1 ? points : points.slice(0, reachableUpTo + 1);
      const risk = knownProvocations(s, actor, route, content, map);
      hover.oaCount = risk.length;
      hover.oaThreatNames = risk.map(({ by }) => nameOf(s, by));
      out.path.warnOA = risk.map(({ at }) => at);
      if (risk.length)
        hover.warnings.push({
          kind: 'opportunityAttack',
          text: { key: 'ui.warning.opportunityAttack' },
          entities: risk.map(({ by }) => by),
          at: out.path.warnOA,
        });
    }
    return out;
  };
  if (s.pendingReaction) return done('busy', [{ code: 'reactionPending' }]);
  if (turn && turn.actorId !== actor.id) return done('busy', [{ code: 'notYourTurn' }]);
  const move = (dest: Vec3, group = false): Command => ({
    t: 'moveTo',
    actor: actor.id,
    dest,
    ...(group ? { group: true } : {}),
  });
  const ground = (p: Vec3) => ({ ...p, y: groundHeightAt(map, p.x, p.z) });
  const showField = (pos: Vec3) => {
    const field = s.combat?.field;
    if (!field) return;
    const at = fieldAt(s, content, actor, pos);
    if (at.wet) hover.preview.push({ key: 'ui.field.wet' });
    if (field.weather === 'eclipse') hover.preview.push({ key: at.light ? 'ui.field.light' : 'ui.field.shadow' });
    for (const w of field.warnings)
      if (previewWarning(s, content, map, w, { id: actor.id, pos }).targets.includes(actor.id))
        hover.warnings.push({ kind: 'hazard', text: warningFormula(w, content.actions[w.action]), at: [pos] });
  };
  const showPath = (plan: PathPlan) => {
    const { length, cost, points } = plan;
    hover.pathLength = length;
    if (turn && Number.isFinite(cost)) hover.movementAfter = budget - cost;
    const reachable = cost <= budget + EPS;
    let upTo = points.length - 1;
    if (!reachable) {
      upTo = 0;
      for (const [i, p] of points.entries())
        if (i > 0 && (adapter.planPath(s, actor.id, p, ctx)?.cost ?? Infinity) <= budget + EPS) upTo = i;
      hover.warnings.push({
        kind: 'notEnoughMovement',
        text: { key: 'ui.warning.notEnoughMovement', params: { need: round(cost), left: round(budget) } },
      });
    }
    out.path = { points, reachableUpTo: upTo, total: length, warnOA: [] };
    hover.path = { length, cost, reachable, remaining: turn ? budget - cost : queries.speed(s, actor.id, content) };
    hover.preview.push({ key: 'ui.preview.walk', params: { m: round(length) } });
    const end = points.at(-1);
    if (end && reachable) showField(end);
    return reachable ? [] : [{ code: 'notEnoughMovement', params: { need: round(cost), left: round(budget) } }];
  };
  const remaining = () => {
    if (hover.path && turn)
      hover.preview.push({ key: 'ui.preview.remaining', params: { m: round(Math.max(0, hover.path.remaining)) } });
  };
  function targeting(a: Creature, choice: ActionChoice, picked: string[], needed: number) {
    const raw = content.actions[choice.action];
    if (!raw) return done('invalid', [{ code: 'unknownAction' }]);
    const def = effectiveAction(raw, choice, a),
      t = def.targeting;
    const selfConfirm = isSelfConfirmAction(def);
    hover.action = { choice, name: actionName(content, def.id) };
    if (needed > 1) hover.targetCount = needed;
    const range = adapter.actionRange(s, a, def, content);
    if (t.type === 'creature' || t.type === 'point' || (t.type === 'area' && t.origin === 'point')) {
      if (
        def.resolution.kind === 'attack' &&
        def.resolution.attack === 'rangedWeapon' &&
        range.normal > 0 &&
        range.normal < range.long - EPS &&
        !out.rangeRings.some((r) => r.kind === 'action' && Math.abs(r.radius - range.normal) < EPS)
      ) {
        out.rangeRings.push({ center: a.pos, radius: range.normal, kind: 'action' });
      }
      const primary = def.id === 'chainLightning' && picked[0] ? s.entities[picked[0]] : undefined;
      const radius = primary ? 9 : range.long;
      if (
        Number.isFinite(radius) &&
        !out.rangeRings.some((r) => r.kind === 'action' && Math.abs(r.radius - radius) < EPS)
      )
        out.rangeRings.push({ center: primary?.pos ?? castFrom ?? a.pos, radius, kind: 'action' });
    }
    if (def.id === 'dash' || def.id === 'cunningDash') {
      const speed = queries.speed(s, a.id, content);
      const nextRadius = (Number.isFinite(budget) ? budget : speed) + speed;
      if (!out.rangeRings.some((r) => r.kind === 'move' && Math.abs(r.radius - nextRadius) < EPS))
        out.rangeRings.push({ center: a.pos, radius: nextRadius, kind: 'move' });
    }
    for (const eid of new Set(picked)) {
      if (!out.highlights.some((h) => h.entity === eid)) out.highlights.push({ entity: eid, kind: 'target' });
    }
    if (a.concentration && def.spell?.concentration) {
      hover.warnings.push({
        kind: 'breaksConcentration',
        text: {
          key: 'ui.warning.breaksConcentration',
          params: { action: actionName(content, a.concentration.actionId) },
        },
      });
    }
    let spec: TargetSpec = {};
    // Entity colliders can still be interpolating; resolve a blast at the
    // same combat position whether picked on the board or via a portrait.
    const point = (t.type === 'area' ? entity?.pos : undefined) ?? activePick.point ?? entity?.pos ?? prop?.pos;
    const centers = mode.kind === 'targeting' ? mode.points : undefined;
    if (centers) {
      const candidate = point && ground(point);
      const points = candidate && centers.length < needed ? [...centers, candidate] : centers;
      spec = { points };
      if (points.length > centers.length) out.addPoint = candidate;
    } else if (selfConfirm) {
      spec = {};
    } else if (t.type === 'creature') {
      if (entity) spec = { entities: [...picked, entity.id] };
      else if (def.id === 'steelWindStrike' && picked.length && point && !prop)
        spec = { entities: picked, point: ground(point) };
      else if (prop) spec = { props: [prop.id], ...(picked.length ? { entities: picked } : {}) };
      else return done('invalid', [{ code: 'noTarget' }]);
    } else if (point) spec = { point: ground(point) };
    if (spec.entities) {
      hover.healing = healingPlan(s, def, spec.entities);
      if (hover.healing) spec.healing = hover.healing.allocation;
    }
    let from = castFrom ?? a.pos;
    let castState = castFrom ? atPosition(s, a, castFrom) : s;
    let plan = adapter.planTargets(castState, a.id, def, spec, ctx, choice);
    const base = adapter.actionReasons(castState, a.id, def.id, content, choice, ctx.map);
    let reasons = [...base, ...plan.reasons.filter((r) => !base.some((b) => b.code === r.code))];
    if (castFrom) {
      if (!plannedWalk) return done('invalid', [{ code: 'noPath' }]);
      reasons.push(...showPath(plannedWalk));
      out.click.push(move(castFrom));
    }
    const target = t.type === 'creature' ? entity : undefined;
    if (
      target &&
      !picked.length &&
      needed === 1 &&
      base.length === 0 &&
      canCompareShots(s, a, choice, target, content)
    ) {
      hover.canCompareShots = true;
    }
    const isPointSpec = t.type === 'point' || (t.type === 'area' && t.origin === 'point');
    if (
      !comparingShots &&
      !castFrom &&
      reasons.length &&
      reasons.every((r) => ['tooFar', 'outOfRange', 'noLineOfSight'].includes(r.code))
    ) {
      if (target) {
        const walk = adapter.approach(s, a.id, def, target.id, ctx, choice);
        if (walk) {
          const afterMove = atPosition(s, a, walk.dest);
          const allOk =
            !picked.length ||
            adapter.planTargets(afterMove, a.id, def, { entities: [...picked, target.id] }, ctx, choice).reasons
              .length === 0;
          if (allOk) {
            from = walk.dest;
            reasons = showPath(walk);
            out.click.push(move(walk.dest));
          }
        }
      } else if (isPointSpec && spec.point) {
        const walk = approachPointForSpec(s, a, def, spec, range.long, budget, ctx, choice);
        if (walk) {
          from = walk.dest;
          reasons = showPath(walk);
          out.click.push(move(walk.dest));
        }
      }
    }
    if (from !== a.pos && !castFrom) {
      castState = atPosition(s, a, from);
      plan = adapter.planTargets(castState, a.id, def, spec, ctx, choice);
      reasons.push(...plan.reasons);
    }
    for (const { code } of reasons) {
      if (code === 'tooFar' || code === 'outOfRange')
        hover.warnings.push({ kind: 'outOfRange', text: { key: 'ui.warning.outOfRange', params: { m: range.long } } });
      if (code === 'noLineOfSight')
        hover.warnings.push({ kind: 'noLineOfSight', text: { key: 'ui.warning.noLineOfSight' } });
    }
    const attack = target && attackPreview(castState, { ...a, pos: from }, target, def, ctx, choice.itemId);
    if (attack?.weapon?.def) {
      hover.weapon = {
        name: { key: attack.weapon.def.name },
        ...(attack.weapon.itemId ? { itemId: attack.weapon.itemId } : {}),
        thrown:
          def.id === 'throw' ||
          Boolean(attack.weapon.def.weapon?.properties.includes('thrown') && attack.kind === 'rangedWeapon'),
        kind: attack.kind === 'rangedWeapon' ? 'ranged' : 'melee',
      };
    } else if (def.spell) {
      hover.weapon = { name: actionName(content, def.id), kind: 'spell' };
    } else {
      const wDisp = weaponDisplayForAction(s, content, a, def, choice.itemId);
      if (wDisp) {
        hover.weapon = {
          ...wDisp,
          kind: def.resolution.kind === 'attack' && def.resolution.attack === 'rangedWeapon' ? 'ranged' : 'melee',
        };
      }
    }
    const res = def.resolution;
    const area = t.type === 'area';
    const focus = target?.id ?? (entity && plan.targets.includes(entity.id) ? entity.id : plan.targets[0]);
    const applied: ActiveModifier[] = [];
    const alliesInArea =
      t.type === 'area'
        ? plan.targets.filter((id) => {
            const x = s.entities[id];
            return x && x.life.state !== 'dead' && relationOf(a, x) === 'ally';
          })
        : [];
    const protectedCount = alliesInArea.length
      ? queries.protectedAllyCount(s, a.id, content, def, choice.slotLevel)
      : 0;
    if (attack && target) {
      const { cover, coverAc, elevation, long, pinned, heavy, chance } = attack;
      hover.hitChance = chance;
      hover.cover = cover;
      hover.highGround = elevation > 0;
      if (pinned) hover.pinned = true;
      if (heavy) hover.heavyDisadvantage = true;
      if (coverAc && cover !== 'none')
        hover.modifiers.push({
          label: { key: `rules.glossary.cover.${cover}.name` },
          ref: { kind: 'rule', id: `cover.${cover}` },
          value: coverAc,
        });
      if (elevation)
        hover.modifiers.push({
          label: { key: elevation > 0 ? 'rules.roll.highGround' : 'rules.roll.lowGround' },
          ref: { kind: 'rule', id: 'highGround' },
          value: elevation,
        });
      if (attack.fog) hover.modifiers.push({ label: { key: 'ui.mod.fog' }, mode: 'disadvantage' });
      if (long) {
        hover.modifiers.push({ label: { key: 'ui.mod.longRange' }, mode: 'disadvantage' });
        hover.warnings.push({ kind: 'longRange', text: { key: 'ui.warning.longRange' } });
      }
      if (pinned) {
        hover.modifiers.push({ label: { key: 'ui.mod.pinned' }, mode: 'disadvantage' });
      }
      if (heavy) {
        hover.modifiers.push({ label: { key: 'ui.mod.heavy' }, mode: 'disadvantage' });
      }
      applied.push(...attack.applied);
    }
    const saveFor = (id: string | undefined) => {
      if (res.kind !== 'save') return;
      const dc = adapter.dcOf(castState, a.id, res.dc, content);
      const victim = id ? castState.entities[id] : undefined;
      const ability =
        res.orAbility &&
        id &&
        queries.saveBonus(castState, id, content, res.orAbility) >
          queries.saveBonus(castState, id, content, res.ability)
          ? res.orAbility
          : res.ability;
      const cover =
        ability === 'dex' && victim && def.id !== 'sacredFlame'
          ? coverBonus(coverAgainst(castState, ctx.map, plan.origin, victim, [a.id]))
          : 0;
      if (cover && id === focus && !area)
        hover.modifiers.push({
          label: { key: cover === 5 ? 'rules.glossary.cover.threeQuarters.name' : 'rules.glossary.cover.half.name' },
          value: cover,
        });
      const protectedAlly = id && alliesInArea.slice(0, protectedCount).includes(id);
      const failChance = protectedAlly
        ? 0
        : id
          ? queries.saveFailureChance(
              castState,
              id,
              content,
              ability,
              dc,
              cover,
              def.id,
              a.id,
              !area && id === focus ? applied : [],
            )
          : 1 - successChance(0, dc, 'normal');
      if (id === focus) hover.save = { ability, dc, failChance };
      const tagsOf = (c: Creature) => [
        ...(content.creatures[c.templateId]?.tags ?? []),
        ...collectModifiers(s, c.id, content, { unconditionalOnly: true }).flatMap(({ mod }) =>
          mod.m === 'tag' ? mod.tags : [],
        ),
      ];
      const victimTags = victim ? tagsOf(victim) : [];
      const half =
        def.outcomes.onSaveSuccess === 'half' || (def.spell?.level === 0 && tagsOf(a).includes('potentCantrip'));
      const evasion =
        half &&
        ability === 'dex' &&
        victim?.life.state === 'alive' &&
        !activeStatusIds(victim, content, s).has('incapacitated') &&
        victimTags.includes('evasion');
      const warded = spellCircle(def) !== undefined && victimTags.includes('circleWard');
      const factor = protectedAlly
        ? 0
        : evasion
          ? failChance / 2
          : failChance + (half && !warded ? (1 - failChance) / 2 : 0);
      return { chance: failChance, factor };
    };
    const focusSave = saveFor(focus);
    for (const entry of applied) {
      const { mod, source, owner } = entry;
      const label = { key: entry.label };
      const ref =
        source.kind === 'status'
          ? { kind: 'status' as const, id: source.id, instanceId: source.instanceId, on: owner }
          : undefined;
      if (mod.m === 'rollMode') hover.modifiers.push({ label, ref, mode: mod.mode });
      if (mod.m === 'rollBonus') {
        if (typeof mod.value === 'object' && 'dice' in mod.value)
          hover.modifiers.push({ label, ref, dice: mod.value.dice });
        else
          hover.modifiers.push({
            label,
            ref,
            value:
              levelFactor(entry) *
              evaluateValue(mod.value, { state: s, content, roles: { self: owner, source: source.entity } }),
          });
      }
    }
    const dmg = damageOf(castState, content, a.id, def, focus, choice.slotLevel, choice.itemId);
    const forecast = (id: string | undefined, count: number) => {
      const victim = id ? castState.entities[id] : undefined;
      const hit =
        id === focus
          ? attack
          : victim && attackPreview(castState, { ...a, pos: from }, victim, def, ctx, choice.itemId);
      const save = id === focus ? focusSave : saveFor(id);
      const chance = save?.chance ?? hit?.chance ?? 1;
      const factor = (save?.factor ?? chance) * (hit?.count ?? 1);
      const parts = damageComponentsOf(castState, content, a.id, def, id, choice.slotLevel, choice.itemId);
      if (!parts) return { chance };
      let expected = 0;
      for (const part of parts) {
        const r = id ? resistanceOf(castState, id, part.type, content, a.id, { action: def.id }) : undefined;
        if (id === focus && r?.fieldCause) {
          hover.modifiers.push({ label: { key: `ui.field.${r.fieldCause}` } });
          if (r.resist && r.vulnerable) hover.modifiers.push({ label: { key: 'ui.field.both' } });
        }
        const mult = r?.immune ? 0 : (r?.resist ? 0.5 : 1) * (r?.vulnerable ? 2 : 1);
        const critBonus = hit ? hit.crit * hit.count * part.critDiceAvg : 0;
        expected += Math.max(0, part.avg * factor + critBonus) * mult * count;
      }
      return { chance, expected };
    };
    if ((area || needed > 1) && (dmg || res.kind === 'save')) {
      const counts = new Map<string, number>();
      for (const id of plan.targets) counts.set(id, (counts.get(id) ?? 0) + 1);
      const rows = [...counts].map(([id, count]) => ({ id, name: nameOf(s, id), count, ...forecast(id, count) }));
      const total = rows.reduce((sum, row) => sum + (row.expected ?? 0), 0);
      hover.forecast = { kind: area ? 'area' : 'volley', rows, ...(dmg ? { total } : {}) };
      if (dmg) hover.expectedDamage = { ...dmg, expected: total };
    } else if (dmg) hover.expectedDamage = { ...dmg, expected: forecast(focus, 1).expected ?? 0 };
    hover.heal = healOf(s, content, a.id, def, choice.slotLevel);
    const kind = reasons.length ? 'invalid' : 'target';
    if (selfConfirm) {
      out.highlights.push({ entity: a.id, kind });
      hover.selfSummary = selfSummaryFor(s, a, def, ctx, budget, plan.targets.length);
    }
    if (t.type === 'area') {
      out.aoe = {
        shape: t.shape,
        origin: plan.origin,
        // Self-directed beams start at chest height, not at the caster's feet.
        // Project the same target-center cross-section onto the terrain.
        ...(t.origin === 'self' && (t.shape === 'line' || t.shape === 'cone')
          ? { sampleHeight: TARGET_CENTER_HEIGHT }
          : {}),
        dir: plan.dir,
        size: plan.size ?? toMeters(t.size),
        width: t.width ? toMeters(t.width) : undefined,
        valid: !reasons.length,
        affected: plan.targets,
      };
      if (plan.areas) {
        out.aoe.points = plan.areas.map((area) => area.origin);
        const overlay = out.aoe;
        out.aoes = plan.areas.map(({ origin, targets }, i) => ({
          ...overlay,
          origin,
          affected: targets,
          valid: i < (centers?.length ?? 0) || overlay.valid,
        }));
      }
      for (const eid of plan.targets) out.highlights.push({ entity: eid, kind });
      const allies = alliesInArea.slice(protectedCount);
      if (allies.length && def.tags.includes('harmful'))
        hover.warnings.push({ kind: 'friendlyFire', text: { key: 'ui.warning.friendlyFire' }, entities: allies });
    } else if (t.type === 'point') {
      out.markers.push({ at: plan.origin, kind: reasons.length ? 'invalid' : 'jumpArc' });
      if (turn && !reasons.length && (def.id === 'jump' || def.id === 'jumpBonus')) {
        const points = [...(out.path?.points ?? [from]), plan.origin];
        const total = (out.path?.total ?? 0) + flatDistance(from, plan.origin);
        out.path = { points, reachableUpTo: points.length - 1, total, warnOA: [] };
      }
    } else if (!selfConfirm && entity) out.highlights.push({ entity: entity.id, kind });
    else if (!selfConfirm && prop) out.highlights.push({ prop: prop.id, kind });
    const verb = def.spell
      ? 'cast'
      : res.kind === 'attack' && res.attack === 'rangedWeapon'
        ? 'shoot'
        : def.tags.includes('attack')
          ? 'strike'
          : 'use';
    hover.preview.push({ key: `ui.preview.${verb}`, params: { action: actionName(content, def.id) } });
    remaining();
    if (def.id === 'steelWindStrike') {
      hover.preview.push({ key: 'ui.preview.steelLanding' });
      if (spec.point) out.markers.push({ at: spec.point, kind: reasons.length ? 'invalid' : 'jumpArc' });
    }
    if (centers) {
      if (reasons.length) delete out.addPoint;
    } else if (
      !reasons.length &&
      target &&
      (needed > picked.length + 1 || hover.healing || def.id === 'steelWindStrike')
    ) {
      out.addTarget = target.id;
      if (from !== a.pos) out.castFrom = from;
      out.click = [];
    } else out.click.push({ t: 'useAction', actor: a.id, ...choice, targets: spec });
    return done(def.spell ? 'cast' : def.tags.includes('harmful') ? 'attack' : 'use', reasons);
  }
  if (mode.kind === 'targeting') return targeting(actor, mode.choice, mode.picked, mode.needed);
  const walkUp = (pos: Vec3, r: number) => {
    if (flatDistance(actor.pos, pos) <= r && Math.abs(actor.pos.y - pos.y) < 1) return true;
    const walk = approachPoint(s, actor, pos, r, ctx, (d) => Math.abs(d.y - pos.y) < 1);
    if (!walk || showPath(walk).length) return false;
    out.click.push(move(walk.dest));
    return true;
  };
  if (entity && mode.kind === 'select') {
    const rel = relationOf(actor, entity);
    out.highlights.push({ entity: entity.id, kind: rel === 'self' ? 'ally' : rel });
    const canSwitchAlly =
      !!turn &&
      !s.pendingReaction &&
      entity.id !== actor.id &&
      entity.life.state === 'alive' &&
      !s.combat?.groupDone?.includes(entity.id) &&
      sharedTurnGroup(s).includes(entity.id);
    if (turn ? rel === 'self' || canSwitchAlly : s.party.members.includes(entity.id)) {
      out.select = entity.id;
      return done('default');
    }
    if (entity.life.state === 'dead' && !turn) {
      if (creatureDistance(actor, entity) <= BASE_REACH) out.loot = { entity: entity.id };
      else if (walkUp(entity.pos, 2))
        out.click.push({ t: 'interact', verb: 'loot', actor: actor.id, target: { entity: entity.id } });
      else return done('invalid', [{ code: 'noPath' }]);
      hover.preview.push({ key: 'ui.preview.loot' });
      return done('loot');
    }
    if (rel === 'enemy' && turn && entity.life.state !== 'dead' && !isBanished(s, entity, content)) {
      const action = pickDefaultAttack(s, actor, entity, ctx);
      if (action) return targeting(actor, { action: action.id }, [], 1);
    }
    if (rel === 'neutral' && !turn) {
      if (!walkUp(entity.pos, 2)) return done('invalid', [{ code: 'noPath' }]);
      hover.preview.push({ key: 'ui.preview.talk', params: { who: nameOf(s, entity.id) } });
      out.click.push({ t: 'interact', actor: actor.id, target: { entity: entity.id }, verb: 'talk' });
      return done('talk');
    }
    out.inspect = entity.id;
    return done('default');
  }
  let dest = activePick.point ?? prop?.pos;
  let climb = false;
  if (prop && mode.kind === 'select' && prop.interact?.length) {
    const st = { ...prop.state, ...s.props[prop.id] };
    if (st.destroyed) return done('invalid', [{ code: 'propDestroyed' }]);
    out.highlights.push({ prop: prop.id, kind: 'interactable' });
    const device = previewDevice(s, content, actor, prop.id, map);
    if (device) {
      hover.preview.push({ key: `ui.field.${device.device.kind}` });
      if (!device.ok && device.reason !== 'outOfRange')
        return done('invalid', [{ code: device.reason ?? 'invalidTarget' }]);
      if (device.exit) {
        out.markers.push({ at: device.exit, kind: 'moveDest' });
        showField(device.exit);
      }
      if (!device.inReach) {
        const walk = approachPoint(
          s,
          actor,
          prop.pos,
          BASE_REACH + footprintRadius(actor.size) - 0.05,
          ctx,
          (d) => distanceToPoint({ ...actor, pos: d }, prop.pos) <= BASE_REACH + EPS,
        );
        if (!walk) return done('invalid', [{ code: 'noPath' }]);
        const reasons = showPath(walk);
        if (reasons.length) return done('invalid', reasons);
        // Stop at the handle. A reaction, forced movement or a newly occupied exit needs fresh confirmation.
        out.click.push(move(walk.dest));
        return done('move');
      }
      out.click.push({ t: 'interact', actor: actor.id, target: { prop: prop.id }, verb: 'use' });
      return done('use');
    }
    if (prop.interact.includes('climb')) {
      const link = map.def.climbLinks
        ?.filter((l) => l.kind === 'ladder')
        .sort((x, y) => flatDistance(x.from, prop.pos) - flatDistance(y.from, prop.pos))[0];
      if (link) {
        dest = actor.pos.y > (link.from.y + link.to.y) / 2 ? link.from : link.to;
        climb = true;
      }
    } else {
      const hasKey = actor.inventory.some((id) =>
        content.items[s.items[id]?.defId ?? '']?.key?.props.includes(prop.id),
      );
      const verb =
        st.locked && !hasKey
          ? 'pickLock'
          : prop.interact.includes('open')
            ? 'open'
            : prop.interact.includes('loot')
              ? 'loot'
              : 'use';
      if (!prop.interact.includes(verb)) return done('invalid', [{ code: 'locked' }]);
      if (
        distanceToPoint(actor, prop.pos) > BASE_REACH &&
        !walkUp(prop.pos, BASE_REACH + footprintRadius(actor.size) - 0.05)
      )
        return done('invalid', [{ code: 'noPath' }]);
      if (st.open && !st.locked && prop.interact.includes('loot') && !out.click.length) {
        out.loot = { prop: prop.id };
        hover.preview.push({ key: 'ui.preview.loot' });
        return done('loot');
      }
      if (verb === 'pickLock') {
        const bonus = queries.checkBonus(s, actor.id, content, 'dex', 'sleightOfHand'),
          dc = prop.lockDc ?? 10;
        hover.preview.push({
          key: 'ui.preview.pickLock',
          params: { dc, chance: Math.round(successChance(bonus, dc, 'normal') * 100) },
        });
      } else if (verb !== 'use') hover.preview.push({ key: `ui.preview.${verb}` });
      out.click.push({ t: 'interact', actor: actor.id, target: { prop: prop.id }, verb });
      return done(verb);
    }
  }
  if (!dest) return done('default');
  dest = ground(dest);
  const walkable = isWalkableCell(map, dest);
  const groundMove = !!turn && !activePick.entity && !activePick.prop && !climb && walkable;
  const goal = dest;
  let path = adapter.planPath(s, actor.id, dest, ctx, groundMove);
  if (!path && !climb && (!groundMove || flatDistance(actor.pos, dest) <= budget + EPS)) {
    const snapped = snapWalkableDest(s, actor, dest, ctx);
    if (snapped) {
      dest = snapped.dest;
      path = snapped.path;
    }
  }
  if (groundMove && (!path || path.cost > budget + EPS)) {
    const partial = partialMove(s, actor, map, ctx, goal, path, budget);
    if (partial) {
      // Warnings, fields and movement costs are for the executed prefix only.
      // The dashed tail is presentation data, never passed to moveTo.
      showPath(partial.plan);
      if (out.path) {
        out.path.points = [...partial.plan.points, ...partial.tail];
        out.path.total = path?.length ?? partial.plan.length + flatDistance(partial.dest, goal);
      }
      out.markers.push({ at: partial.dest, kind: 'moveDest' });
      hover.preview.push({ key: 'ui.preview.partialMove' });
      remaining();
      out.click.push(move(partial.dest));
      return done('move');
    }
  }
  const reasons = path && Number.isFinite(path.cost) ? showPath(path) : [{ code: 'noPath' }];
  // Heightfield top hits include solid pillars. A ground glyph there can
  // fill the viewport at near range; retain the invalid cursor and reason.
  if (!reasons.length || walkable || climb)
    out.markers.push({ at: dest, kind: reasons.length ? 'invalid' : 'moveDest' });
  if (climb) hover.preview.push({ key: 'ui.preview.climb' });
  remaining();
  out.click.push(move(dest, !turn));
  return done(climb ? 'climb' : 'move', reasons);
}
