import type { EffectHooks } from '../effects/context';
import { executeEffects } from '../effects/execute';
import { emit } from '../events/emit';
import { toMeters } from '../math/abilities';
import { resolveSave, type SaveArgs } from '../pipeline/saves';
import type { Session } from '../pipeline/session';
import { creaturesInArea, type ResolvedArea } from '../pipeline/targets';
import { templateOf } from '../queries/creature';
import { spellSaveDc } from '../queries/save';
import { rollDie } from '../rng/dice';
import { rollSave } from '../rolls/save';
import { filterGlobeTargets, globeBlocksHazard, solidWallBlocks } from '../spatial/walls';
import { applyStatus, removeStatusInstance } from '../statuses/apply';
import type { ContentBundle, Effect } from '../types/content';
import type { Vec3 } from '../types/core';
import type { GameEvent } from '../types/events';
import type { Creature, GameState, HazardInstance, StatusInstance } from '../types/state';
import { igniteArea } from './hazards';
import { summonEffect } from './summons';

// Each ray prompts a separate save.
export function spray(draft: GameState, session: Session, args: SaveArgs, out: GameEvent[]) {
  const colors = ['fire', 'acid', 'lightning', 'poison', 'cold'] as const;
  for (const id of args.targets.entities) {
    const first = rollDie(draft.rng, 8);
    const rays = first === 8 ? [rollDie(draft.rng, 7), rollDie(draft.rng, 7)] : [first];
    const onSaveFail: Effect[] = rays.map((ray) => {
      const type = colors[ray - 1];
      if (type) return { e: 'damage', type, amount: { dice: '12d6' } };
      return { e: 'applyStatus', status: ray === 6 ? 'indigoRay' : 'violetRay', duration: 'permanent' };
    });
    for (const effect of onSaveFail)
      resolveSave(
        draft,
        session,
        {
          ...args,
          targets: { entities: [id], props: [] },
          def: { ...args.def, outcomes: { onSaveFail: [effect], onSaveSuccess: 'half' } },
        },
        out,
      );
  }
}

export function finishRay(
  draft: GameState,
  c: Creature,
  inst: StatusInstance,
  saved: boolean,
  content: ContentBundle,
  out: GameEvent[],
) {
  const stone = inst.statusId === 'indigoRay';
  if (stone) {
    const key = saved ? 'successes' : 'failures';
    const n = Number(inst.params?.[key] ?? 0) + 1;
    inst.params = { ...inst.params, [key]: n };
    if (n < 3) return;
  }
  removeStatusInstance(draft, c.id, inst.id, content, out);
  if (saved) return;
  applyStatus(
    draft,
    c.id,
    stone ? 'petrified' : 'banished',
    {
      sourceId: inst.sourceId,
      duration: stone ? 'permanent' : { minutes: 1 },
      ...(!stone ? { params: { temporaryBanish: true } } : {}),
    },
    content,
    out,
  );
}

export function raiseZombie(draft: GameState, session: Session, caster: Creature, victim: Creature, out: GameEvent[]) {
  if (victim.life.state !== 'dead' || templateOf(victim, session.content)?.creatureType !== 'humanoid') return;
  summonEffect(
    draft,
    { e: 'summon', creature: 'zombie', controlledBy: 'self', duration: 'permanent' },
    { roles: { self: caster.id }, event: { action: 'fingerOfDeath' }, point: victim.pos, map: session.map },
    session.content,
    out,
  );
}

export function spendStar(draft: GameState, c: Creature, content: ContentBundle, out: GameEvent[]) {
  const crown = c.statuses.find((s) => s.statusId === 'crownOfStars');
  if (!crown?.params) return;
  const left = Number(crown.params.stars) - 1;
  if (left <= 0) removeStatusInstance(draft, c.id, crown.id, content, out);
  else crown.params.stars = left;
}

export function lift(draft: GameState, c: Creature, inst: StatusInstance, out: GameEvent[]) {
  if (c.life.state === 'dead' || typeof inst.params?.groundY === 'number') return;
  const start = { ...c.pos };
  const end = { ...start, y: start.y + toMeters({ ft: inst.statusId === 'gravitySuspended' ? 100 : 10 }) };
  if (solidWallBlocks(draft, start, end)) return;
  inst.params = { ...inst.params, groundY: start.y };
  c.pos = end;
  emit(draft, out, { t: 'moved', actor: c.id, path: [start, { ...end }], kind: 'forced', cost: 0 });
}
export function release(
  draft: GameState,
  c: Creature,
  inst: StatusInstance,
  content: ContentBundle,
  out: GameEvent[],
  session?: Session,
) {
  const y = inst.params?.groundY;
  if (typeof y !== 'number' || c.pos.y <= y) return;
  const start = { ...c.pos };
  c.pos = { ...c.pos, y };
  emit(draft, out, { t: 'moved', actor: c.id, path: [start, { ...c.pos }], kind: 'forced', cost: 0 });
  if (c.life.state === 'dead') return;
  const gravity = inst.statusId === 'gravitySuspended';
  executeEffects(
    draft,
    [
      { e: 'damage', type: 'bludgeoning', amount: { dice: gravity ? '10d6' : '1d6' } },
      { e: 'applyStatus', status: 'prone' },
    ],
    {
      hooks: session?.hooks(),
      roles: { self: inst.sourceId, target: c.id },
      event: { action: gravity ? 'reverseGravity' : 'whirlwind' },
    },
    content,
    out,
  );
}

// The bead is detached before damage. Even if the caster is caught in the blast,
// their concentration check cannot detonate it a second time.
export function detonate(
  draft: GameState,
  c: Creature,
  h: HazardInstance,
  content: ContentBundle,
  out: GameEvent[],
  session?: Session,
) {
  const def = content.actions.delayedBlastFireball;
  if (!def || globeBlocksHazard(draft, h, h.center)) return;
  const slotLevel = h.slotLevel ?? 7;
  const rounds = Number(c.statuses.find((s) => s.statusId === 'delayedBlastFireball')?.params?.rounds ?? 0);
  const dice = `${12 + rounds + Math.max(0, slotLevel - 7)}d6`;
  const area: ResolvedArea = { shape: 'sphere', origin: h.center, size: h.radius, fromHeight: 0.9 };
  const targets = {
    entities: creaturesInArea(draft, session?.map, area, { content, excludeNeutral: true, sourceId: c.id }),
    props: [],
  };
  filterGlobeTargets(draft, h.castFrom ?? h.center, 7, targets, session?.map);
  const { entities } = targets;
  const event = { action: def.id, slotLevel };
  const base = { roles: { self: c.id, caster: c.id, source: c.id }, event, slotLevel, point: h.center };
  const onFail: Effect[] = [{ e: 'damage', type: 'fire', amount: { dice } }];
  const dc = { spellSave: 'self' } as const;
  if (session) {
    resolveSave(
      draft,
      session,
      {
        actor: c,
        def: {
          ...def,
          resolution: { kind: 'save', ability: 'dex', dc },
          outcomes: { onSaveFail: onFail, onSaveSuccess: 'half' },
        },
        targets: { entities, props: [], area },
        event,
        base,
        origin: h.center,
      },
      out,
    );
    igniteArea(draft, session, area, out);
  } else {
    // Out-of-pipeline removal (rest, direct kill/dispel) must not open reaction prompts.
    for (const target of entities)
      executeEffects(
        draft,
        [
          {
            e: 'save',
            who: 'target',
            ability: 'dex',
            dc,
            onFail,
            onSuccess: [{ e: 'damage', type: 'fire', amount: { half: { dice } } }],
          },
        ],
        { ...base, roles: { ...base.roles, target } },
        content,
        out,
      );
  }
}

export function isCage(h: HazardInstance) {
  return h.hazard === 'forcecage' || h.hazard === 'forcecageBox';
}
export function insideCage(h: HazardInstance, p: Vec3, r = 0) {
  return (
    Math.abs(p.x - h.center.x) + r < h.radius &&
    Math.abs(p.z - h.center.z) + r < h.radius &&
    p.y > h.center.y - 1.8 + 1e-6 &&
    p.y < h.center.y + 2 * h.radius
  );
}
/** Hollow, axis-aligned cube: two interior points never cross a face. Clip the
 * segment against the expanded solid to catch outside-to-outside traversal. */
export function crossesCage(h: HazardInstance, a: Vec3, b: Vec3, r: number) {
  if (insideCage(h, a, r) && insideCage(h, b, r)) return false;
  let enter = 0,
    exit = 1;
  for (const axis of ['x', 'y', 'z'] as const) {
    const start = a[axis] - h.center[axis];
    const delta = b[axis] - a[axis];
    const lo = axis === 'y' ? -1.8 : -h.radius - r;
    const hi = axis === 'y' ? 2 * h.radius : h.radius + r;
    if (Math.abs(delta) < 1e-9) {
      if (start < lo || start > hi) return false;
      continue;
    }
    const t = (lo - start) / delta,
      u = (hi - start) / delta;
    enter = Math.max(enter, Math.min(t, u));
    exit = Math.min(exit, Math.max(t, u));
    if (enter > exit) return false;
  }
  return true;
}
export function escapeCages(
  draft: GameState,
  c: Creature,
  to: Vec3,
  content: ContentBundle,
  out: GameEvent[],
  hooks?: EffectHooks,
) {
  for (const h of draft.hazards) {
    if (!isCage(h) || !insideCage(h, c.pos) || insideCage(h, to) || !h.ownerId || !draft.entities[h.ownerId]) continue;
    const roll = rollSave(
      draft,
      {
        kind: 'save',
        ability: 'cha',
        who: c.id,
        source: h.ownerId,
        target: { kind: 'DC', value: spellSaveDc(draft, h.ownerId, content) ?? 10 },
        event: { action: 'forcecage' },
      },
      content,
      out,
      hooks,
    );
    if (roll.outcome === 'failure' || roll.outcome === 'critFailure') return false;
  }
  return true;
}
