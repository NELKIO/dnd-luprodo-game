import { activeStatusIds, senseRange } from '../conditions/predicates';
import { toMeters } from '../math/abilities';
import { collectModifiers, hasDazedActionCap, hasDirectTag, isBanished, isEnclosedSphere } from '../modifiers/collect';
import { BASE_REACH, creaturesInArea, EPS, type ResolvedArea } from '../pipeline/targets';
import { compileMap } from '../spatial/compileMap';
import { distanceToPoint } from '../spatial/footprint';
import { TARGET_CENTER_HEIGHT } from '../spatial/los';
import type { AttackKind, ContentBundle } from '../types/content';
import type { DamageType, EntityId, PropId, Vec3 } from '../types/core';
import type { DeviceDef, FieldPatch, Warning } from '../types/encounterField';
import type { CompiledMap } from '../types/map';
import type { Creature, GameState } from '../types/state';
import { absentFromMap } from './antimagic';
import { gateDestination } from './hazards';

export function flying(c: Pick<Creature, 'statuses'>, content: ContentBundle): boolean {
  return c.statuses.some((s) =>
    content.statuses[s.statusId]?.modifiers?.some((m) => m.m === 'tag' && !m.when && m.tags.includes('flying')),
  );
}

export function patchActive(
  s: GameState,
  content: ContentBundle,
  patch: FieldPatch,
  round = s.combat?.round ?? 1,
): boolean {
  const field = s.combat?.field;
  if (!field || (patch.disabledBy && s.props[patch.disabledBy]?.active)) return false;
  switch (patch.kind) {
    case 'water':
      return true;
    case 'exposed':
      return field.weather === 'rain' || field.weather === 'storm';
    case 'light':
      return field.weather === 'eclipse';
    case 'petals': {
      if (field.weather !== 'sakura') return false;
      const clearings = content.maps[s.mapId]?.field?.patches.filter((p) => p.kind === 'petals') ?? [];
      return clearings[(round - 1) % clearings.length]?.id === patch.id;
    }
  }
}

/** Floor contact uses the supporting cell, never the outer edge of the footprint. A missing body samples terrain. */
export function fieldAt(s: GameState, content: ContentBundle, creature: Creature | undefined, pos: Vec3) {
  const hit = { water: false, exposed: false, wet: false, petals: false, light: false };
  const def = s.combat?.field && content.maps[s.mapId]?.field;
  if (!def || (creature && (creature.fled || absentFromMap(s, { ...creature, pos })))) return hit;
  const x = Math.floor(pos.x * 2) / 2 + 0.25;
  const z = Math.floor(pos.z * 2) / 2 + 0.25;
  const airborne = creature && flying(creature, content);
  for (const p of def.patches) {
    if (x < p.x0 || x >= p.x1 || z < p.z0 || z >= p.z1) continue;
    if (p.kind !== 'light' && (airborne || Math.abs(pos.y - p.floorY) > 0.25 + EPS)) continue;
    if (patchActive(s, content, p)) hit[p.kind] = true;
  }
  hit.wet = hit.water || hit.exposed;
  return hit;
}

export type FieldCause = 'wet' | 'light' | 'shadow';
/** The same cause feeds resistanceOf, target previews and the immutable damage log. */
export function fieldCause(
  s: GameState,
  content: ContentBundle,
  c: Creature,
  type: DamageType,
): FieldCause | undefined {
  const field = s.combat?.field;
  if (!field) return;
  if (type === 'lightning' || type === 'fire') return fieldAt(s, content, c, c.pos).wet ? 'wet' : undefined;
  if (field.weather !== 'eclipse' || (type !== 'necrotic' && type !== 'radiant') || c.fled || absentFromMap(s, c))
    return;
  const light = fieldAt(s, content, c, c.pos).light;
  if (light && type === 'radiant') return 'light';
  if (!light && type === 'necrotic') return 'shadow';
}

export const FOG_RANGE = 9;
export function fogRange(s: GameState, content: ContentBundle, observer: Creature): number {
  return s.combat?.field?.weather === 'fog'
    ? Math.max(FOG_RANGE, senseRange(s, observer, content, 'blindsight'))
    : Infinity;
}
export function weatherAttackPenalty(
  s: GameState,
  content: ContentBundle,
  actor: Creature,
  kind: AttackKind,
  dist: number,
): boolean {
  return (
    (kind === 'rangedWeapon' || kind === 'rangedSpell') &&
    dist > FOG_RANGE + EPS &&
    dist > fogRange(s, content, actor) + EPS
  );
}

export type FieldCandidate = { id: EntityId; pos: Vec3 };
/** Mirror resolveAreaEffects, substituting a possible endpoint without moving the real actor. */
export function previewWarning(
  s: GameState,
  content: ContentBundle,
  map: CompiledMap | undefined,
  warning: Warning,
  candidate?: FieldCandidate,
) {
  const t = content.actions[warning.action]?.targeting;
  if (t?.type !== 'area') return { radius: 0, targets: [] as EntityId[] };
  const area: ResolvedArea = {
    shape: t.shape,
    origin: { ...warning.at },
    size: toMeters(t.size),
    ...(t.width ? { width: toMeters(t.width) } : {}),
    fromHeight: TARGET_CENTER_HEIGHT,
  };
  const c = candidate && s.entities[candidate.id];
  const state = c && candidate ? { ...s, entities: { ...s.entities, [c.id]: { ...c, pos: candidate.pos } } } : s;
  const targets = creaturesInArea(state, map, area, {
    content,
    excludeNeutral: true,
    ...(warning.owner !== undefined ? { sourceId: warning.owner } : {}),
  }).filter((id) => id !== warning.owner);
  return { radius: area.size, targets };
}

export interface DevicePreview {
  device: DeviceDef;
  ok: boolean;
  inReach: boolean;
  cost: 'bonus';
  reason?: string;
  exit?: Vec3;
  cancels: string[];
}

export function previewDevice(
  s: GameState,
  content: ContentBundle,
  c: Creature,
  propId: PropId,
  map?: CompiledMap,
): DevicePreview | undefined {
  const def = content.maps[s.mapId];
  const device = def?.field?.devices.find((d) => d.prop === propId);
  if (!device || !def) return;
  const prop = def.props.find((p) => p.id === propId);
  const st = s.props[propId];
  const b = s.combat;
  const field = b?.field;
  const inReach = !!prop && distanceToPoint(c, prop.pos) <= BASE_REACH + EPS;
  const result: DevicePreview = {
    device,
    inReach,
    cost: 'bonus',
    ok: false,
    cancels:
      device.kind === 'quench'
        ? (field?.warnings.filter((w) => w.anchor === device.anchor).map((w) => w.id) ?? [])
        : [],
  };
  const fail = (reason: string) => ({ ...result, reason });
  if (!b || !field || s.mode !== 'combat' || s.pendingReaction || (map && map.def.id !== s.mapId))
    return fail('invalidTarget');
  if (!prop?.interact?.includes('use') || !st) return fail('cannotInteract');
  if (st.destroyed) return fail('propDestroyed');
  if (st.locked) return fail('locked');
  if (device.kind === 'relay' ? field.usedRound[propId] === b.round : st.active) return fail('actionUnavailable');
  const turn = b.turn;
  if (turn.actorId !== c.id) return fail('notYourTurn');
  const statuses = activeStatusIds(c, content, s);
  if (
    c.life.state !== 'alive' ||
    c.fled ||
    statuses.has('incapacitated') ||
    isBanished(s, c, content) ||
    isEnclosedSphere(s, c, content)
  )
    return fail('incapacitated');
  if (turn.bonusUsed || turn.deviceUsed) return fail('noBonusActionLeft');
  if (
    turn.confusedLocked ||
    statuses.has('confused') ||
    hasDirectTag(s, c, content, 'confused') ||
    (hasDazedActionCap(s, c, content) && (turn.moved || turn.actionUsed > 0)) ||
    collectModifiers(s, c.id, content).some(({ mod }) => mod.m === 'block' && mod.what === 'bonusActions')
  )
    return fail('bonusActionsBlocked');
  if (device.kind === 'relay') {
    const exit = gateDestination(s, content, map ?? compileMap(def), c, device.exit);
    if (!exit) return fail('invalidTarget');
    result.exit = exit;
  }
  if (!inReach) return fail('outOfRange');
  return { ...result, ok: true };
}
