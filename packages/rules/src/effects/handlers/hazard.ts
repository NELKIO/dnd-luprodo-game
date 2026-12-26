/**
 * `hazard`: поверхности и облака.
 * - `create` — в точке `ctx.point` (`at: 'point'`) или под субъектом; владелец — `self`; длительность в раундах
 *   (минуты × 10) в бою даёт `expiresAtRound`. Истечение и урон поверхностей — конвейер/бой (A4).
 * - `transform` — реакция (`ignite`, `douse`…) по кругу с центром в `ctx.point` (иначе цель, иначе `self`):
 *   каждая задетая поверхность превращается по `HazardDef.transforms` (`null` — исчезает, нет записи — не меняется).
 * События `hazard` несут копию экземпляра.
 */
import { isOncePerTurnHazard, syncVoidBlindness, touchesHazard, webCubeOverlap } from '../../combat/hazards';
import { emit } from '../../events/emit';
import { toMeters } from '../../math/abilities';
import { isBanished, isEnclosedSphere } from '../../modifiers/collect';
import { addUsage, usageOf } from '../../pipeline/economy';
import { requireCreature } from '../../queries/creature';
import { flatDistance } from '../../spatial/footprint';
import { wallPanels } from '../../spatial/walls';
import { endConcentration } from '../../statuses/concentration';
import { resolveDuration } from '../../statuses/duration';
import type { ContentBundle, Effect } from '../../types/content';
import type { EntityId, Vec3 } from '../../types/core';
import type { GameEvent } from '../../types/events';
import type { GameState, HazardInstance } from '../../types/state';
import { type EffectContext, subjectOf } from '../context';
import { executeEffects } from '../execute';
import { isProtectedNeutralNpc } from '../life';
import { damageEffect } from './damage';

const EPS = 1e-6;

function snapshot(h: HazardInstance): HazardInstance {
  return { ...h, center: { ...h.center }, ...(h.end ? { end: { ...h.end } } : {}) };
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
    if (skipIds?.has(c.id)) continue;
    if (!draft.entities[c.id] || c.life.state === 'dead' || isProtectedNeutralNpc(c, content)) continue;
    if (isBanished(draft, c, content) || isEnclosedSphere(draft, c, content)) continue;
    if (!touchesHazard(c, c.pos, h, content)) continue;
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
        ...(h.concentrationOf ? { concentrationOf: h.concentrationOf } : {}),
        ...(h.slotLevel !== undefined ? { slotLevel: h.slotLevel } : {}),
      },
      content,
      out,
    );
  }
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
      if (touchesHazard(c, c.pos, h, content)) alreadyTouching.add(c.id);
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
    const dx = dest.x - h.center.x;
    const dy = dest.y - h.center.y;
    const dz = dest.z - h.center.z;
    h.center = dest;
    if (h.end) h.end = { x: h.end.x + dx, y: h.end.y + dy, z: h.end.z + dz };
    if (h.hazard === 'waterySphere' && (Math.abs(dx) > EPS || Math.abs(dz) > EPS)) {
      for (const c of Object.values(draft.entities).sort((a, b) => (a.id < b.id ? -1 : 1))) {
        if (!alreadyTouching.has(c.id) || c.life.state === 'dead') continue;
        const engulfed = c.statuses.some(
          (s) =>
            (s.statusId === 'waterySphereEngulfed' || s.statusId === 'restrained') &&
            (s.sourceId === owner || s.concentrationOf === owner),
        );
        if (!engulfed) continue;
        const prev = { ...c.pos };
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
      id: `hz${draft.seq + 1}`,
      hazard: effect.hazard,
      ...(ctx.slotLevel !== undefined ? { slotLevel: ctx.slotLevel } : {}),
      ...(ctx.concentrationOf ? { concentrationOf: ctx.concentrationOf } : {}),
      center,
      radius,
      ...(shape ? { shape } : {}),
      ...(end ? { end } : {}),
      ...(width !== undefined ? { width } : {}),
      ...(ctx.roles.self !== undefined ? { ownerId: ctx.roles.self } : {}),
      ...(expiresAtRound !== undefined ? { expiresAtRound } : {}),
    };
    for (const panel of wallPanels(h)) {
      draft.hazards.push(panel);
      emit(draft, out, { t: 'hazard', op: 'created', hazard: snapshot(panel) });
    }
    if (effect.triggerOnCreate) triggerHazardEnter(draft, h, ctx, content, out);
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
    'web',
    'blackTentacles',
    'sickeningRadiance',
    'stormSphere',
    'waterySphere',
  ]);
  const lightClearOnly =
    effect.reaction === 'clear' && (ctx.event?.action === 'daylight' || ctx.event?.action === 'radianceOfTheDawn');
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
      if (!isDarkness) continue;
    }
    const next = content.hazards[h.hazard]?.transforms?.[effect.reaction];
    if (next === undefined) continue;
    if (h.hazard === 'web' && effect.reaction === 'ignite') {
      // Detach before applying fire: nested damage hooks can themselves ignite surfaces.
      draft.hazards.splice(draft.hazards.indexOf(h), 1);
      for (const c of Object.values(draft.entities)) {
        if (!draft.entities[c.id] || !touchesHazard(c, c.pos, h, content)) continue;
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
      draft.hazards.splice(draft.hazards.indexOf(h), 1);
      emit(draft, out, { t: 'hazard', op: 'removed', hazard: snapshot(h) });
    } else {
      h.hazard = next;
      emit(draft, out, { t: 'hazard', op: 'changed', hazard: snapshot(h) });
    }
  }
}
