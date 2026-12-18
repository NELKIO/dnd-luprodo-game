/**
 * Разбор наведения (общий для контроллера ввода и `vm.hoverInfo`): что под курсором, что сделает клик,
 * какой оверлей рисовать (путь, шаблон AoE, подсветка) и строка-превью «Пройти 4,5 м → выстрелить → останется 1,5 м».
 */
import type { ActionDef, Command, Creature, EntityId, GameState, Reason, TargetSpec, Vec3 } from '@luprodo/rules';
import { coverBetween, groundHeightAt, HIGH_GROUND_MIN_DELTA, heightDelta, queries, toMeters } from '@luprodo/rules';
import type {
  ActionChoice,
  AoeOverlay,
  ContainerRef,
  CursorKind,
  HoverInfoVM,
  HoverModifierVM,
  InputMode,
  OverlayState,
  PickResult,
  UiText,
} from '../types';
import { actionName, damageOf, healOf, meleeOrRanged, nameOf, propName, saveFailChance, successChance } from './common';
import {
  actionRange,
  actionReasons,
  approach,
  attackKindOf,
  BODY_SLACK,
  COVER_AC,
  dcOf,
  dist,
  EPS,
  hasItemDef,
  type MockCtx,
  type PathPlan,
  planPath,
  planTargets,
  REACH_M,
  weaponOf,
} from './engine';

export interface Analysis {
  hover: HoverInfoVM | null;
  cursor: CursorKind;
  path?: OverlayState['path'];
  aoe?: AoeOverlay;
  highlights: OverlayState['highlights'];
  markers: OverlayState['markers'];
  rangeRings: OverlayState['rangeRings'];
  /** Что сделает левый клик: команды по порядку (подойти → действие). */
  click: Command[];
  /** Многоцелевое действие: клик добавляет цель, а не исполняет. */
  addTarget?: EntityId;
  /** Клик по своему персонажу — выбрать его. */
  select?: EntityId;
  /** Клик по открытому контейнеру — окно лута. */
  loot?: ContainerRef;
}

export interface AnalyzeInput {
  s: GameState;
  ctx: MockCtx;
  mode: InputMode;
  actor?: EntityId;
  pick?: PickResult;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const glossary = (id: string): UiText => ({ key: `rules.glossary.${id}.name` });
/** Дистанция взаимодействия ядра (`interact`), м; подходим чуть ближе. */
const INTERACT_M = 2.5;
const TALK_M = 4;

function relation(actor: Creature | undefined, c: Creature): 'ally' | 'enemy' | 'neutral' {
  if (c.faction === 'neutral') return 'neutral';
  return !actor || actor.faction === c.faction ? 'ally' : 'enemy';
}

/** Точки, где путь выходит из досягаемости врага (провоцирует атаку). */
function opportunityPoints(s: GameState, actor: Creature, points: Vec3[]): { at: Vec3[]; who: EntityId[] } {
  const at: Vec3[] = [];
  const who: EntityId[] = [];
  if (s.mode !== 'combat' || actor.statuses.some((x) => x.statusId === 'disengaged')) return { at, who };
  const enemies = Object.values(s.entities).filter(
    (e) => e.life.state === 'alive' && e.faction !== 'neutral' && e.faction !== actor.faction,
  );
  const reach = REACH_M + BODY_SLACK;
  for (const e of enemies) {
    let prev = points[0];
    for (let i = 1; i < points.length && prev; i++) {
      const a = points[i - 1] as Vec3;
      const b = points[i] as Vec3;
      const len = dist(a, b);
      for (let k = 0.25; k <= len + EPS; k += 0.25) {
        const f = len > 0 ? Math.min(1, k / len) : 1;
        const q = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
        if (dist(prev, e.pos) <= reach && dist(q, e.pos) > reach) {
          at.push(prev);
          if (!who.includes(e.id)) who.push(e.id);
        }
        prev = q;
      }
    }
  }
  return { at, who };
}

/** Ближайшая точка пути, откуда до `target` не дальше `within` (взаимодействие, разговор). */
function walkUpTo(
  s: GameState,
  ctx: MockCtx,
  actor: Creature,
  target: Vec3,
  within: number,
): (PathPlan & { dest: Vec3 }) | null {
  if (dist(actor.pos, target) <= within && Math.abs(actor.pos.y - target.y) <= 1) return null;
  const full = planPath(s, actor.id, target, ctx.map);
  const pts = full?.points ?? [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1] as Vec3;
    const b = pts[i] as Vec3;
    const len = dist(a, b);
    for (let k = 0; k <= len; k += 0.25) {
      const f = len > 0 ? k / len : 1;
      const x = Math.floor((a.x + (b.x - a.x) * f) / 0.5) * 0.5 + 0.25;
      const z = Math.floor((a.z + (b.z - a.z) * f) / 0.5) * 0.5 + 0.25;
      const q = { x, y: groundHeightAt(ctx.map, x, z), z };
      if (dist(q, target) > within || Math.abs(q.y - target.y) > 1) continue;
      const plan = planPath(s, actor.id, q, ctx.map);
      if (plan) return { ...plan, dest: q };
    }
  }
  return null;
}

export function analyze(inp: AnalyzeInput): Analysis {
  const { s, ctx, mode, pick } = inp;
  const content = ctx.content;
  const actor = inp.actor ? s.entities[inp.actor] : undefined;
  const turn = s.combat?.turn;
  const inCombat = s.mode === 'combat';
  const myTurn = !inCombat || (!!actor && turn?.actorId === actor.id);
  const budget = inCombat ? (myTurn ? (turn?.movementLeft ?? 0) : 0) : Number.POSITIVE_INFINITY;
  const out: Analysis = { hover: null, cursor: 'default', highlights: [], markers: [], rangeRings: [], click: [] };
  if (mode.kind === 'dialogue' || s.mode === 'dialogue' || s.mode === 'ended') return out;
  if (actor && inCombat && myTurn && actor.life.state === 'alive')
    out.rangeRings.push({ center: { ...actor.pos }, radius: budget, kind: 'move' });
  if (!pick || (!pick.entity && !pick.prop && !pick.point)) return out;

  const entity = pick.entity ? s.entities[pick.entity] : undefined;
  const prop = pick.prop ? ctx.map.def.props.find((p) => p.id === pick.prop) : undefined;
  const hover: HoverInfoVM = {
    ...(actor ? { actor: actor.id } : {}),
    mode: mode.kind,
    target: { ...pick },
    ...(entity
      ? { title: nameOf(s, entity.id), targetHp: { current: entity.hp.current, max: entity.hp.max } }
      : prop
        ? { title: propName(ctx.map, prop.id) }
        : {}),
    cover: 'none',
    highGround: false,
    modifiers: [],
    warnings: [],
    reasons: [],
    valid: true,
    preview: [],
    cursor: 'default',
  };
  out.hover = hover;
  const done = (cursor: CursorKind): Analysis => {
    out.cursor = cursor;
    hover.cursor = cursor;
    hover.valid = hover.reasons.length === 0 && hover.valid;
    return out;
  };
  const fail = (reasons: Reason[], cursor: CursorKind = 'invalid'): Analysis => {
    hover.reasons.push(...reasons);
    hover.valid = false;
    out.click = [];
    return done(cursor);
  };

  const showPath = (plan: PathPlan, reachable: boolean) => {
    const oa = actor ? opportunityPoints(s, actor, plan.points) : { at: [], who: [] };
    const ratio = plan.length > 0 ? plan.cost / plan.length : 1;
    let acc = 0;
    let upTo = 0;
    for (let i = 1; i < plan.points.length; i++) {
      acc += Math.hypot(
        ...(['x', 'y', 'z'] as const).map((k) => (plan.points[i] as Vec3)[k] - (plan.points[i - 1] as Vec3)[k]),
      );
      if (acc * ratio <= budget + EPS) upTo = i;
    }
    if (reachable) upTo = plan.points.length - 1;
    out.path = { points: plan.points.map((p) => ({ ...p })), reachableUpTo: upTo, total: plan.length, warnOA: oa.at };
    const remaining = inCombat ? budget - plan.cost : actor ? queries.speed(s, actor.id, content) : 0;
    hover.path = { length: plan.length, cost: plan.cost, remaining, reachable };
    if (!reachable) {
      hover.warnings.push({
        kind: 'notEnoughMovement',
        text: { key: 'ui.warning.notEnoughMovement', params: { need: round1(plan.cost), left: round1(budget) } },
      });
    }
    if (oa.who.length > 0) {
      hover.warnings.push({
        kind: 'opportunityAttack',
        text: { key: 'ui.warning.opportunityAttack' },
        entities: oa.who,
        at: oa.at,
      });
    }
  };
  const walkText = (plan: PathPlan): UiText => ({ key: 'ui.preview.walk', params: { m: round1(plan.length) } });
  const remainingText = (plan: PathPlan): UiText[] =>
    inCombat ? [{ key: 'ui.preview.remaining', params: { m: round1(Math.max(0, budget - plan.cost)) } }] : [];

  // ─── Таргетинг действия ────────────────────────────────────────────────────

  const targeting = (a: Creature, choice: ActionChoice, picked: EntityId[], needed: number): Analysis => {
    const def: ActionDef | undefined = content.actions[choice.action];
    if (!def) return fail([{ code: 'unknownAction', params: { action: choice.action } }]);
    hover.action = { choice: { ...choice }, name: actionName(content, def.id) };
    const t = def.targeting;
    const range = actionRange(s, a, def, content);
    if (t.type === 'creature' || t.type === 'point' || (t.type === 'area' && t.origin === 'point')) {
      out.rangeRings.push({ center: { ...a.pos }, radius: range.long, kind: 'action' });
    }
    for (const id of picked) out.highlights.push({ entity: id, kind: 'target' });
    const base = actionReasons(s, a.id, def.id, content, choice.slotLevel);
    if (inCombat && !myTurn) return fail([{ code: 'notYourTurn' }], 'busy');

    let spec: TargetSpec;
    const point = pick.point ?? entity?.pos ?? (prop ? prop.pos : undefined);
    if (t.type === 'creature') {
      if (!entity) return fail([{ code: 'noTarget' }]);
      spec = { entities: [...picked, entity.id] };
    } else if (t.type === 'self') spec = {};
    else {
      if (!point) return fail([{ code: 'noTarget' }]);
      spec = { point: { x: point.x, y: groundHeightAt(ctx.map, point.x, point.z), z: point.z } };
    }
    const plan = planTargets(s, a.id, def, spec, ctx);
    const reasons = [...base, ...plan.reasons];
    let from = a.pos;
    let walk: (PathPlan & { dest: Vec3 }) | null = null;
    const farOnly =
      plan.reasons.length > 0 && plan.reasons.every((r) => r.code === 'outOfRange' || r.code === 'noLineOfSight');
    if (t.type === 'creature' && entity && farOnly && picked.length === 0 && base.length === 0) {
      walk = approach(s, a.id, def, entity.id, ctx);
      if (walk) {
        const reachable = walk.cost <= budget + EPS;
        showPath(walk, reachable);
        from = walk.dest;
        reasons.length = 0;
        if (!reachable)
          reasons.push({ code: 'notEnoughMovement', params: { need: round1(walk.cost), left: round1(budget) } });
      }
    }
    for (const r of plan.reasons) {
      if (walk) break;
      if (r.code === 'outOfRange')
        hover.warnings.push({ kind: 'outOfRange', text: { key: 'ui.warning.outOfRange', params: { m: range.long } } });
      if (r.code === 'noLineOfSight')
        hover.warnings.push({ kind: 'noLineOfSight', text: { key: 'ui.warning.noLineOfSight' } });
    }

    // Атака: шанс, укрытие, высота, дальняя дистанция.
    const res = def.resolution;
    const target = t.type === 'creature' ? entity : undefined;
    let chance = 1;
    if (target && (res.kind === 'attack' || def.id === 'multiattack')) {
      const kind = attackKindOf(def) ?? meleeOrRanged(s, { ...a, pos: from }, target.id, content);
      const cover = coverBetween(ctx.map, from, target.pos);
      const high = s.houseRules.highGroundAdvantage && heightDelta(from, target.pos) >= HIGH_GROUND_MIN_DELTA;
      const ranged = kind === 'rangedWeapon' || kind === 'rangedSpell';
      const long = ranged && def.id === 'rangedAttack' && dist(from, target.pos) > range.normal + EPS;
      const coverAc = cover === 'full' ? 0 : COVER_AC[cover];
      chance = queries.hitChance(
        s,
        a.id,
        target.id,
        content,
        { kind },
        {
          ac: queries.ac(s, target.id, content) + coverAc,
          ...(high ? { advantage: true } : {}),
          ...(long ? { disadvantage: true } : {}),
        },
      );
      hover.hitChance = chance;
      hover.cover = cover;
      hover.highGround = high;
      const mods: HoverModifierVM[] = hover.modifiers;
      if (cover !== 'none' && cover !== 'full')
        mods.push({ label: glossary(`cover.${cover}`), ref: { kind: 'rule', id: `cover.${cover}` }, value: coverAc });
      if (high)
        mods.push({ label: glossary('highGround'), ref: { kind: 'rule', id: 'highGround' }, mode: 'advantage' });
      if (long) {
        mods.push({ label: { key: 'ui.mod.longRange' }, mode: 'disadvantage' });
        hover.warnings.push({ kind: 'longRange', text: { key: 'ui.warning.longRange' } });
      }
      for (const st of a.statuses) {
        for (const m of content.statuses[st.statusId]?.modifiers ?? []) {
          if ((m.m !== 'rollMode' && m.m !== 'rollBonus') || m.on.roll !== 'attack' || m.on.side !== 'by') continue;
          const label = { key: content.statuses[st.statusId]?.name ?? st.statusId };
          const ref = { kind: 'status' as const, id: st.statusId, instanceId: st.id, on: a.id };
          if (m.m === 'rollMode') mods.push({ label, ref, mode: m.mode });
          else if (typeof m.value === 'object' && 'dice' in m.value) mods.push({ label, ref, dice: m.value.dice });
        }
      }
      for (const st of target.statuses) {
        for (const m of content.statuses[st.statusId]?.modifiers ?? []) {
          if (m.m === 'rollMode' && m.on.roll === 'attack' && 'side' in m.on && m.on.side === 'against') {
            mods.push({
              label: { key: content.statuses[st.statusId]?.name ?? st.statusId },
              ref: { kind: 'status', id: st.statusId, instanceId: st.id, on: target.id },
              mode: m.mode,
            });
          }
        }
      }
      const dmg = damageOf(s, content, a.id, def, target.id, choice.slotLevel);
      if (dmg) hover.expectedDamage = { ...dmg, expected: dmg.avg * chance * (def.id === 'multiattack' ? 2 : 1) };
    } else if (res.kind === 'save') {
      const dc = dcOf(s, a.id, res.dc, content);
      const focus = entity && plan.targets.includes(entity.id) ? entity.id : plan.targets[0];
      const failP = focus ? saveFailChance(s, focus, content, res.ability, dc) : 1 - successChance(0, dc, 'normal');
      hover.save = { ability: res.ability, dc, failChance: failP };
      const dmg = damageOf(s, content, a.id, def, focus, choice.slotLevel);
      if (dmg)
        hover.expectedDamage = {
          ...dmg,
          expected: dmg.avg * (failP + (def.outcomes.onSaveSuccess === 'half' ? (1 - failP) / 2 : 0)),
        };
    } else {
      const dmg = damageOf(s, content, a.id, def, target?.id, choice.slotLevel);
      if (dmg) hover.expectedDamage = { ...dmg, expected: dmg.avg * Math.max(1, needed) };
    }
    const heal = healOf(s, content, a.id, def, choice.slotLevel);
    if (heal) hover.heal = heal;

    // Оверлей.
    if (t.type === 'area') {
      const allies = plan.targets.filter((id) => s.entities[id]?.faction === a.faction);
      out.aoe = {
        shape: t.shape,
        origin: { ...plan.origin },
        ...(plan.dir ? { dir: { ...plan.dir } } : {}),
        size: plan.size ?? toMeters(t.size),
        ...(t.width ? { width: toMeters(t.width) } : {}),
        valid: reasons.length === 0,
        affected: [...plan.targets],
      };
      for (const id of plan.targets) out.highlights.push({ entity: id, kind: 'target' });
      if (allies.length > 0)
        hover.warnings.push({ kind: 'friendlyFire', text: { key: 'ui.warning.friendlyFire' }, entities: allies });
    } else if (t.type === 'point' && spec.point) {
      out.markers.push({ at: { ...plan.origin }, kind: reasons.length === 0 ? 'jumpArc' : 'invalid' });
    } else if (entity) {
      out.highlights.push({ entity: entity.id, kind: reasons.length === 0 ? 'target' : 'invalid' });
    }

    const weapon =
      res.kind === 'attack' && (res.attack === 'rangedWeapon' || res.attack === 'meleeWeapon')
        ? weaponOf(s, a, res.attack, content)
        : undefined;
    const verb = def.spell
      ? 'cast'
      : res.kind === 'attack' || def.id === 'multiattack'
        ? weapon?.weapon?.range === 'ranged'
          ? 'shoot'
          : 'strike'
        : 'use';
    hover.preview = [
      ...(walk ? [walkText(walk)] : []),
      { key: `ui.preview.${verb}`, params: { action: actionName(content, def.id) } },
      ...(walk ? remainingText(walk) : []),
    ];
    hover.reasons.push(...reasons);
    if (reasons.length > 0) return fail([], 'invalid');
    if (t.type === 'creature' && entity && needed > picked.length + 1) {
      out.addTarget = entity.id;
      return done(def.spell ? 'cast' : 'attack');
    }
    out.click = [
      ...(walk ? [{ t: 'moveTo' as const, actor: a.id, dest: walk.dest }] : []),
      {
        t: 'useAction',
        actor: a.id,
        action: def.id,
        targets: spec,
        ...(choice.variant ? { variant: choice.variant } : {}),
        ...(choice.slotLevel ? { slotLevel: choice.slotLevel } : {}),
        ...(choice.itemId ? { itemId: choice.itemId } : {}),
      },
    ];
    return done(def.spell ? 'cast' : res.kind === 'attack' || def.tags.includes('harmful') ? 'attack' : 'use');
  };

  if (mode.kind === 'targeting') {
    const a = s.entities[mode.actor];
    if (!a) return fail([{ code: 'noActor' }]);
    return targeting(a, mode.choice, mode.picked, mode.needed);
  }

  // ─── Выбор/движение ────────────────────────────────────────────────────────

  if (!actor) return done('default');
  if (entity) out.highlights.push({ entity: entity.id, kind: relation(actor, entity) });
  if (inCombat && !myTurn) return fail([{ code: 'notYourTurn' }], 'busy');

  if (entity && mode.kind === 'select') {
    const rel = relation(actor, entity);
    if (rel === 'ally' && s.party.members.includes(entity.id)) {
      out.select = entity.id;
      return done('default');
    }
    if (rel === 'enemy' && entity.life.state !== 'dead' && inCombat) {
      const far = dist(actor.pos, entity.pos) > REACH_M + BODY_SLACK;
      const ids = actor.actions;
      const action =
        far && ids.includes('rangedAttack') && weaponOf(s, actor, 'rangedWeapon', content)
          ? 'rangedAttack'
          : ids.includes('multiattack')
            ? 'multiattack'
            : ids.includes('meleeAttack')
              ? 'meleeAttack'
              : ids.find((id) => content.actions[id]?.tags.includes('attack'));
      if (action) return targeting(actor, { action }, [], 1);
    }
    if (rel === 'neutral' && s.mode === 'exploration') {
      const walk = walkUpTo(s, ctx, actor, entity.pos, TALK_M - 1.5);
      if (walk) showPath(walk, true);
      hover.preview = [
        ...(walk ? [walkText(walk)] : []),
        { key: 'ui.preview.talk', params: { who: nameOf(s, entity.id) } },
      ];
      out.click = [
        ...(walk ? [{ t: 'moveTo' as const, actor: actor.id, dest: walk.dest }] : []),
        { t: 'interact', actor: actor.id, target: { entity: entity.id }, verb: 'talk' },
      ];
      return done('talk');
    }
    return done('default');
  }

  if (prop && mode.kind === 'select') {
    const st = { ...prop.state, ...s.props[prop.id] };
    const kinds = prop.interact ?? [];
    if (kinds.length > 0) out.highlights.push({ prop: prop.id, kind: 'interactable' });
    if (kinds.includes('climb')) {
      const link = (ctx.map.def.climbLinks ?? [])
        .filter((l) => l.kind === 'ladder')
        .sort((x, y) => dist(x.from, prop.pos) - dist(y.from, prop.pos))[0];
      if (link) {
        const down = actor.pos.y > (link.from.y + link.to.y) / 2;
        const dest = down ? link.from : link.to;
        const plan = planPath(s, actor.id, dest, ctx.map);
        if (!plan) return fail([{ code: 'noPath' }]);
        const reachable = plan.cost <= budget + EPS;
        showPath(plan, reachable);
        hover.preview = [walkText(plan), { key: 'ui.preview.climb' }, ...remainingText(plan)];
        if (!reachable) return fail([{ code: 'notEnoughMovement' }]);
        out.click = [{ t: 'moveTo', actor: actor.id, dest: { ...dest } }];
        return done('climb');
      }
    }
    if (kinds.includes('open') || kinds.includes('loot') || kinds.includes('pickLock')) {
      if (inCombat) return fail([{ code: 'busy' }]);
      if (st.open && !st.locked) {
        out.loot = { prop: prop.id };
        hover.preview = [{ key: 'ui.preview.loot' }];
        return done('loot');
      }
      const hasKey = actor.inventory.some((id) =>
        content.items[s.items[id]?.defId ?? '']?.key?.props.includes(prop.id),
      );
      const verb = !st.locked || hasKey ? 'open' : hasItemDef(s, actor, 'thievesTools') ? 'pickLock' : undefined;
      if (!verb) return fail([{ code: 'locked' }]);
      const walk = walkUpTo(s, ctx, actor, prop.pos, INTERACT_M - 0.5);
      if (walk) showPath(walk, true);
      if (verb === 'pickLock') {
        const bonus = queries.checkBonus(s, actor.id, content, 'dex', 'sleightOfHand');
        hover.preview = [
          ...(walk ? [walkText(walk)] : []),
          {
            key: 'ui.preview.pickLock',
            params: {
              dc: prop.lockDc ?? 10,
              chance: Math.round(successChance(bonus, prop.lockDc ?? 10, 'normal') * 100),
            },
          },
        ];
      } else hover.preview = [...(walk ? [walkText(walk)] : []), { key: 'ui.preview.open' }];
      out.click = [
        ...(walk ? [{ t: 'moveTo' as const, actor: actor.id, dest: walk.dest }] : []),
        { t: 'interact', actor: actor.id, target: { prop: prop.id }, verb },
      ];
      return done(verb);
    }
  }

  // Движение к точке (или к объекту/существу без своего действия).
  const at = pick.point ?? (entity ? undefined : prop?.pos);
  if (!at) return done('default');
  const dest = { x: at.x, y: groundHeightAt(ctx.map, at.x, at.z), z: at.z };
  const plan = planPath(s, actor.id, dest, ctx.map);
  if (!plan) {
    out.markers.push({ at: dest, kind: 'invalid' });
    return fail([{ code: 'noPath' }]);
  }
  const reachable = plan.cost <= budget + EPS;
  showPath(plan, reachable);
  out.markers.push({
    at: { ...(plan.points[plan.points.length - 1] ?? dest) },
    kind: reachable ? 'moveDest' : 'invalid',
  });
  hover.preview = [walkText(plan), ...remainingText(plan)];
  if (!reachable)
    return fail([{ code: 'notEnoughMovement', params: { need: round1(plan.cost), left: round1(budget) } }]);
  out.click = [{ t: 'moveTo', actor: actor.id, dest }];
  return done('move');
}
