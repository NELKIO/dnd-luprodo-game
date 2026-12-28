/**
 * First-class Aura / Emanation runtime (`FeatureDef.aura`, `FeatureDef.auras`, `StatusDef.auras`):
 * - Dynamic modifier projection is handled inside `modifiers/collect.ts` using `collectActiveAuras` & `auraMatchesRecipient`.
 * - Turn-start (`onTurnStart`), turn-end (`onTurnEnd`), and movement-entry (`onEnter`) aura pulses run here.
 */

import { evaluateCondition } from '../conditions/evaluate';
import { activeStatusIds, relationOf } from '../conditions/predicates';
import { toMeters } from '../math/abilities';
import { isBanished, isEnclosedSphere } from '../modifiers/collect';
import { addUsage, usageOf } from '../pipeline/economy';
import { runEffects } from '../pipeline/run';
import type { Session } from '../pipeline/session';
import { EPS } from '../pipeline/targets';
import { featuresOf } from '../queries/creature';
import { creatureDistance } from '../spatial/footprint';
import { detSinCos } from '../spatial/vision';
import { globeBlocksSpell } from '../spatial/walls';
import type { AuraDef, ContentBundle } from '../types/content';
import type { EntityId, LocKey, Vec3 } from '../types/core';
import type { GameEvent } from '../types/events';
import type { Creature, GameState, StatusInstance } from '../types/state';
import { inNullField, suppressed } from './antimagic';
import { despawnSummon } from './summons';
import { isTimeStoppedForOther } from './timeStop';

export interface ActiveAuraEntry {
  /** Deduplication key (defaults to parent feature/status id). */
  key: string;
  aura: AuraDef;
  sourceKind: 'feature' | 'status';
  sourceId: string;
  label: LocKey;
  src: Creature;
  instance?: StatusInstance;
}

/** Collects all active `AuraDef` entries projected by `src` (features + statuses). */
export function collectActiveAuras(state: GameState, src: Creature, content: ContentBundle): ActiveAuraEntry[] {
  if (src.fled || src.life.state === 'dead' || isTimeStoppedForOther(state, src.id)) return [];
  // Most creatures project nothing. Avoid collecting every modifier for banishment
  // and consciousness on every query until we actually find a source.
  const out: ActiveAuraEntry[] = [];

  const isPolymorphed = src.statuses.some((s) => s.statusId === 'polymorph');
  if (!isPolymorphed && !inNullField(state, src.pos, src.size)) {
    const extended = src.classes.some((cl) => cl.classId === 'paladin' && cl.level >= 18);
    for (const fid of featuresOf(src, content)) {
      const def = content.features[fid];
      if (!def?.aura && !def?.auras?.length) continue;
      const list = def.aura ? [def.aura, ...(def.auras ?? [])] : (def.auras ?? []);
      for (const aura of list) {
        out.push({
          key: aura.id ?? fid,
          aura:
            extended && (def.origin === 'class' || def.origin === 'subclass') && toMeters(aura.radius) === 3
              ? { ...aura, radius: { ft: 30 } }
              : aura,
          sourceKind: 'feature',
          sourceId: fid,
          label: def.name,
          src,
        });
      }
    }
  }

  const seenStatuses = new Set<string>();
  for (const inst of src.statuses) {
    const def = content.statuses[inst.statusId];
    if (!def?.auras?.length || suppressed(state, src, inst, content)) continue;
    if (def.stacking?.policy !== 'stackInstances') {
      if (seenStatuses.has(inst.statusId)) continue;
      seenStatuses.add(inst.statusId);
    }
    for (const aura of def.auras) {
      out.push({
        key: aura.id ?? inst.statusId,
        aura,
        sourceKind: 'status',
        sourceId: inst.statusId,
        label: def.name,
        src,
        instance: inst,
      });
    }
  }
  if (!out.length || isBanished(state, src, content)) return [];
  const conscious = src.life.state === 'alive' && !activeStatusIds(src, content, state).has('incapacitated');
  return conscious ? out : out.filter(({ aura }) => aura.requiresConscious === false);
}

/** Checks whether `target` (optionally at `targetPos` / with source at `srcPos`) is within and affected by `aura`. */
export function auraMatchesRecipient(
  state: GameState,
  src: Creature,
  target: Creature,
  aura: AuraDef,
  content: ContentBundle,
  opts?: { srcPos?: Vec3; targetPos?: Vec3; skipWhen?: boolean },
): boolean {
  if (target.fled || target.life.state === 'dead') return false;
  const includeSelf = aura.includeSelf ?? aura.affects !== 'enemies';
  if (src.id === target.id) {
    if (!includeSelf) return false;
  } else {
    const rel = relationOf(src, target);
    if (aura.affects === 'allies' && rel !== 'ally') return false;
    if (aura.affects === 'enemies' && rel !== 'enemy') return false;
  }
  const srcBody = opts?.srcPos ? { pos: opts.srcPos, size: src.size } : src;
  const targetBody = opts?.targetPos ? { pos: opts.targetPos, size: target.size } : target;
  if (creatureDistance(srcBody, targetBody) > toMeters(aura.radius) + EPS) return false;
  if (isBanished(state, target, content)) return false;
  if (src.id !== target.id && (isEnclosedSphere(state, src, content) || isEnclosedSphere(state, target, content))) {
    return false;
  }
  if (aura.id !== 'antimagicField' && inNullField(state, targetBody.pos, target.size)) return false;
  const spellLevel = content.actions[aura.id ?? '']?.spell?.level;
  if (
    aura.id !== 'antimagicField' &&
    spellLevel !== undefined &&
    globeBlocksSpell(state, srcBody.pos, targetBody.pos, spellLevel)
  )
    return false;
  if (aura.id === 'antimagicCone') {
    const [fx, fz] = detSinCos(src.facing);
    const dx = targetBody.pos.x - srcBody.pos.x,
      dz = targetBody.pos.z - srcBody.pos.z;
    if (2 * Math.abs(dx * fz - dz * fx) > dx * fx + dz * fz + EPS) return false;
  }
  if (aura.when && !opts?.skipWhen) {
    const roles = { self: target.id, target: target.id, source: src.id, caster: src.id };
    if (!evaluateCondition(aura.when, { state, content, roles }, 'fast').ok) return false;
  }
  return true;
}

function auraSlotLevel(draft: GameState, entry: ActiveAuraEntry): number | undefined {
  const fromParam = entry.instance?.params?.slotLevel;
  if (typeof fromParam === 'number') return fromParam;
  const holder = entry.instance?.concentrationOf;
  if (holder) return draft.entities[holder]?.concentration?.slotLevel;
  return entry.src.concentration?.slotLevel;
}

function runAuraEffects(
  draft: GameState,
  session: Session,
  entry: ActiveAuraEntry,
  victim: EntityId,
  which: 'onEnter' | 'onTurnStart' | 'onTurnEnd',
  out: GameEvent[],
): void {
  const effects = entry.aura[which];
  if (!effects?.length || isTimeStoppedForOther(draft, entry.src.id)) return;
  const target = draft.entities[victim];
  if (!target || target.life.state === 'dead') return;
  if (entry.aura.oncePerTurn || which === 'onEnter') {
    const uKey = `aura:${entry.key}:${victim}`;
    if (usageOf(entry.src, 'turn', uKey) > 0) return;
    addUsage(entry.src, 'turn', uKey);
  }
  const slotLevel = auraSlotLevel(draft, entry);
  const concOf = entry.instance?.concentrationOf;
  const before = out.length;
  runEffects(
    draft,
    session,
    effects,
    {
      roles: { self: entry.src.id, source: entry.src.id, caster: entry.src.id, target: victim },
      event: {
        action: concOf
          ? draft.entities[concOf]?.concentration?.actionId
          : (entry.src.summon?.sourceAction ?? entry.instance?.statusId?.toString()),
      },
      point: { ...entry.src.pos },
      ...(concOf ? { concentrationOf: concOf } : {}),
      ...(slotLevel !== undefined ? { slotLevel } : {}),
    },
    out,
  );
  // Guardian of Faith (L4): track total damage dealt up to 60 and despawn when exhausted.
  const isGuardianOfFaith =
    entry.key === 'guardianOfFaith' ||
    entry.src.templateId === 'guardianOfFaith' ||
    entry.src.summon?.sourceAction === 'guardianOfFaith';
  if (isGuardianOfFaith && draft.entities[entry.src.id]) {
    let dealt = 0;
    for (let i = before; i < out.length; i++) {
      const ev = out[i];
      if (ev?.t === 'damage' && ev.target === victim) dealt += ev.amount;
    }
    if (dealt > 0) {
      const g = draft.entities[entry.src.id];
      if (g?.summon) {
        const pool = (g.summon.damagePool ?? 60) - dealt;
        g.summon.damagePool = Math.max(0, pool);
        g.hp.current = Math.max(0, Math.min(g.hp.max, g.summon.damagePool));
        if (pool <= 0) despawnSummon(draft, g.id, session.content, out);
      } else if (g) {
        g.hp.current = Math.max(0, g.hp.current - dealt);
        if (g.hp.current <= 0) g.life.state = 'dead';
      }
    }
  }
}

/** Start or end of `who`'s turn: fire `onTurnStart` / `onTurnEnd` for all active auras covering `who`. */
export function auraTurn(
  draft: GameState,
  session: Session,
  who: EntityId,
  phase: 'turnStart' | 'turnEnd',
  out: GameEvent[],
): void {
  const which = phase === 'turnStart' ? 'onTurnStart' : 'onTurnEnd';
  const sources = Object.values(draft.entities).sort((a, b) => (a.id < b.id ? -1 : 1));
  const firedKeys = new Set<string>();
  for (const src of sources) {
    for (const entry of collectActiveAuras(draft, src, session.content)) {
      if (!entry.aura[which]?.length) continue;
      if (firedKeys.has(entry.key)) continue;
      const target = draft.entities[who];
      if (!target || !auraMatchesRecipient(draft, src, target, entry.aura, session.content)) continue;
      firedKeys.add(entry.key);
      runAuraEffects(draft, session, entry, who, which, out);
    }
  }
}

/** Closest point on segment a->b to target point p (in XZ plane, interpolated Y). */
export function closestPointOnSegment(a: Vec3, b: Vec3, p: Vec3): Vec3 {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz;
  if (lenSq <= 1e-12) return { ...a };
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / lenSq));
  return { x: a.x + t * dx, y: a.y + t * (b.y - a.y), z: a.z + t * dz };
}

/**
 * Movement pulse for dynamic auras with `onEnter`:
 * fires when `who` enters an aura OR when an aura bearer `who` moves onto/past another creature (including drive-by).
 */
export function pulseAuras(draft: GameState, session: Session, who: EntityId, out: GameEvent[], path?: Vec3[]): void {
  const start = path?.[0];
  const sources = Object.values(draft.entities).sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const src of sources) {
    if (!draft.entities[src.id]) continue;
    for (const entry of collectActiveAuras(draft, src, session.content)) {
      if (!entry.aura.onEnter?.length) continue;
      const candidates =
        src.id === who
          ? Object.values(draft.entities).sort((a, b) => (a.id < b.id ? -1 : 1))
          : draft.entities[who]
            ? [draft.entities[who]]
            : [];
      for (const target of candidates) {
        if (!draft.entities[target.id] || !draft.entities[src.id]) continue;
        const movingSrc = src.id === who;
        const matchAt = (pos: Vec3) =>
          auraMatchesRecipient(draft, src, target, entry.aura, session.content, {
            ...(movingSrc ? { srcPos: pos } : { targetPos: pos }),
          });
        let entered = false;
        if (path && path.length >= 2 && start) {
          let wasOutside = !matchAt(start);
          const refPos = movingSrc ? target.pos : src.pos;
          for (let i = 0; i + 1 < path.length; i++) {
            const a = path[i] as Vec3;
            const b = path[i + 1] as Vec3;
            if (!wasOutside) {
              if (!matchAt(a)) wasOutside = true;
            }
            if (wasOutside) {
              const closest = closestPointOnSegment(a, b, refPos);
              if (matchAt(closest) || matchAt(b)) {
                entered = true;
                break;
              }
            } else if (!matchAt(b)) {
              wasOutside = true;
            }
          }
        } else {
          const nowInside = auraMatchesRecipient(draft, src, target, entry.aura, session.content);
          const wasInside = start ? matchAt(start) : false;
          entered = nowInside && !wasInside;
        }
        if (!entered) continue;
        runAuraEffects(draft, session, entry, target.id, 'onEnter', out);
      }
    }
  }
}

/** Marks initial targets of an emanation spell so moving afterward on the same turn won't double-trigger `oncePerTurn`. */
export function markInitialEmanationHits(
  draft: GameState,
  actor: Creature,
  targets: readonly EntityId[],
  content: ContentBundle,
): void {
  const auras = collectActiveAuras(draft, actor, content).filter((e) => e.aura.oncePerTurn);
  if (!auras.length) return;
  for (const entry of auras) {
    for (const id of targets) addUsage(actor, 'turn', `aura:${entry.key}:${id}`);
  }
}
