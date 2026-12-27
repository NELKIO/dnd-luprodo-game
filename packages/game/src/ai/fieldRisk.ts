import {
  activeStatusIds,
  type Creature,
  collectModifiers,
  coverAgainst,
  distanceToPoint,
  evaluateValue,
  flatDistance,
  footprintRadius,
  type GameState,
  groundHeightAt,
  leavingReachProvokes,
  previewDevice,
  previewWarning,
  queries,
  relationOf,
  resistanceOf,
  toMeters,
  type Vec3,
  type Warning,
} from '@luprodo/rules';
import { coverBonus } from '@luprodo/rules/src/pipeline/targets';
import { atPosition, type Context, EPS, planPath, ring } from '../rulesAdapter';
import type { ScoredCandidate } from './score';

/** Each fragment is telegraphed separately, but only the nearest unblocked one rolls against this body. */
export function fieldRisk(s: GameState, actor: Creature, ctx: Context, pos = actor.pos): number {
  const b = s.combat;
  if (!b?.field?.warnings.length) return 0;
  const { map, content } = ctx;
  const before20 = (b.order.find((entry) => entry.entityId === actor.id)?.initiative ?? 0) >= 20;
  const state = actor.pos === pos ? s : atPosition(s, actor, pos);
  const body = state.entities[actor.id];
  if (!body) return 0;
  const groups = new Map<string, Warning>();
  for (const w of b.field.warnings) {
    if (w.owner === actor.id || w.dueRound > b.round + (before20 ? 0 : 1)) continue;
    if (!previewWarning(state, content, map, w).targets.includes(actor.id)) continue;
    const key = JSON.stringify([w.kind, w.owner, w.dueRound, w.pattern]);
    const prev = groups.get(key);
    const delta = prev ? distanceToPoint(body, w.at) - distanceToPoint(body, prev.at) : 0;
    if (!prev || delta < 0 || (delta === 0 && w.anchor < prev.anchor)) groups.set(key, w);
  }
  let risk = 0;
  for (const w of groups.values()) {
    const action = content.actions[w.action];
    const res = action?.resolution;
    if (!action || res?.kind !== 'save' || typeof res.dc !== 'number') continue;
    const cover = res.ability === 'dex' ? coverBonus(coverAgainst(state, map, w.at, body, [])) : 0;
    const fail = queries.saveFailureChance(state, actor.id, content, res.ability, res.dc, cover, w.action, w.owner);
    const half = action.outcomes.onSaveSuccess === 'half';
    const evasion =
      half &&
      res.ability === 'dex' &&
      !activeStatusIds(body, content, state).has('incapacitated') &&
      (content.creatures[actor.templateId]?.tags?.includes('evasion') ||
        collectModifiers(state, actor.id, content, { unconditionalOnly: true }).some(
          ({ mod }) => mod.m === 'tag' && mod.tags.includes('evasion'),
        ));
    const saveFactor = evasion ? fail * 0.5 : fail + (half ? (1 - fail) * 0.5 : 0);
    for (const e of action.outcomes.onSaveFail ?? []) {
      if (e.e !== 'damage' || e.type === 'weapon') continue;
      const r = resistanceOf(state, actor.id, e.type, content, w.owner, { action: w.action });
      if (!r.immune)
        risk +=
          evaluateValue(e.amount, { state, content, roles: { target: actor.id } }) *
          saveFactor *
          (r.resist ? 0.5 : 1) *
          (r.vulnerable ? 2 : 1);
    }
  }
  return risk;
}

/** One memo per scoring pass, never shared across replay/mutation. Terrain and opportunity costs are separate. */
export function fieldPlanner(
  s: GameState,
  actor: Creature,
  ctx: Context,
  terrain: { path(points: Vec3[]): number; at(pos: Vec3): number },
  oaCost: number,
) {
  const { map, content } = ctx;
  const field = s.combat?.field;
  const cache = new Map<string, number>();
  const at = (p: Vec3) => {
    if (!field?.warnings.length) return 0;
    const key = `${p.x}/${p.y}/${p.z}`;
    const saved = cache.get(key);
    if (saved !== undefined) return saved;
    const value = fieldRisk(s, actor, ctx, p);
    cache.set(key, value);
    return value;
  };
  const here = at(actor.pos);
  const addEscapes = (list: ScoredCandidate[]) => {
    const budget = s.combat?.turn.movementLeft ?? 0;
    if (!field || !here || budget < 0.5) return;
    const nearest = field.warnings
      .filter((w) => previewWarning(s, content, map, w).targets.includes(actor.id))
      .sort((a, b) => flatDistance(a.at, actor.pos) - flatDistance(b.at, actor.pos))[0];
    const t = nearest && content.actions[nearest.action]?.targeting;
    if (!nearest || t?.type !== 'area') return;
    const radius = toMeters(t.size) + footprintRadius(actor.size);
    for (const r of [radius + 0.35, radius + 1.5])
      for (const p of ring(nearest.at, r)) {
        if (flatDistance(actor.pos, p) > budget + EPS) continue;
        const plan = planPath(s, actor.id, { ...p, y: groundHeightAt(map, p.x, p.z) }, ctx);
        const dest = plan?.points.at(-1);
        if (!plan || !dest || plan.cost > budget + EPS || at(dest) > 0) continue;
        const oa = leavingReachProvokes(s, actor.id, plan.points, content, map).length;
        const score = here - plan.cost * 0.45 - oa * oaCost - terrain.path(plan.points);
        if (score > 0) list.push({ cmd: { t: 'moveTo', actor: actor.id, dest }, tag: 'field:escape', score });
      }
  };
  const addDevices = (list: ScoredCandidate[]) => {
    if (!field || s.combat?.turn.bonusUsed) return;
    for (const d of content.maps[s.mapId]?.field?.devices ?? []) {
      const preview = previewDevice(s, content, actor, d.prop, map);
      if (!preview?.ok) continue;
      let gain = 0;
      if (preview.exit) {
        gain = here - at(preview.exit) + terrain.at(actor.pos) - terrain.at(preview.exit);
      } else {
        const after = {
          ...s,
          props: { ...s.props, [d.prop]: { ...s.props[d.prop], active: true } },
          combat: s.combat && {
            ...s.combat,
            field: { ...field, warnings: field.warnings.filter((w) => !preview.cancels.includes(w.id)) },
          },
        };
        for (const c of Object.values(s.entities)) {
          if (c.life.state !== 'alive' || c.fled || (c !== actor && relationOf(actor, c) !== 'ally')) continue;
          gain += (fieldRisk(s, c, ctx) - fieldRisk(after, c, ctx)) * (c === actor ? 1 : 0.7);
        }
      }
      if (gain > 2)
        list.push({
          cmd: { t: 'interact', actor: actor.id, verb: 'use', target: { prop: d.prop } },
          tag: `field:${d.kind}`,
          score: gain - 2,
        });
    }
  };
  const finish = (list: ScoredCandidate[], dashDest?: Vec3) => {
    if (!field?.warnings.length) return;
    for (const candidate of list) {
      const { cmd, tag } = candidate;
      if (cmd.t === 'moveTo') candidate.score -= at(cmd.dest);
      else if (tag.startsWith('dash:') && dashDest) candidate.score -= at(dashDest);
      else if (cmd.t === 'endTurn') candidate.score -= here;
    }
    addEscapes(list);
    addDevices(list);
    if (here > 0) list.push({ cmd: { t: 'endTurn', actor: actor.id }, score: -here, tag: 'field:end' });
  };
  return { at, here, finish };
}
