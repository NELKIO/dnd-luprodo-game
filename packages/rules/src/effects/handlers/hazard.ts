/**
 * `hazard`: поверхности и облака.
 * - `create` — в точке `ctx.point` (`at: 'point'`) или под субъектом; владелец — `self`; длительность в раундах
 *   (минуты × 10) в бою даёт `expiresAtRound`. Истечение и урон поверхностей — конвейер/бой (A4).
 * - `transform` — реакция (`ignite`, `douse`…) по кругу с центром в `ctx.point` (иначе цель, иначе `self`):
 *   каждая задетая поверхность превращается по `HazardDef.transforms` (`null` — исчезает, нет записи — не меняется).
 * События `hazard` несут копию экземпляра.
 */

import { inNullField } from '../../combat/antimagic';
import { fieldAt } from '../../combat/fieldQueries';
import {
  damageQuakeProps,
  isOncePerTurnHazard,
  syncVoidBlindness,
  touchesHazard,
  webCubeOverlap,
} from '../../combat/hazards';
import { insideCage, isCage } from '../../combat/seventh';
import { emit } from '../../events/emit';
import { toMeters } from '../../math/abilities';
import { isBanished, isEnclosedSphere } from '../../modifiers/collect';
import { addUsage, usageOf } from '../../pipeline/economy';
import { requireCreature } from '../../queries/creature';
import { flatDistance, footprintRadius } from '../../spatial/footprint';
import { nearestLanding } from '../../spatial/landing';
import { defaultGateNearPoint, globeBlocksHazard, wallPanels } from '../../spatial/walls';
import { endConcentration } from '../../statuses/concentration';
import { resolveDuration } from '../../statuses/duration';
import type { ContentBundle, Effect } from '../../types/content';
import type { EntityId, Vec3 } from '../../types/core';
import type { GameEvent } from '../../types/events';
import type { Creature, GameState, HazardInstance } from '../../types/state';
import { type EffectContext, subjectOf } from '../context';
import { executeEffects } from '../execute';
import { isProtectedNeutralNpc } from '../life';
import { damageEffect } from './damage';

const EPS = 1e-6;
const PILLAR_RADIUS = 0.75;
const PILLAR_HEIGHT = 9;
const PILLAR_SPACING = 1.6;

function snapshot(h: HazardInstance): HazardInstance {
  return {
    ...h,
    center: { ...h.center },
    ...(h.end ? { end: { ...h.end } } : {}),
    ...(h.castFrom ? { castFrom: { ...h.castFrom } } : {}),
  };
}

function removeSurface(draft: GameState, h: HazardInstance, out: GameEvent[]) {
  const index = draft.hazards.indexOf(h);
  if (index < 0) return;
  draft.hazards.splice(index, 1);
  emit(draft, out, { t: 'hazard', op: 'removed', hazard: snapshot(h) });
}

/** A shower is not a radius transform: even overlapping dry or magical surfaces survive. */
export function douseRainFires(draft: GameState, content: ContentBundle, out: GameEvent[]) {
  const weather = draft.combat?.field?.weather;
  if ((weather !== 'rain' && weather !== 'storm') || content.hazards.fire?.transforms?.douse !== null) return;
  for (const h of [...draft.hazards]) {
    if (
      h.hazard === 'fire' &&
      !h.concentrationOf &&
      h.spellLevel === undefined &&
      fieldAt(draft, content, undefined, h.center).wet
    )
      removeSurface(draft, h, out);
  }
}

function hazardStillActive(draft: GameState, id: string): boolean {
  return draft.hazards.some((x) => x.id === id || x.id.startsWith(`${id}:panel`));
}

function triggerHazardEnter(
  draft: GameState,
  h: HazardInstance,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
  skipIds?: ReadonlySet<EntityId>,
): void {
  const effects = content.hazards[h.hazard]?.onEnter;
  if (!effects?.length) return;
  for (const c of Object.values(draft.entities).sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (h.concentrationOf && !hazardStillActive(draft, h.id)) break;
    if (skipIds?.has(c.id)) continue;
    if (!draft.entities[c.id] || c.life.state === 'dead' || isProtectedNeutralNpc(c, content)) continue;
    if (isBanished(draft, c, content) || isEnclosedSphere(draft, c, content)) continue;
    if (globeBlocksHazard(draft, h, c.pos)) continue;
    if (!touchesHazard(c, c.pos, h, content, draft)) continue;
    if (isOncePerTurnHazard(h.hazard, content)) {
      const key = `hazard:${h.id}`;
      if (usageOf(c, 'turn', key) > 0) continue;
      addUsage(c, 'turn', key);
    }
    const owner = h.ownerId !== undefined && draft.entities[h.ownerId] ? h.ownerId : c.id;
    executeEffects(
      draft,
      effects,
      {
        ...ctx,
        roles: { self: owner, source: owner, caster: owner, target: c.id },
        point: { ...h.center },
        ...(h.hazard === 'whirlwind' || h.hazard === 'conjureCelestial'
          ? { event: { ...ctx.event, action: h.hazard.toString() } }
          : {}),
        ...(h.concentrationOf ? { concentrationOf: h.concentrationOf } : {}),
        ...(h.slotLevel !== undefined ? { slotLevel: h.slotLevel } : {}),
      },
      content,
      out,
    );
  }
}

/** Выталкивает существ, оказавшихся внутри только что созданной твёрдой стены (`wallOfStone`/`wallOfForce`/`wallOfIce`). */
function displaceFromNewWall(
  draft: GameState,
  h: HazardInstance,
  content: ContentBundle,
  out: GameEvent[],
  ctx: EffectContext,
): void {
  if (isCage(h)) {
    for (const c of Object.values(draft.entities)) {
      const r = footprintRadius(c.size);
      if (
        c.life.state === 'dead' ||
        isBanished(draft, c, content) ||
        inNullField(draft, c.pos, c.size) ||
        insideCage(h, c.pos, r) ||
        !insideCage(h, c.pos, -r)
      )
        continue;
      const prev = { ...c.pos };
      const next = nearestLanding(draft, c, ctx.map, (p) => !insideCage(h, p, -r));
      if (!next) continue;
      c.pos = next;
      emit(draft, out, { t: 'moved', actor: c.id, path: [prev, { ...c.pos }], kind: 'forced', cost: 0 });
    }
    return;
  }
  if (!['wallOfStone', 'wallOfIce', 'wallOfForce'].includes(h.hazard)) return;
  const halfWidth = (h.width ?? toMeters({ ft: 1 })) / 2;
  const castFrom = h.castFrom ?? h.center;
  for (const c of Object.values(draft.entities).sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (c.life.state === 'dead' || isBanished(draft, c, content) || isEnclosedSphere(draft, c, content)) continue;
    if (!touchesHazard(c, c.pos, h, content, draft)) continue;
    const r = footprintRadius(c.size);
    const pushClear = halfWidth + r + 0.1;
    let next: Vec3 | undefined;
    if (h.shape === 'ring') {
      const dx = c.pos.x - h.center.x;
      const dz = c.pos.z - h.center.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      const ux = d > EPS ? dx / d : 1;
      const uz = d > EPS ? dz / d : 0;
      const innerBase = h.hazard === 'wallOfIce' ? h.radius * (Math.sqrt(3) / 2) : h.radius;
      const targetR = d < h.radius ? Math.max(0, innerBase - pushClear) : h.radius + pushClear;
      next = { x: h.center.x + ux * targetR, y: c.pos.y, z: h.center.z + uz * targetR };
    } else if (h.end) {
      const dx = h.end.x - h.center.x;
      const dz = h.end.z - h.center.z;
      const len = Math.sqrt(dx * dx + dz * dz);
      if (len < EPS) continue;
      const ux = dx / len;
      const uz = dz / len;
      const nx = -uz;
      const nz = ux;
      const signed = (c.pos.x - h.center.x) * nx + (c.pos.z - h.center.z) * nz;
      const castSide = (castFrom.x - h.center.x) * nx + (castFrom.z - h.center.z) * nz;
      const sign = Math.abs(signed) > EPS ? (signed >= 0 ? 1 : -1) : castSide >= 0 ? -1 : 1;
      const shift = pushClear - Math.abs(signed);
      if (shift <= EPS) continue;
      next = { x: c.pos.x + nx * sign * shift, y: c.pos.y, z: c.pos.z + nz * sign * shift };
    }
    if (!next) continue;
    const prev = { ...c.pos };
    c.pos = next;
    emit(draft, out, { t: 'moved', actor: c.id, path: [prev, { ...next }], kind: 'forced', cost: 0 });
  }
}

function autoPillarPoints(
  center: Vec3,
  direction: Vec3 | undefined,
  castFrom: Vec3,
  count: number,
  map: EffectContext['map'],
): Vec3[] {
  let ux = 1;
  let uz = 0;
  if (direction) {
    const len = Math.sqrt(direction.x * direction.x + direction.z * direction.z);
    if (len > EPS) {
      ux = direction.x / len;
      uz = direction.z / len;
    }
  } else {
    const dx = center.x - castFrom.x;
    const dz = center.z - castFrom.z;
    const len = Math.sqrt(dx * dx + dz * dz);
    if (len > EPS) {
      ux = -dz / len;
      uz = dx / len;
    }
  }
  const pts: Vec3[] = [];
  for (let i = 0; i < count; i++) {
    const p: Vec3 = {
      x: center.x + ux * PILLAR_SPACING * i,
      y: center.y,
      z: center.z + uz * PILLAR_SPACING * i,
    };
    if (map && (p.x < -EPS || p.z < -EPS || p.x > map.def.size.w + EPS || p.z > map.def.size.d + EPS)) break;
    pts.push(p);
  }
  return pts.length > 0 ? pts : [{ ...center }];
}

function castSpellLevel(
  draft: GameState,
  hazard: string,
  ctx: EffectContext,
  content: ContentBundle,
): number | undefined {
  if (hazard === 'globeOfInvulnerability') {
    return Math.max(0, (ctx.slotLevel ?? 6) - 1);
  }
  const actionId =
    ctx.event?.action ??
    (ctx.concentrationOf ? draft.entities[ctx.concentrationOf]?.concentration?.actionId : undefined);
  return (actionId ? content.actions[actionId]?.spell?.level : undefined) ?? content.actions[hazard]?.spell?.level;
}

export function hazardEffect(
  draft: GameState,
  effect: Extract<Effect, { e: 'hazard' }>,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
): void {
  if (effect.op === 'move') {
    const owner = ctx.roles.self ?? ctx.roles.caster ?? ctx.roles.source;
    if (owner === undefined || !ctx.point) return;
    const h = draft.hazards.find(
      (x) => x.hazard === effect.hazard && (x.concentrationOf === owner || x.ownerId === owner),
    );
    if (!h) return;
    const alreadyTouching = new Set<EntityId>();
    for (const c of Object.values(draft.entities)) {
      if (touchesHazard(c, c.pos, h, content, draft)) alreadyTouching.add(c.id);
    }
    let dest: Vec3 = { ...ctx.point };
    if (effect.maxDistance !== undefined) {
      const maxD = toMeters(effect.maxDistance);
      const d = flatDistance(h.center, dest);
      if (d > maxD + EPS && d > EPS) {
        const k = maxD / d;
        dest = {
          x: h.center.x + (dest.x - h.center.x) * k,
          y: h.center.y + (dest.y - h.center.y) * k,
          z: h.center.z + (dest.z - h.center.z) * k,
        };
      }
    }
    // A mobile cylinder can cross a creature without ending on it. Resolve those
    // entries before moving captives, so a newly caught creature travels too.
    if ((h.hazard === 'whirlwind' || h.hazard === 'conjureCelestial') && effect.triggerOnEnter !== false) {
      const start = h.center;
      const steps = Math.ceil(flatDistance(start, dest) / 0.5);
      const crossed = new Set(alreadyTouching);
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const center = {
          x: start.x + (dest.x - start.x) * t,
          y: start.y + (dest.y - start.y) * t,
          z: start.z + (dest.z - start.z) * t,
        };
        const sample = { ...h, center };
        const crossing = Object.values(draft.entities).filter(
          (c) =>
            !crossed.has(c.id) &&
            !touchesHazard(c, c.pos, { ...h, center: dest }, content, draft) &&
            touchesHazard(c, c.pos, sample, content, draft),
        );
        if (!crossing.length) continue;
        const skip = new Set(Object.keys(draft.entities));
        for (const c of crossing) {
          skip.delete(c.id);
          crossed.add(c.id);
        }
        triggerHazardEnter(draft, sample, ctx, content, out, skip);
        if (!hazardStillActive(draft, h.id)) return;
        for (const c of crossing) {
          if (c.statuses.some((s) => s.statusId === 'whirlwindCaught' && s.sourceId === owner)) {
            const prev = { ...c.pos };
            c.pos = { x: prev.x + dest.x - center.x, y: prev.y, z: prev.z + dest.z - center.z };
            emit(draft, out, { t: 'moved', actor: c.id, path: [prev, { ...c.pos }], kind: 'forced', cost: 0 });
          }
        }
      }
    }
    const dx = dest.x - h.center.x;
    const dy = dest.y - h.center.y;
    const dz = dest.z - h.center.z;
    h.center = dest;
    if (h.end) h.end = { x: h.end.x + dx, y: h.end.y + dy, z: h.end.z + dz };
    if ((h.hazard === 'waterySphere' || h.hazard === 'whirlwind') && (Math.abs(dx) > EPS || Math.abs(dz) > EPS)) {
      for (const c of Object.values(draft.entities).sort((a, b) => (a.id < b.id ? -1 : 1))) {
        if (!alreadyTouching.has(c.id) || c.life.state === 'dead') continue;
        const engulfed = c.statuses.some(
          (s) =>
            (h.hazard === 'whirlwind'
              ? s.statusId === 'whirlwindCaught'
              : s.statusId === 'waterySphereEngulfed' || s.statusId === 'restrained') &&
            (s.sourceId === owner || s.concentrationOf === owner),
        );
        if (!engulfed) continue;
        const prev = { ...c.pos };
        const caught = c.statuses.find((s) => s.statusId === 'whirlwindCaught' && s.sourceId === owner);
        if (caught?.params && typeof caught.params.groundY === 'number') caught.params.groundY += dy;
        c.pos = { x: c.pos.x + dx, y: c.pos.y + dy, z: c.pos.z + dz };
        emit(draft, out, { t: 'moved', actor: c.id, path: [prev, { ...c.pos }], kind: 'forced', cost: 0 });
      }
    }
    for (const c of Object.values(draft.entities)) {
      if (alreadyTouching.has(c.id)) syncVoidBlindness(draft, c, content, out);
    }
    emit(draft, out, { t: 'hazard', op: 'changed', hazard: snapshot(h) });
    if (effect.triggerOnEnter !== false) triggerHazardEnter(draft, h, ctx, content, out, alreadyTouching);
    return;
  }

  const radius = toMeters(effect.radius);
  if (effect.op === 'create') {
    let center: Vec3;
    if (effect.at === 'point') {
      if (!ctx.point) throw new Error('rules.error.hazardNoPoint');
      center = { ...ctx.point };
    } else center = { ...requireCreature(draft, subjectOf(ctx, effect.at, 'self')).pos };
    let expiresAtRound: number | undefined;
    if (effect.duration !== undefined && draft.combat) {
      const d = resolveDuration(effect.duration, ctx.roles, draft);
      if (typeof d === 'object' && 'rounds' in d) expiresAtRound = draft.combat.round + d.rounds;
      else if (typeof d === 'object' && 'minutes' in d) expiresAtRound = draft.combat.round + d.minutes * 10;
    }
    const caster: Creature | undefined = ctx.roles.self !== undefined ? draft.entities[ctx.roles.self] : undefined;
    const castFrom: Vec3 = caster ? { ...caster.pos } : { ...center };
    const spellLevel = castSpellLevel(draft, effect.hazard, ctx, content);
    const baseId = `hz${draft.seq + 1}`;
    const common = {
      hazard: effect.hazard,
      ...(ctx.slotLevel !== undefined ? { slotLevel: ctx.slotLevel } : {}),
      ...(spellLevel !== undefined ? { spellLevel } : {}),
      castFrom,
      ...(ctx.concentrationOf ? { concentrationOf: ctx.concentrationOf } : {}),
      ...(ctx.roles.self !== undefined ? { ownerId: ctx.roles.self } : {}),
      ...(expiresAtRound !== undefined ? { expiresAtRound } : {}),
    };

    if (effect.hazard === 'arcaneGate') {
      const far: Vec3 = { ...center };
      const near: Vec3 = ctx.points?.[0]
        ? { ...ctx.points[0] }
        : defaultGateNearPoint(draft, caster ?? castFrom, ctx.map, far);
      const portals: HazardInstance[] = [
        { ...common, id: `${baseId}:portal0`, shape: 'circle', center: near, end: { ...far }, radius },
        { ...common, id: `${baseId}:portal1`, shape: 'circle', center: far, end: { ...near }, radius },
      ];
      for (const portal of portals) {
        draft.hazards.push(portal);
        emit(draft, out, { t: 'hazard', op: 'created', hazard: snapshot(portal) });
      }
      return;
    }

    if (effect.hazard === 'bonesOfTheEarth') {
      const count = 6 + 2 * Math.max(0, (ctx.slotLevel ?? 6) - 6);
      const pts =
        ctx.points && ctx.points.length > 0
          ? [center, ...ctx.points].slice(0, count).map((p) => ({ ...p }))
          : autoPillarPoints(center, ctx.direction, castFrom, count, ctx.map);
      const lifted = new Set<EntityId>();
      const owner = ctx.roles.self ?? ctx.roles.caster ?? ctx.roles.source;
      for (let i = 0; i < pts.length; i++) {
        const base = pts[i] as Vec3;
        if (
          inNullField(draft, base) ||
          globeBlocksHazard(
            draft,
            { ...common, id: baseId, center: base, radius: PILLAR_RADIUS, hazard: effect.hazard },
            base,
          )
        )
          continue;
        // Bones creates physical stone. Once formed it does not depend on magic.
        const pillar: HazardInstance = {
          ...common,
          id: `${baseId}:pillar${i}`,
          shape: 'circle',
          center: { ...base },
          end: { x: base.x, y: base.y + PILLAR_HEIGHT, z: base.z },
          radius: PILLAR_RADIUS,
        };
        delete pillar.spellLevel;
        draft.hazards.push(pillar);
        emit(draft, out, { t: 'hazard', op: 'created', hazard: snapshot(pillar) });
        for (const c of Object.values(draft.entities).sort((a, b) => (a.id < b.id ? -1 : 1))) {
          if (lifted.has(c.id) || !draft.entities[c.id]) continue;
          if (c.life.state === 'dead' || isProtectedNeutralNpc(c, content)) continue;
          if (isBanished(draft, c, content) || isEnclosedSphere(draft, c, content)) continue;
          if (inNullField(draft, c.pos, c.size) || globeBlocksHazard(draft, { ...pillar, spellLevel }, c.pos)) continue;
          const overlaps =
            flatDistance(c.pos, base) <= PILLAR_RADIUS + footprintRadius(c.size) + EPS &&
            Math.abs(c.pos.y - base.y) <= 1.0;
          if (!overlaps) continue;
          lifted.add(c.id);
          const prev = { ...c.pos };
          c.pos = { x: c.pos.x, y: base.y + PILLAR_HEIGHT, z: c.pos.z };
          emit(draft, out, { t: 'moved', actor: c.id, path: [prev, { ...c.pos }], kind: 'forced', cost: 0 });
          const ceiling = ctx.map?.def.brushes.some(
            (b) =>
              b.min.y > base.y &&
              b.min.y < c.pos.y + 1.8 &&
              b.min.x <= c.pos.x &&
              b.max.x >= c.pos.x &&
              b.min.z <= c.pos.z &&
              b.max.z >= c.pos.z,
          );
          if (!ceiling) continue;
          const saveOwner = owner !== undefined && draft.entities[owner] ? owner : c.id;
          const beforePinned = new Set(c.statuses.filter((s) => s.statusId === 'pillarPinned').map((s) => s.id));
          executeEffects(
            draft,
            [
              {
                e: 'save',
                who: 'target',
                ability: 'dex',
                dc: { spellSave: 'self' },
                onFail: [
                  { e: 'damage', type: 'bludgeoning', amount: { dice: '6d6' } },
                  ...(content.statuses.pillarPinned
                    ? [{ e: 'applyStatus' as const, status: 'pillarPinned', duration: 'permanent' as const }]
                    : []),
                ],
              },
            ],
            {
              ...ctx,
              roles: { self: saveOwner, source: saveOwner, caster: saveOwner, target: c.id },
              point: { ...base },
            },
            content,
            out,
          );
          const after = draft.entities[c.id];
          if (after) {
            for (const st of after.statuses) {
              if (st.statusId === 'pillarPinned' && !beforePinned.has(st.id)) {
                st.params = { ...st.params, pillar: pillar.id };
              }
            }
          }
        }
      }
      return;
    }

    const shape = effect.shape;
    let end: Vec3 | undefined;
    let width: number | undefined = effect.width !== undefined ? toMeters(effect.width) : undefined;
    if (shape === 'line') {
      const rawDir = ctx.direction ?? { x: 1, y: 0, z: 0 };
      const len = Math.sqrt(rawDir.x * rawDir.x + rawDir.z * rawDir.z);
      const ux = len > EPS ? rawDir.x / len : 1;
      const uz = len > EPS ? rawDir.z / len : 0;
      const halfLen = radius / 2;
      end = { x: center.x + ux * halfLen, y: center.y, z: center.z + uz * halfLen };
      center = { x: center.x - ux * halfLen, y: center.y, z: center.z - uz * halfLen };
      width ??= 1.5;
    } else if (shape === 'ring') {
      width ??= 1.5;
    }
    const h: HazardInstance = {
      ...common,
      id: baseId,
      center,
      radius,
      ...(shape ? { shape } : {}),
      ...(end ? { end } : {}),
      ...(width !== undefined ? { width } : {}),
    };
    for (const panel of wallPanels(h)) {
      draft.hazards.push(panel);
      emit(draft, out, { t: 'hazard', op: 'created', hazard: snapshot(panel) });
    }
    if (h.hazard === 'earthquake' && ctx.hooks?.session) damageQuakeProps(draft, ctx.hooks.session, h, out);
    if (effect.triggerOnCreate) triggerHazardEnter(draft, h, ctx, content, out);
    displaceFromNewWall(draft, h, content, out, ctx);
    return;
  }

  const anchor = ctx.roles.target ?? ctx.roles.self;
  const center = ctx.point ?? (anchor !== undefined ? requireCreature(draft, anchor).pos : undefined);
  if (!center) throw new Error('rules.error.hazardNoPoint');
  const MAGICAL_DARKNESS = new Set(['darkness', 'shadowDarkness', 'voidHunger', 'hungerOfHadar']);
  const NON_DARKNESS_OBSCURE = new Set([
    'wallOfFire',
    'fogCloud',
    'sleetStorm',
    'stinkingCloud',
    'cloudkill',
    'incendiaryCloud',
    'web',
    'blackTentacles',
    'sickeningRadiance',
    'stormSphere',
    'waterySphere',
  ]);
  const lightClearOnly =
    effect.reaction === 'clear' &&
    (ctx.event?.action === 'sunburst' || ctx.event?.action === 'daylight' || ctx.event?.action === 'radianceOfTheDawn');
  for (const h of [...draft.hazards]) {
    const overlaps =
      h.hazard === 'web' || h.shape === 'cube'
        ? webCubeOverlap(h, center, radius)
        : flatDistance(h.center, center) <= radius + h.radius + EPS;
    if (!draft.hazards.includes(h) || !overlaps) continue;
    if (lightClearOnly) {
      const hdef = content.hazards[h.hazard];
      const isDarkness =
        hdef?.magicalDarkness === true ||
        MAGICAL_DARKNESS.has(h.hazard) ||
        (hdef?.blocksSight === true && !NON_DARKNESS_OBSCURE.has(h.hazard));
      const cap = ctx.event?.action === 'sunburst' ? Infinity : ctx.event?.action === 'daylight' ? 3 : 2;
      if (!isDarkness || (h.spellLevel ?? content.actions[h.hazard]?.spell?.level ?? 0) > cap) continue;
    }
    const next = content.hazards[h.hazard]?.transforms?.[effect.reaction];
    if (next === undefined) continue;
    if (h.hazard === 'web' && effect.reaction === 'ignite') {
      // Detach before applying fire: nested damage hooks can themselves ignite surfaces.
      draft.hazards.splice(draft.hazards.indexOf(h), 1);
      for (const c of Object.values(draft.entities)) {
        if (!draft.entities[c.id] || !touchesHazard(c, c.pos, h, content, draft)) continue;
        damageEffect(
          draft,
          { e: 'damage', type: 'fire', amount: { dice: '2d4' } },
          { ...ctx, roles: { self: h.ownerId, target: c.id } },
          content,
          out,
        );
      }
      if (h.concentrationOf) endConcentration(draft, h.concentrationOf, content, out);
      emit(draft, out, { t: 'hazard', op: 'removed', hazard: snapshot(h) });
      continue;
    }
    if (h.concentrationOf) {
      const holder = h.concentrationOf;
      delete h.concentrationOf;
      endConcentration(draft, holder, content, out);
    }
    if (next === null) {
      removeSurface(draft, h, out);
    } else {
      h.hazard = next;
      emit(draft, out, { t: 'hazard', op: 'changed', hazard: snapshot(h) });
    }
  }
}
