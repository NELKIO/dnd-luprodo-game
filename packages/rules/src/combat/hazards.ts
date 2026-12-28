/**
 * Поверхности, облака и разрушаемые объекты карты (документ 11 §8 «hazards», `homerules-bg3style`).
 *
 * - Существо «в поверхности», если его след задевает круг поверхности (как предикат `inHazard`): земля — по высоте
 *   не дальше 1 м, облако — в пределах радиуса.
 * - Эффекты поверхности (`onEnter`, `onTurnStart`, `onTurnEnd`) исполняются с ролями `target` — существо в
 *   поверхности, `self` и `source` — владелец (кто создал; без владельца — само существо).
 * - Вход: при перемещении своим ходом — в точке пути, где след впервые задел поверхность (конвейер движения);
 *   при принудительном перемещении и телепорте — по событию `moved`. Поверхность, созданная под существом,
 *   входом не считается.
 * - Срок: `HazardDef.duration` (раунды; минуты × 10) задаёт `expiresAtRound` при создании и превращении, если его
 *   не задал эффект; `expireHazards` в начале раунда убирает истёкшие.
 * - Огонь поджигает (`transform ignite`): урон огнём по существу — поверхности под его следом; огненная область —
 *   поверхности, которые она задевает. Масло/жир → горящая поверхность — правило пака (BG3-стиль).
 * - Объекты (`PropDef.breakable`): атака против КД объекта, урон уменьшает хиты; `breakOn` (тип урона или урон
 *   не меньше N) или 0 хитов — объект разрушен: событие `prop` (`explode`, если есть `burst`, иначе `break`),
 *   розыгрыш `burst` в точке объекта без действующего существа (источник — разрушивший), затем поверхность
 *   `MapProp.hazardOnBreak` радиусом 1,5 м. Объекты не получают урон ядом и психической энергией.
 */
import { damageEffect } from '../effects/handlers/damage';
import { douseRainFires } from '../effects/handlers/hazard';
import { isTeleportBlocked } from '../effects/handlers/move';
import { isProtectedNeutralNpc } from '../effects/life';
import { emit } from '../events/emit';
import { toMeters } from '../math/abilities';
import { isBanished, isEnclosedSphere } from '../modifiers/collect';
import { addUsage, usageOf } from '../pipeline/economy';
import { provokeAlong } from '../pipeline/reactions';
import { runEffects } from '../pipeline/run';
import type { Session } from '../pipeline/session';
import { checkStealthReveal, checkStealthRevealByObserver } from '../pipeline/stealth';
import { circleInArea, EPS, mapProp, type ResolvedArea } from '../pipeline/targets';
import { flatDistance, footprintRadius } from '../spatial/footprint';
import { mapView } from '../spatial/mapView';
import { canLand } from '../spatial/nav';
import {
  canDisintegrateWall,
  globeBlocksHazard,
  solidWallBlocks,
  stonePanel,
  wallBlocks,
  wallHeight,
} from '../spatial/walls';
import { applyStatus, removeStatusInstance } from '../statuses/apply';
import { endConcentration } from '../statuses/concentration';
import { resolveDuration } from '../statuses/duration';
import { endStatusesOnEvent } from '../statuses/tick';
import type { ContentBundle } from '../types/content';
import type { DamageType, EntityId, Vec3 } from '../types/core';
import type { GameEvent } from '../types/events';
import type { CompiledMap } from '../types/map';
import type { Creature, GameState, HazardInstance } from '../types/state';
import { absentFromMap, inNullField, syncControl } from './antimagic';
import { pulseAuras } from './auras';
import { cancelLostOwner } from './fieldPatterns';
import { flying } from './fieldQueries';
import { releaseGrapples } from './grapple';
import { pulseGuardians } from './guardians';
import { cloudkillDestination, qa5VolumeContact, sweptCloudContact, syncElementalRestraint } from './qa5';
import { escapeCages, isCage } from './seventh';

/** Шаг выборки пути (м). */
const STEP = 0.05;
/** Радиус поверхности от разрушенного объекта (м). */
export const BREAK_HAZARD_RADIUS = 1.5;

const WALL_HEIGHT_HAZARDS = new Set(['wallOfStone', 'wallOfIce', 'wallOfForce', 'frigidAir', 'bladeBarrier']);
const PROP_HAZARDS = new Set([
  'wallOfStone',
  'wallOfIce',
  'bonesOfTheEarth',
  'wallOfForce',
  'forcecage',
  'forcecageBox',
]);

const GATE_DIRS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [Math.SQRT1_2, Math.SQRT1_2],
  [-Math.SQRT1_2, Math.SQRT1_2],
  [Math.SQRT1_2, -Math.SQRT1_2],
  [-Math.SQRT1_2, -Math.SQRT1_2],
];

/** Запоминает парный портал прибытия для конкретного события телепортации `arcaneGate` (защита от пинг-понга). */
const gateArrivalSkip = new WeakMap<Session, Map<number, string>>();

function snapshot(h: HazardInstance): HazardInstance {
  return {
    ...h,
    center: { ...h.center },
    ...(h.end ? { end: { ...h.end } } : {}),
    ...(h.castFrom ? { castFrom: { ...h.castFrom } } : {}),
  };
}

/** Расстояние в плоскости XZ от точки (px, pz) до отрезка (ax, az)–(bx, bz). */
export function pointToSegmentDist2D(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const t = len2 > EPS ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2)) : 0;
  const cx = ax + t * dx;
  const cz = az + t * dz;
  return Math.sqrt((px - cx) ** 2 + (pz - cz) ** 2);
}

/** Проверяет пересечение куба `web` с кругом `(center, radius)` на той же высоте (включая углы). */
export function webCubeOverlap(h: HazardInstance, center: Vec3, radius: number): boolean {
  const dx = Math.max(0, Math.abs(center.x - h.center.x) - h.radius);
  const dz = Math.max(0, Math.abs(center.z - h.center.z) - h.radius);
  return Math.abs(center.y - h.center.y) <= h.radius && Math.sqrt(dx * dx + dz * dz) <= radius + EPS;
}

const FLOOR_HAZARDS = new Set([
  'earthquake',
  'grease',
  'vines',
  'spikeGrowth',
  'icyGround',
  'whirlpool',
  'blackTentacles',
  'iceShards',
  'earthRubble',
]);

/** Задевает ли след существа (в точке `pos`) поверхность. При переданном `state` учитывает купол `globeOfInvulnerability`. */
export function touchesHazard(
  c: Pick<Creature, 'size'> & Partial<Pick<Creature, 'statuses'>>,
  pos: Vec3,
  h: HazardInstance,
  content: ContentBundle,
  state?: GameState,
): boolean {
  if (c.statuses?.some((s) => s.statusId === 'banished' || s.statusId === 'maze')) return false;
  if (
    state &&
    (globeBlocksHazard(state, h, pos) ||
      ((h.spellLevel !== undefined || h.concentrationOf || content.actions[h.hazard]?.spell) &&
        inNullField(state, pos, c.size)))
  )
    return false;
  const layer = content.hazards[h.hazard]?.layer;
  // Flight avoids floor contact, not vertical beams, walls or volumes.
  if (layer === 'ground' && FLOOR_HAZARDS.has(h.hazard) && c.statuses && flying({ statuses: c.statuses }, content))
    return false;
  const dy = Math.abs(pos.y - h.center.y);
  const r = footprintRadius(c.size);
  if (h.hazard === 'globeOfInvulnerability') {
    const dx = pos.x - h.center.x;
    const dz = pos.z - h.center.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz) <= h.radius + r + EPS;
  }
  if (h.hazard === 'bonesOfTheEarth') {
    const topY = h.center.y + wallHeight(h);
    return pos.y >= h.center.y - 1 && pos.y <= topY + EPS && flatDistance(pos, h.center) <= h.radius + r + EPS;
  }
  if (h.shape === 'line' && h.end) {
    const halfWidth = (h.width ?? 1.5) / 2;
    const maxDy = WALL_HEIGHT_HAZARDS.has(h.hazard)
      ? h.hazard === 'frigidAir'
        ? toMeters({ ft: 10 })
        : wallHeight(h)
      : 6;
    return (
      dy <= maxDy + EPS &&
      pointToSegmentDist2D(pos.x, pos.z, h.center.x, h.center.z, h.end.x, h.end.z) <= halfWidth + r + EPS
    );
  }
  if (h.shape === 'ring') {
    const halfWidth = (h.width ?? 1.5) / 2;
    const maxDy = WALL_HEIGHT_HAZARDS.has(h.hazard) ? wallHeight(h) : 6;
    return dy <= maxDy + EPS && Math.abs(flatDistance(pos, h.center) - h.radius) <= halfWidth + r + EPS;
  }
  const spellTouch = qa5VolumeContact(c, pos, h);
  if (spellTouch !== undefined) return spellTouch;
  if (h.hazard === 'reverseGravity' || h.hazard === 'whirlwind' || h.hazard === 'conjureCelestial')
    return (
      pos.y >= h.center.y - 1 &&
      pos.y <= h.center.y + toMeters({ ft: h.hazard === 'reverseGravity' ? 100 : 60 }) + EPS &&
      flatDistance(pos, h.center) <= h.radius + r + EPS &&
      (!state || !wallBlocks(state, content, h.center, pos, 'blocksProjectiles'))
    );
  if (h.hazard === 'moonbeam')
    return (
      pos.y >= h.center.y - 1 && pos.y <= h.center.y + 12 + EPS && flatDistance(pos, h.center) <= h.radius + r + EPS
    );
  if (h.hazard === 'web' || h.shape === 'cube') return webCubeOverlap(h, pos, r);
  return flatDistance(pos, h.center) <= h.radius + r + EPS && dy <= (layer === 'cloud' ? h.radius : 1);
}

const ONCE_PER_TURN_HAZARDS = new Set([
  'wallOfFire',
  'blackTentacles',
  'sickeningRadiance',
  'bladeBarrier',
  'wallOfIce',
  'frigidAir',
]);

export function isOncePerTurnHazard(hazardId: string, content: ContentBundle): boolean {
  return content.hazards[hazardId]?.oncePerTurn === true || ONCE_PER_TURN_HAZARDS.has(hazardId);
}

// Keep zone-bound statuses (voidHunger blindness, blackTentacles restrained, waterySphereEngulfed, pillarPinned, elementalRestraint) in sync with position.
export function syncVoidBlindness(s: GameState, c: Creature, content: ContentBundle, out: GameEvent[]) {
  for (const h of s.hazards) {
    if (h.hazard !== 'voidHunger' || !h.concentrationOf || !content.statuses.blinded) continue;
    const inside = touchesHazard(c, c.pos, h, content, s);
    const status = c.statuses.find((x) => x.params?.cloud === h.id);
    if (status && !inside) removeStatusInstance(s, c.id, status.id, content, out);
    if (!status && inside && c.life.state === 'alive')
      applyStatus(
        s,
        c.id,
        'blinded',
        { sourceId: h.concentrationOf, concentrationOf: h.concentrationOf, params: { cloud: h.id } },
        content,
        out,
      );
  }
  for (const inst of [...c.statuses]) {
    if (!c.statuses.includes(inst)) continue;
    if (inst.statusId === 'gravitySuspended' || inst.statusId === 'whirlwindCaught') {
      const zone = inst.statusId === 'gravitySuspended' ? 'reverseGravity' : 'whirlwind';
      const inside = s.hazards.some(
        (h) => h.hazard === zone && h.ownerId === inst.sourceId && touchesHazard(c, c.pos, h, content, s),
      );
      if (!inside) removeStatusInstance(s, c.id, inst.id, content, out);
    } else if (inst.statusId === 'waterySphereEngulfed') {
      const stillIn = s.hazards.some(
        (h) =>
          h.hazard === 'waterySphere' &&
          (h.ownerId === inst.sourceId || h.concentrationOf === inst.sourceId) &&
          touchesHazard(c, c.pos, h, content, s),
      );
      if (!stillIn) removeStatusInstance(s, c.id, inst.id, content, out);
    } else if (inst.statusId === 'restrained' && inst.concentrationOf) {
      const bt = s.hazards.find(
        (h) =>
          (h.hazard === 'web' || h.hazard === 'blackTentacles' || h.hazard === 'waterySphere') &&
          (h.concentrationOf === inst.concentrationOf || h.ownerId === inst.sourceId),
      );
      if (bt && !touchesHazard(c, c.pos, bt, content, s)) {
        removeStatusInstance(s, c.id, inst.id, content, out);
      }
    } else if (inst.statusId === 'pillarPinned') {
      const pillarId = typeof inst.params?.pillar === 'string' ? inst.params.pillar : undefined;
      const stillOn = s.hazards.some(
        (h) =>
          h.hazard === 'bonesOfTheEarth' &&
          (!pillarId || h.id === pillarId) &&
          flatDistance(c.pos, h.center) <= h.radius + footprintRadius(c.size) + EPS &&
          Math.abs(c.pos.y - (h.center.y + wallHeight(h))) <= 1.2,
      );
      if (!stillOn) removeStatusInstance(s, c.id, inst.id, content, out);
    }
  }
  syncElementalRestraint(s, c, content, out);
}

export function moveHazard(
  s: GameState,
  session: Session,
  owner: EntityId,
  hazardId: string,
  point: Vec3,
  out: GameEvent[],
  triggerOnEnter = true,
) {
  const h = s.hazards.find((x) => x.hazard === hazardId && (x.concentrationOf === owner || x.ownerId === owner));
  if (!h) return;
  const alreadyTouching = new Set<EntityId>();
  for (const c of Object.values(s.entities))
    if (touchesHazard(c, c.pos, h, session.content, s)) alreadyTouching.add(c.id);
  const oldCenter = { ...h.center };
  const dx = point.x - h.center.x;
  const dy = point.y - h.center.y;
  const dz = point.z - h.center.z;
  h.center = { ...point };
  if (h.end) h.end = { x: h.end.x + dx, y: h.end.y + dy, z: h.end.z + dz };
  emit(s, out, { t: 'hazard', op: 'changed', hazard: snapshot(h) });
  if (triggerOnEnter) {
    for (const c of Object.values(s.entities))
      if (
        !alreadyTouching.has(c.id) &&
        (touchesHazard(c, c.pos, h, session.content, s) ||
          ((h.hazard === 'cloudkill' || h.hazard === 'incendiaryCloud') && sweptCloudContact(c, oldCenter, h)))
      )
        runHazard(s, session, h, c.id, 'onEnter', out);
  }
}

export function moveMoonbeam(s: GameState, session: Session, owner: EntityId, point: Vec3, out: GameEvent[]) {
  moveHazard(s, session, owner, 'moonbeam', point, out, true);
}

export function gateDestination(
  draft: GameState,
  content: ContentBundle,
  map: CompiledMap | undefined,
  c: Creature,
  target: Vec3,
): Vec3 | undefined {
  if (isTeleportBlocked(draft, c, target, content)) return;
  const r = footprintRadius(c.size);
  const view = map ? mapView(map, draft) : undefined;
  const others = Object.values(draft.entities).filter(
    (o) => o.id !== c.id && !o.fled && o.life.state !== 'dead' && !absentFromMap(draft, o),
  );
  const isClear = (p: Vec3): boolean => {
    if (view && !canLand(view, p, r)) return false;
    if (solidWallBlocks(draft, p, p, r) || isTeleportBlocked(draft, c, p, content)) return false;
    return !others.some(
      (o) => Math.abs(o.pos.y - p.y) < 1.5 && flatDistance(p, o.pos) < r + footprintRadius(o.size) - EPS,
    );
  };
  if (isClear(target)) return { ...target };
  for (const dist of [1.0, 1.5, 2.0]) {
    for (const [ux, uz] of GATE_DIRS) {
      const cand: Vec3 = { x: target.x + ux * dist, y: target.y, z: target.z + uz * dist };
      if (isClear(cand)) return cand;
    }
  }
  return undefined;
}

export function teleportThroughGate(
  draft: GameState,
  session: Session,
  victim: Creature,
  destAnchor: Vec3,
  out: GameEvent[],
  partner?: HazardInstance,
): void {
  const dest = gateDestination(draft, session.content, session.map, victim, destAnchor);
  if (!dest || !escapeCages(draft, victim, dest, session.content, out, session.hooks())) return;
  const prev = { ...victim.pos };
  victim.pos = dest;
  emit(draft, out, { t: 'moved', actor: victim.id, path: [prev, { ...dest }], kind: 'teleport', cost: 0 });
  const ev = out[out.length - 1];
  if (ev && partner) {
    let map = gateArrivalSkip.get(session);
    if (!map) {
      map = new Map<number, string>();
      gateArrivalSkip.set(session, map);
    }
    map.set(ev.seq, partner.id);
  }
}

/** Исполняет эффекты поверхности для существа в ней. */
export function runHazard(
  draft: GameState,
  session: Session,
  h: HazardInstance,
  victim: EntityId,
  which: 'onEnter' | 'onTurnStart' | 'onTurnEnd' | number,
  out: GameEvent[],
): void {
  const c = draft.entities[victim];
  if (!c || c.life.state === 'dead' || isProtectedNeutralNpc(c, session.content)) return;
  if (isBanished(draft, c, session.content) || isEnclosedSphere(draft, c, session.content)) return;
  if (!draft.hazards.some((x) => x.id === h.id)) return;
  if (
    globeBlocksHazard(draft, h, c.pos) ||
    ((h.spellLevel !== undefined || h.concentrationOf || session.content.actions[h.hazard]?.spell) &&
      inNullField(draft, c.pos, c.size))
  )
    return;
  if (which === 'onEnter' && h.hazard === 'arcaneGate' && h.end) {
    const end = h.end;
    const partner = draft.hazards.find(
      (x) => x.id !== h.id && x.hazard === 'arcaneGate' && flatDistance(x.center, end) <= 0.25,
    );
    if (partner) teleportThroughGate(draft, session, c, end, out, partner);
    return;
  }
  const def = session.content.hazards[h.hazard];
  const effects = typeof which === 'number' ? def?.ownerTurnStages?.[which] : def?.[which];
  if (!effects || effects.length === 0) return;
  const owner = h.ownerId !== undefined && draft.entities[h.ownerId] ? h.ownerId : victim;
  if (isOncePerTurnHazard(h.hazard, session.content)) {
    const key = `hazard:${h.id}`;
    if (usageOf(c, 'turn', key) > 0) return;
    addUsage(c, 'turn', key);
  }
  runEffects(
    draft,
    session,
    effects,
    {
      roles: { self: owner, target: victim, source: owner, caster: owner },
      event: {
        action:
          (h.concentrationOf ? draft.entities[h.concentrationOf]?.concentration?.actionId : undefined) ??
          h.hazard.toString(),
      },
      point: { ...h.center },
      concentrationOf: h.concentrationOf,
      slotLevel: h.slotLevel,
    },
    out,
  );
}

/** Точки пути, где след существа впервые задевает поверхность (не задетую в начале пути); `s` — пройденные метры. */
export function hazardEntries(
  state: GameState,
  content: ContentBundle,
  c: Pick<Creature, 'size'> & Partial<Pick<Creature, 'statuses'>>,
  path: Vec3[],
  teleport = false,
): { s: number; at: Vec3; hazard: string }[] {
  const out: { s: number; at: Vec3; hazard: string }[] = [];
  const first = path[0];
  if (!first) return out;
  for (const h of state.hazards) {
    if (h.hazard === 'earthquake') continue; // Only on creation and the caster's turn end.
    let inside = touchesHazard(c, first, h, content, state);
    if (teleport) {
      const end = path.at(-1);
      if (!inside && end && touchesHazard(c, end, h, content, state)) out.push({ s: 0, at: end, hazard: h.id });
      continue;
    }
    let s = 0;
    let found: { s: number; at: Vec3 } | undefined;
    for (let i = 0; i + 1 < path.length && !found; i++) {
      const a = path[i] as Vec3;
      const b = path[i + 1] as Vec3;
      const len = Math.sqrt((b.x - a.x) ** 2 + (b.z - a.z) ** 2);
      const n = Math.max(1, Math.ceil(len / STEP));
      for (let k = 1; k <= n; k++) {
        const t = k / n;
        const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
        const now = touchesHazard(c, p, h, content, state);
        if (now && !inside) {
          found = { s: s + len * t, at: p };
          break;
        }
        inside = now;
      }
      s += len;
    }
    if (found) out.push({ ...found, hazard: h.id });
  }
  return out.sort((x, y) => x.s - y.s || (x.hazard < y.hazard ? -1 : 1));
}

/** Срок поверхности по `HazardDef.duration`, если эффект его не задал (`force` — при превращении). */
function syncExpiry(draft: GameState, content: ContentBundle, h: HazardInstance, force: boolean): void {
  const combat = draft.combat;
  const spec = content.hazards[h.hazard]?.duration;
  if (!combat || spec === undefined || (h.expiresAtRound !== undefined && !force)) return;
  const roles = h.ownerId !== undefined ? { self: h.ownerId, source: h.ownerId } : {};
  const d = resolveDuration(spec, roles, draft);
  if (typeof d === 'object' && 'rounds' in d) h.expiresAtRound = combat.round + d.rounds;
  else if (typeof d === 'object' && 'minutes' in d) h.expiresAtRound = combat.round + d.minutes * 10;
}

/** Начало раунда: убирает поверхности с истёкшим `expiresAtRound`. */
export function expireHazards(draft: GameState, out: GameEvent[], content?: ContentBundle): void {
  const round = draft.combat?.round;
  if (round === undefined) return;
  if (content && draft.combat?.field) {
    cancelLostOwner(draft, out);
    douseRainFires(draft, content, out);
  }
  for (const h of [...draft.hazards]) {
    if (h.expiresAtRound === undefined || h.expiresAtRound > round) continue;
    // The caster's turn, not the round boundary, completes the ten minutes.
    if (
      h.hazard === 'wallOfStone' &&
      h.concentrationOf &&
      draft.entities[h.concentrationOf]?.concentration?.actionId === 'wallOfStone'
    )
      continue;
    draft.hazards.splice(draft.hazards.indexOf(h), 1);
    if (PROP_HAZARDS.has(h.hazard)) delete draft.props[h.id];
    emit(draft, out, { t: 'hazard', op: 'removed', hazard: snapshot(h) });
    if (content && h.hazard === 'sickeningRadiance' && h.ownerId) {
      const key = `concLevels:${h.ownerId}`;
      for (const e of Object.values(draft.entities)) {
        for (const s of [...e.statuses]) {
          const delta = Number(s.params?.[key] ?? 0);
          if (delta <= 0 || s.level === undefined) continue;
          const next = s.level - delta;
          if (s.params) delete s.params[key];
          if (next <= 0) removeStatusInstance(draft, e.id, s.id, content, out);
          else s.level = next;
        }
      }
    }
  }
}

export function damageQuakeProps(draft: GameState, session: Session, h: HazardInstance, out: GameEvent[]) {
  if (!session.map) return;
  for (const p of mapView(session.map, draft).def.props) {
    if (!draft.hazards.includes(h)) break;
    if (
      session.content.props?.[p.kind]?.breakable &&
      flatDistance(p.pos, h.center) <= h.radius + EPS &&
      !globeBlocksHazard(draft, h, p.pos)
    )
      damageProp(draft, session, p.id, 50, 'bludgeoning', h.ownerId, out);
  }
}

/** Начало или конец хода `who`: эффекты всех поверхностей, которые задевает его след. */
export function hazardTurn(
  draft: GameState,
  session: Session,
  who: EntityId,
  phase: 'turnStart' | 'turnEnd',
  out: GameEvent[],
): void {
  const c = draft.entities[who];
  if (!c) return;
  for (const h of [...draft.hazards]) {
    const stages = session.content.hazards[h.hazard]?.ownerTurnStages;
    if (phase === 'turnStart' && h.ownerId === who && stages && (h.stage ?? 0) < stages.length) {
      const stage = h.stage ?? 0;
      h.stage = stage + 1;
      for (const victim of Object.values(draft.entities))
        if (!victim.fled && touchesHazard(victim, victim.pos, h, session.content, draft))
          runHazard(draft, session, h, victim.id, stage, out);
    }
    if (phase === 'turnEnd' && h.hazard === 'earthquake' && h.ownerId === who) {
      damageQuakeProps(draft, session, h, out);
      for (const victim of Object.values(draft.entities))
        if (touchesHazard(victim, victim.pos, h, session.content, draft))
          runHazard(draft, session, h, victim.id, 'onEnter', out);
    }
    if (phase === 'turnStart' && (h.hazard === 'cloudkill' || h.hazard === 'incendiaryCloud') && h.ownerId === who) {
      const next = cloudkillDestination(draft, session, c, h);
      if (next) moveHazard(draft, session, who, h.hazard, next, out);
    }
    if (!touchesHazard(c, c.pos, h, session.content, draft)) continue;
    runHazard(draft, session, h, who, phase === 'turnStart' ? 'onTurnStart' : 'onTurnEnd', out);
  }
}

/** Поджог поверхностей, которые задевает круг (`transform ignite`). */
export function igniteAt(draft: GameState, session: Session, center: Vec3, radius: number, out: GameEvent[]): void {
  const hit = draft.hazards.some(
    (h) =>
      (h.hazard === 'web'
        ? webCubeOverlap(h, center, radius)
        : flatDistance(h.center, center) <= h.radius + radius + EPS) &&
      session.content.hazards[h.hazard]?.transforms?.ignite !== undefined,
  );
  if (!hit) return;
  runEffects(
    draft,
    session,
    [{ e: 'hazard', op: 'transform', reaction: 'ignite', radius: { m: radius } }],
    { roles: {}, point: { ...center } },
    out,
  );
}

/** Поджог поверхностей, которые задевает огненная область. */
export function igniteArea(draft: GameState, session: Session, area: ResolvedArea, out: GameEvent[]): void {
  for (const h of [...draft.hazards]) {
    if (!draft.hazards.includes(h)) continue;
    if (session.content.hazards[h.hazard]?.transforms?.ignite === undefined) continue;
    if (circleInArea(h.center, h.radius, area)) igniteAt(draft, session, h.center, 0, out);
  }
}

/**
 * Разбор новых событий `out[from..to)`: принудительное перемещение → вход в поверхности (и атаки по возможности,
 * если перемещение провоцирует — прыжок), урон огнём → поджог, создание/превращение поверхности → срок,
 * наложение статуса → `endsOn statusApplied` (Dodge снимается недееспособностью); затем — конец захватов, которые
 * больше не держатся. Каждое событие разбирается один раз за операцию (`session.handled`): вложенные
 * `runEffects` уже разобрали свои события, внешний их пропускает.
 */
export function afterEvents(
  draft: GameState,
  session: Session,
  from: number,
  to: number,
  out: GameEvent[],
  opts: { provoking?: boolean } = {},
): void {
  const content = session.content;
  cancelLostOwner(draft, out);
  let grapples = false;
  for (let i = from; i < to; i++) {
    const ev = out[i];
    if (!ev || session.handled.has(ev.seq)) continue;
    session.handled.add(ev.seq);
    if (ev.t === 'moved') syncControl(draft);
    if (ev.t === 'moved' || ev.t === 'statusApplied' || ev.t === 'life') grapples = true;
    if (ev.t === 'moved' && (ev.kind === 'forced' || ev.kind === 'teleport' || ev.kind === 'jump')) {
      const c = draft.entities[ev.actor];
      if (!c || c.life.state === 'dead') continue;
      syncVoidBlindness(draft, c, content, out);
      // A provoking leap also emits a teleport event but traverses the full segment.
      const teleport = ev.kind === 'teleport' && !opts.provoking;
      checkStealthReveal(draft, ev.actor, content, session.map, out, teleport ? undefined : ev.path);
      checkStealthRevealByObserver(draft, ev.actor, content, session.map, out);
      pulseGuardians(draft, session, ev.actor, out, teleport ? undefined : ev.path);
      pulseAuras(draft, session, ev.actor, out, teleport ? ev.path.slice(0, 1) : ev.path);
      if (opts.provoking) provokeAlong(draft, session, ev.actor, ev.path, out);
      const skipPortalId = gateArrivalSkip.get(session)?.get(ev.seq);
      for (const e of hazardEntries(draft, content, c, ev.path, teleport)) {
        if (e.hazard === skipPortalId) continue;
        const h = draft.hazards.find((x) => x.id === e.hazard);
        if (h) runHazard(draft, session, h, ev.actor, 'onEnter', out);
      }
      syncElementalRestraint(draft, c, content, out);
    } else if (ev.t === 'damage' && ev.type === 'fire') {
      const c = draft.entities[ev.target];
      if (c) igniteAt(draft, session, c.pos, footprintRadius(c.size), out);
    } else if (ev.t === 'hazard' && ev.op !== 'removed') {
      const h = draft.hazards.find((x) => x.id === ev.hazard.id);
      if (h)
        syncExpiry(
          draft,
          content,
          h,
          ev.op === 'changed' &&
            h.hazard !== 'cloudkill' &&
            h.hazard !== 'incendiaryCloud' &&
            h.hazard !== 'dawn' &&
            h.hazard !== 'moonbeam' &&
            h.hazard !== 'waterySphere' &&
            h.hazard !== 'stormSphere' &&
            h.hazard !== 'conjureAnimalsPack' &&
            h.hazard !== 'flamingSphere',
        );
      if (h?.hazard === 'voidHunger')
        for (const c of Object.values(draft.entities)) syncVoidBlindness(draft, c, content, out);
    } else if (ev.t === 'spawned') {
      const c = draft.entities[ev.who];
      if (c) syncVoidBlindness(draft, c, content, out);
    } else if (ev.t === 'statusApplied') {
      endStatusesOnEvent(draft, ev.target, 'statusApplied', { as: 'target' }, content, out);
    }
  }
  if (grapples) releaseGrapples(draft, content, out);
}

/** Объекты не получают урон этих типов. */
const OBJECT_IMMUNE: readonly DamageType[] = ['poison', 'psychic'];

function onWallBroken(
  draft: GameState,
  session: Session,
  wall: HazardInstance,
  source: EntityId | undefined,
  out: GameEvent[],
): void {
  if (wall.hazard === 'wallOfIce' && wall.end && session.content.hazards.frigidAir) {
    const frigid: HazardInstance = {
      id: `hz${draft.seq + 1}`,
      hazard: 'frigidAir',
      shape: 'line',
      center: { ...wall.center },
      end: { ...wall.end },
      radius: wall.radius,
      width: wall.width ?? toMeters({ ft: 1 }),
      ...(wall.slotLevel !== undefined ? { slotLevel: wall.slotLevel } : {}),
      ...(wall.spellLevel !== undefined ? { spellLevel: wall.spellLevel } : {}),
      ...(wall.castFrom ? { castFrom: { ...wall.castFrom } } : {}),
      ...(wall.ownerId !== undefined ? { ownerId: wall.ownerId } : {}),
      ...(wall.concentrationOf ? { concentrationOf: wall.concentrationOf } : {}),
      ...(wall.expiresAtRound !== undefined ? { expiresAtRound: wall.expiresAtRound } : {}),
    };
    draft.hazards.push(frigid);
    emit(draft, out, { t: 'hazard', op: 'created', hazard: snapshot(frigid) });
    return;
  }

  if (wall.hazard === 'bonesOfTheEarth') {
    const topY = wall.center.y + wallHeight(wall);
    if (session.content.hazards.earthRubble) {
      const rubble: HazardInstance = {
        id: `hz${draft.seq + 1}`,
        hazard: 'earthRubble',
        shape: 'circle',
        center: { ...wall.center },
        radius: BREAK_HAZARD_RADIUS,
        ...(wall.ownerId !== undefined ? { ownerId: wall.ownerId } : {}),
      };
      draft.hazards.push(rubble);
      emit(draft, out, { t: 'hazard', op: 'created', hazard: snapshot(rubble) });
    }
    const fallDice = Math.min(20, Math.max(0, Math.round((topY - wall.center.y) / 3)));
    for (const c of Object.values(draft.entities).sort((a, b) => (a.id < b.id ? -1 : 1))) {
      if (c.life.state === 'dead' || isBanished(draft, c, session.content)) continue;
      const atop =
        flatDistance(c.pos, wall.center) <= wall.radius + footprintRadius(c.size) + EPS &&
        Math.abs(c.pos.y - topY) <= 1.2;
      if (!atop) continue;
      for (const s of [...c.statuses]) {
        if (s.statusId === 'pillarPinned') removeStatusInstance(draft, c.id, s.id, session.content, out);
      }
      const prev = { ...c.pos };
      c.pos = { x: c.pos.x, y: wall.center.y, z: c.pos.z };
      emit(draft, out, { t: 'moved', actor: c.id, path: [prev, { ...c.pos }], kind: 'forced', cost: 0 });
      if (fallDice > 0) {
        const hpBefore = c.hp.current;
        damageEffect(
          draft,
          { e: 'damage', type: 'bludgeoning', amount: { dice: `${fallDice}d6` } },
          {
            roles: { ...(source !== undefined ? { self: source, source } : { self: c.id }), target: c.id },
            hooks: session.hooks(),
          },
          session.content,
          out,
        );
        const after = draft.entities[c.id];
        if (after && after.life.state === 'alive' && after.hp.current < hpBefore && session.content.statuses.prone) {
          applyStatus(draft, c.id, 'prone', { sourceId: source ?? wall.ownerId }, session.content, out);
        }
      }
    }
  }
}

/** Урон объекту карты или панели стены/колонны. Возвращает, разрушен ли объект. */
export function damageProp(
  draft: GameState,
  session: Session,
  propId: string,
  amount: number,
  type: DamageType,
  source: EntityId | undefined,
  out: GameEvent[],
): boolean {
  const wall = draft.hazards.find((h) => h.id === propId);
  const p = wall ? stonePanel(wall) : mapProp(session.map, propId);
  const def = p ? session.content.props?.[p.kind]?.breakable : undefined;
  const st = draft.props[propId];
  if (!p || !def || st?.destroyed || OBJECT_IMMUNE.includes(type) || amount <= 0) return false;
  // SRD 5.2.1 Wall of Ice: панели льда уязвимы к урону огнём.
  const effectiveAmount = p.kind === 'icePanel' && type === 'fire' ? amount * 2 : amount;
  const hp = Math.max(0, (st?.hp ?? def.hp) - effectiveAmount);
  const breaks =
    hp <= 0 ||
    (def.breakOn?.damageTypes?.includes(type) ?? false) ||
    (def.breakOn?.minDamage !== undefined && effectiveAmount >= def.breakOn.minDamage);
  if (!breaks) {
    draft.props[propId] = { ...st, hp };
    emit(draft, out, { t: 'prop', prop: propId, change: { hp } });
    return false;
  }
  draft.props[propId] = { ...st, hp: 0, destroyed: true };
  emit(draft, out, {
    t: 'prop',
    prop: propId,
    change: { hp: 0, destroyed: true },
    fx: def.burst ? 'explode' : 'break',
  });
  if (wall) {
    const snap = snapshot(wall);
    const idx = draft.hazards.indexOf(wall);
    if (idx >= 0) draft.hazards.splice(idx, 1);
    delete draft.props[propId];
    emit(draft, out, { t: 'hazard', op: 'removed', hazard: snap });
    onWallBroken(draft, session, wall, source, out);
  }
  if (def.burst) session.burst(draft, def.burst, { ...p.pos }, source, out);
  if (p.hazardOnBreak && session.content.hazards[p.hazardOnBreak]) {
    runEffects(
      draft,
      session,
      [{ e: 'hazard', op: 'create', hazard: p.hazardOnBreak, at: 'point', radius: { m: BREAK_HAZARD_RADIUS } }],
      { roles: source !== undefined ? { self: source } : {}, point: { ...p.pos } },
      out,
    );
  }
  return true;
}

/**
 * Разрушает одну секцию стены/колонны заклинанием `disintegrate` (включая неразрушимые `wallOfForce`/`forcecage`).
 * Существ не трогает — для них используется обычный конвейер спасов.
 */
export function disintegrateWall(
  draft: GameState,
  session: Session,
  id: string,
  source: EntityId | undefined,
  out: GameEvent[],
): boolean {
  const h = draft.hazards.find((x) => x.id === id);
  if (!h || !canDisintegrateWall(h)) return false;
  if (h.hazard === 'wallOfForce' || isCage(h)) {
    const p = stonePanel(h, true);
    if (!p) return false;
    const snap = snapshot(h);
    draft.props[id] = { ...draft.props[id], hp: 0, destroyed: true };
    emit(draft, out, { t: 'prop', prop: id, change: { hp: 0, destroyed: true }, fx: 'break' });
    const idx = draft.hazards.indexOf(h);
    if (idx >= 0) draft.hazards.splice(idx, 1);
    delete draft.props[id];
    emit(draft, out, { t: 'hazard', op: 'removed', hazard: snap });
    if (isCage(h) && h.concentrationOf) endConcentration(draft, h.concentrationOf, session.content, out);
    return true;
  }
  return damageProp(draft, session, id, Number.POSITIVE_INFINITY, 'force', source, out);
}
