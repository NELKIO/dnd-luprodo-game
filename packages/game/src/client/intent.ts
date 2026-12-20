/** One analysis drives hover text, cursor, 3D overlays and click commands. */
import {
  type ActionDef,
  BASE_REACH,
  type Command,
  type CompiledMap,
  type Creature,
  creatureDistance,
  distanceToPoint,
  effectiveAction,
  flatDistance,
  footprintRadius,
  type GameState,
  groundHeightAt,
  leavingReachProvokes,
  queries,
  type Reason,
  relationOf,
  type TargetSpec,
  toMeters,
  type Vec3,
} from '@luprodo/rules';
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
  HoverInfoVM,
  InputMode,
  OverlayState,
  PickResult,
} from '../types';
import { actionName, damageOf, healOf, nameOf, propName, saveFailChance, successChance } from './common';

export interface Analysis {
  hover: HoverInfoVM | null;
  cursor: CursorKind;
  path?: OverlayState['path'];
  aoe?: AoeOverlay;
  highlights: OverlayState['highlights'];
  markers: OverlayState['markers'];
  rangeRings: OverlayState['rangeRings'];
  click: Command[];
  addTarget?: string;
  select?: string;
  inspect?: string;
  loot?: ContainerRef;
}
interface AnalyzeInput {
  s: GameState;
  ctx: Context & { adapter: Adapter };
  mode: InputMode;
  actor?: string;
  pick?: PickResult;
  shownHp?: (c: Creature) => number;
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
  for (const r of [0.5, 0.85, 1.1]) {
    const candidates = ring(dest, r)
      .map((p) => ({ x: p.x, y: groundHeightAt(ctx.map, p.x, p.z), z: p.z }))
      .filter((p) => isWalkableCell(ctx.map, p) && Math.abs(p.y - dest.y) < 0.6)
      .sort((a, b) => flatDistance(a, dest) - flatDistance(b, dest));
    for (const cand of candidates) {
      const path = ctx.adapter.planPath(s, actor.id, cand, ctx);
      if (path) return { dest: cand, path };
    }
  }
  return null;
}
export function analyze({ s, ctx, mode, actor: id, pick, shownHp }: AnalyzeInput): Analysis {
  const { map, content, adapter } = ctx;
  const actor = s.entities[mode.kind === 'targeting' || mode.kind === 'move' ? mode.actor : (id ?? '')];
  const turn = s.combat?.turn;
  const budget = turn?.movementLeft ?? Infinity;
  const out: Analysis = { hover: null, cursor: 'default', highlights: [], markers: [], rangeRings: [], click: [] };
  if (!actor || s.mode === 'dialogue' || s.mode === 'ended') return out;
  if (turn?.actorId === actor.id) out.rangeRings.push({ center: actor.pos, radius: budget, kind: 'move' });
  if (!pick || !(pick.entity || pick.prop || pick.point)) return out;
  const entity = s.entities[pick.entity ?? ''];
  const prop = map.def.props.find((p) => p.id === pick.prop);
  const hover: HoverInfoVM = {
    actor: actor.id,
    mode: mode.kind,
    target: { ...pick },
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
  if (entity) {
    hover.title = nameOf(s, entity.id);
    hover.targetHp = { current: shownHp ? shownHp(entity) : entity.hp.current, max: entity.hp.max };
    hover.targetAc = queries.ac(s, entity.id, content);
  }
  if (prop) hover.title = propName(map, prop.id, content);
  function done(cursor: CursorKind, reasons: Reason[] = []) {
    hover.reasons = reasons;
    hover.valid = !reasons.length;
    out.cursor = hover.cursor = hover.valid || cursor === 'busy' ? cursor : 'invalid';
    if (!hover.valid) out.click = [];
    return out;
  }
  if (s.pendingReaction) return done('busy', [{ code: 'reactionPending' }]);
  if (turn && turn.actorId !== actor.id) return done('busy', [{ code: 'notYourTurn' }]);
  const move = (dest: Vec3, group = false): Command => ({
    t: 'moveTo',
    actor: actor.id,
    dest,
    ...(group ? { group: true } : {}),
  });
  const ground = (p: Vec3) => ({ ...p, y: groundHeightAt(map, p.x, p.z) });
  const showPath = (plan: PathPlan) => {
    const { length, cost, points } = plan;
    const risk = turn ? leavingReachProvokes(s, actor.id, points, content, map) : [];
    const warnOA = risk.map((r) => r.at);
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
    if (risk.length)
      hover.warnings.push({
        kind: 'opportunityAttack',
        text: { key: 'ui.warning.opportunityAttack' },
        entities: risk.map((r) => r.by),
        at: warnOA,
      });
    out.path = { points, reachableUpTo: upTo, total: length, warnOA };
    hover.path = { length, cost, reachable, remaining: turn ? budget - cost : queries.speed(s, actor.id, content) };
    hover.preview.push({ key: 'ui.preview.walk', params: { m: round(length) } });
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
    hover.action = { choice, name: actionName(content, def.id) };
    const range = adapter.actionRange(s, a, def, content);
    if (t.type === 'creature' || t.type === 'point' || (t.type === 'area' && t.origin === 'point'))
      out.rangeRings.push({ center: a.pos, radius: range.long, kind: 'action' });
    for (const entity of picked) out.highlights.push({ entity, kind: 'target' });
    let spec: TargetSpec = {};
    const point = pick?.point ?? entity?.pos ?? prop?.pos;
    if (t.type === 'creature') {
      if (entity) spec = { entities: [...picked, entity.id] };
      else if (prop) spec = { props: [prop.id], ...(picked.length ? { entities: picked } : {}) };
      else return done('invalid', [{ code: 'noTarget' }]);
    } else if (point) spec = { point: ground(point) };
    const plan = adapter.planTargets(s, a.id, def, spec, ctx, choice);
    const base = adapter.actionReasons(s, a.id, def.id, content, choice);
    let reasons = [...base, ...plan.reasons.filter((r) => !base.some((b) => b.code === r.code))];
    let from = a.pos;
    const target = t.type === 'creature' ? entity : undefined;
    if (
      target &&
      !picked.length &&
      reasons.length &&
      reasons.every((r) => ['tooFar', 'outOfRange', 'noLineOfSight'].includes(r.code))
    ) {
      const walk = adapter.approach(s, a.id, def, target.id, ctx, choice);
      if (walk) {
        from = walk.dest;
        reasons = showPath(walk);
        out.click.push(move(walk.dest));
      }
    }
    for (const { code } of reasons) {
      if (code === 'tooFar' || code === 'outOfRange')
        hover.warnings.push({ kind: 'outOfRange', text: { key: 'ui.warning.outOfRange', params: { m: range.long } } });
      if (code === 'noLineOfSight')
        hover.warnings.push({ kind: 'noLineOfSight', text: { key: 'ui.warning.noLineOfSight' } });
    }
    const attack =
      target && attackPreview(atPosition(s, a, from), { ...a, pos: from }, target, def, ctx, choice.itemId);
    const res = def.resolution;
    let factor = needed;
    if (attack && target) {
      const { cover, coverAc, elevation, long, chance, count } = attack;
      hover.hitChance = chance;
      hover.cover = cover;
      hover.highGround = elevation > 0;
      factor = chance * count * needed;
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
      if (long) {
        hover.modifiers.push({ label: { key: 'ui.mod.longRange' }, mode: 'disadvantage' });
        hover.warnings.push({ kind: 'longRange', text: { key: 'ui.warning.longRange' } });
      }
      for (const who of [a, target])
        for (const st of who.statuses) {
          const status = content.statuses[st.statusId];
          if (!status) continue;
          for (const m of status.modifiers ?? []) {
            if (
              (m.m !== 'rollBonus' && m.m !== 'rollMode') ||
              m.on.roll !== 'attack' ||
              m.on.side !== (who === a ? 'by' : 'against')
            )
              continue;
            const ref = { kind: 'status' as const, id: st.statusId, instanceId: st.id, on: who.id },
              label = { key: status.name };
            if (m.m === 'rollMode') hover.modifiers.push({ label, ref, mode: m.mode });
            else if (typeof m.value === 'object' && 'dice' in m.value)
              hover.modifiers.push({ label, ref, dice: m.value.dice });
          }
        }
    } else if (res.kind === 'save') {
      const dc = adapter.dcOf(s, a.id, res.dc, content),
        focus = entity && plan.targets.includes(entity.id) ? entity.id : plan.targets[0];
      const failChance = focus
        ? saveFailChance(s, focus, content, res.ability, dc)
        : 1 - successChance(0, dc, 'normal');
      hover.save = { ability: res.ability, dc, failChance };
      factor = failChance + (def.outcomes.onSaveSuccess === 'half' ? (1 - failChance) / 2 : 0);
    }
    const dmg = damageOf(s, content, a.id, def, target?.id, choice.slotLevel);
    if (dmg) hover.expectedDamage = { ...dmg, expected: dmg.avg * factor };
    hover.heal = healOf(s, content, a.id, def, choice.slotLevel);
    const kind = reasons.length ? 'invalid' : 'target';
    if (t.type === 'area') {
      out.aoe = {
        shape: t.shape,
        origin: plan.origin,
        dir: plan.dir,
        size: plan.size ?? toMeters(t.size),
        width: t.width ? toMeters(t.width) : undefined,
        valid: !reasons.length,
        affected: plan.targets,
      };
      for (const entity of plan.targets) out.highlights.push({ entity, kind: 'target' });
      const allies = plan.targets.filter((x) => s.entities[x]?.faction === a.faction);
      if (allies.length && def.tags.includes('harmful'))
        hover.warnings.push({ kind: 'friendlyFire', text: { key: 'ui.warning.friendlyFire' }, entities: allies });
    } else if (t.type === 'point') out.markers.push({ at: plan.origin, kind: reasons.length ? 'invalid' : 'jumpArc' });
    else if (entity) out.highlights.push({ entity: entity.id, kind });
    else if (prop) out.highlights.push({ prop: prop.id, kind });
    const verb = def.spell
      ? 'cast'
      : res.kind === 'attack' && res.attack === 'rangedWeapon'
        ? 'shoot'
        : def.tags.includes('attack')
          ? 'strike'
          : 'use';
    hover.preview.push({ key: `ui.preview.${verb}`, params: { action: actionName(content, def.id) } });
    remaining();
    if (!reasons.length && target && needed > picked.length + 1) out.addTarget = target.id;
    else out.click.push({ t: 'useAction', actor: a.id, ...choice, targets: spec });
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
    if (turn ? rel === 'self' : s.party.members.includes(entity.id)) {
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
    if (rel === 'enemy' && turn && entity.life.state !== 'dead') {
      const attacks = adapter
        .actionIds(s, actor, content)
        .map((id) => content.actions[id])
        .filter(
          (d): d is ActionDef =>
            !!d &&
            d.tags.includes('attack') &&
            !d.spell?.level &&
            adapter.actionReasons(s, actor.id, d.id, content).length === 0,
        );
      const action =
        attacks.find((d) => creatureDistance(actor, entity) <= adapter.actionRange(s, actor, d, content).long) ??
        attacks[0];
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
  let dest = pick.point ?? prop?.pos;
  let climb = false;
  if (prop && mode.kind === 'select' && prop.interact?.length) {
    const st = { ...prop.state, ...s.props[prop.id] };
    if (st.destroyed) return done('invalid', [{ code: 'propDestroyed' }]);
    out.highlights.push({ prop: prop.id, kind: 'interactable' });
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
  let path = adapter.planPath(s, actor.id, dest, ctx);
  if (!path && !climb) {
    const snapped = snapWalkableDest(s, actor, dest, ctx);
    if (snapped) {
      dest = snapped.dest;
      path = snapped.path;
    }
  }
  const reasons = path ? showPath(path) : [{ code: 'noPath' }];
  out.markers.push({ at: dest, kind: reasons.length ? 'invalid' : 'moveDest' });
  if (climb) hover.preview.push({ key: 'ui.preview.climb' });
  remaining();
  out.click.push(move(dest, !turn));
  return done(climb ? 'climb' : 'move', reasons);
}
