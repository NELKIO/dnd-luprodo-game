/**
 * Детерминированный построитель всех 7 контрольных точек среза (`start`, `dialogue`, `roll`, `combat`, `aoe`,
 * `inventory`, `end`) поверх реального ядра `@luprodo/rules` (`createInitialState` + `applyCommand`).
 */
import type {
  Command,
  CompiledMap,
  ContentBundle,
  Creature,
  Draft,
  EntityId,
  EquipSlot,
  GameEvent,
  GameState,
  HouseRules,
  Vec3,
} from '@luprodo/rules';
import {
  applyStoryEffects,
  BASE_REACH,
  checkCombatEnd,
  createInitialState,
  flatDistance,
  footprintRadius,
  groundHeightAt,
  leavingReachProvokes,
  mapView,
  relationOf,
  toMeters,
  validateAction,
} from '@luprodo/rules';
import { applyWithAiReactions, chooseAiCommand, chooseAiReaction } from '../ai/brain';
import { actionIds, approachPoint, areaTargets, atPosition, EPS, planPath, ring } from '../rulesAdapter';
import type { CheckpointId, CheckpointUi, RecordedFixture } from '../types';

export interface BuiltCheckpoint {
  cp: CheckpointId;
  seed: string;
  state: GameState;
  log: GameEvent[];
  input?: RecordedFixture['input'];
  ui?: CheckpointUi;
  script?: { cmd: Command }[];
}

export interface BuildCheckpointOptions {
  seed: string;
  content: ContentBundle;
  map: CompiledMap;
  scenarioId?: string;
  houseRules?: Partial<HouseRules>;
}

interface Runner {
  state: GameState;
  log: GameEvent[];
  readonly content: ContentBundle;
  readonly map: CompiledMap;
  run(cmd: Command): GameEvent[];
  tryRun(cmd: Command): boolean;
  resolveReactions(): void;
  clone(): Runner;
}

function createRunner(state: GameState, log: GameEvent[], content: ContentBundle, map: CompiledMap): Runner {
  const runner: Runner = {
    state,
    log,
    content,
    map,
    run(cmd) {
      const r = applyWithAiReactions(runner.state, cmd, content, map);
      if (!r.ok) {
        throw new Error(`checkpoint.cmdFailed(${cmd.t}): ${JSON.stringify(r.reasons)}`);
      }
      runner.state = r.state;
      runner.log.push(...r.events);
      return r.events;
    },
    tryRun(cmd) {
      const r = applyWithAiReactions(runner.state, cmd, content, map);
      if (!r.ok) return false;
      runner.state = r.state;
      runner.log.push(...r.events);
      return true;
    },
    resolveReactions() {
      let guard = 0;
      while (runner.state.pendingReaction && guard++ < 16) {
        const cmd = chooseAiReaction(runner.state, content, map, { anyController: true });
        if (!cmd) break;
        if (!runner.tryRun(cmd)) {
          runner.run({ t: 'reaction', promptId: runner.state.pendingReaction.id, accept: false });
        }
      }
    },
    clone() {
      return createRunner(structuredClone(runner.state), structuredClone(runner.log), content, map);
    },
  };
  return runner;
}

/** Продвигает бой на один ход активного существа с помощью тактического ИИ. */
function playOneTurn(r: Runner): void {
  r.resolveReactions();
  const actorId = r.state.combat?.turn.actorId;
  if (!actorId || r.state.mode !== 'combat') return;
  for (let step = 0; step < 12; step++) {
    r.resolveReactions();
    if (r.state.mode !== 'combat' || r.state.combat?.turn.actorId !== actorId) return;
    const cmd = chooseAiCommand(r.state, actorId, r.content, r.map);
    if (!r.tryRun(cmd)) {
      r.tryRun({ t: 'endTurn', actor: actorId });
      return;
    }
    if (cmd.t === 'endTurn') return;
  }
  r.resolveReactions();
  if (r.state.mode === 'combat' && r.state.combat?.turn.actorId === actorId) {
    r.tryRun({ t: 'endTurn', actor: actorId });
  }
}

/** Записывает 2–3 гарантированно валидные команды текущего хода игрока для `__luprodo.playScript`. */
function buildTurnScript(r: Runner, actorId: EntityId): { cmd: Command }[] {
  const probe = r.clone();
  const steps: { cmd: Command }[] = [];
  for (let i = 0; i < 4; i++) {
    if (probe.state.pendingReaction) break;
    if (probe.state.mode !== 'combat' || probe.state.combat?.turn.actorId !== actorId) break;
    const cmd = chooseAiCommand(probe.state, actorId, probe.content, probe.map);
    if (!probe.tryRun(cmd)) break;
    steps.push({ cmd });
    if (cmd.t === 'endTurn') break;
  }
  if (
    steps.length < 2 &&
    probe.state.mode === 'combat' &&
    probe.state.combat?.turn.actorId === actorId &&
    !probe.state.pendingReaction
  ) {
    const endCmd: Command = { t: 'endTurn', actor: actorId };
    if (probe.tryRun(endCmd)) steps.push({ cmd: endCmd });
  }
  return steps;
}

/** Лучшая точка прицеливания для конуса `burningHands` из позиции `pos` с >= 2 врагами. */
function findBestConePoint(
  state: GameState,
  caster: Creature,
  pos: Vec3,
  content: ContentBundle,
  map: CompiledMap,
): { point: Vec3; hostilesHit: number; alliesHit: number } | null {
  const def = content.actions.burningHands;
  if (def?.targeting.type !== 'area') return null;
  const view = mapView(map, state);
  const simS = atPosition(state, caster, pos);
  const simCaster = simS.entities[caster.id] as Creature;
  const size = toMeters(def.targeting.size);
  const hostiles = Object.values(simS.entities).filter(
    (e) => e.life.state === 'alive' && !e.fled && relationOf(simCaster, e) === 'enemy',
  );
  const near = hostiles.filter((e) => flatDistance(pos, e.pos) <= size + 1.5);
  if (near.length < 2) return null;

  const candidates: Vec3[] = [];
  for (const e of near) candidates.push(e.pos);
  for (let i = 0; i < near.length; i++) {
    const a = near[i] as Creature;
    for (let j = i + 1; j < near.length; j++) {
      const b = near[j] as Creature;
      candidates.push({ x: (a.pos.x + b.pos.x) / 2, y: a.pos.y, z: (a.pos.z + b.pos.z) / 2 });
    }
  }
  const angles = [-0.75, -0.5, -0.35, -0.2, 0.2, 0.35, 0.5, 0.75];
  for (const e of near) {
    const dx = e.pos.x - pos.x;
    const dz = e.pos.z - pos.z;
    for (const a of angles) {
      const cs = Math.cos(a);
      const sn = Math.sin(a);
      candidates.push({ x: pos.x + (dx * cs - dz * sn), y: e.pos.y, z: pos.z + (dx * sn + dz * cs) });
    }
  }

  let best: { point: Vec3; hostilesHit: number; alliesHit: number; score: number } | null = null;
  for (const raw of candidates) {
    const point = { x: raw.x, y: groundHeightAt(view, raw.x, raw.z), z: raw.z };
    const area = areaTargets(simS, simCaster, def.targeting, { point }, { content, map: view });
    if (!area) continue;
    let hostilesHit = 0;
    let alliesHit = 0;
    for (const tid of area.targets) {
      const target = simS.entities[tid];
      if (!target || target.life.state === 'dead') continue;
      const rel = relationOf(simCaster, target);
      if (rel === 'enemy') hostilesHit++;
      else if (rel === 'ally' || rel === 'self') alliesHit++;
    }
    if (hostilesHit < 2) continue;
    if (!validateAction(simS, caster.id, def.id, { point }, {}, content, view).ok) continue;
    const score = hostilesHit * 20 - alliesHit * 50;
    if (!best || score > best.score) best = { point, hostilesHit, alliesHit, score };
  }
  return best ? { point: best.point, hostilesHit: best.hostilesHit, alliesHit: best.alliesHit } : null;
}

/** Ищет легальный шаг кастера в пределах `movementLeft`, из которого `burningHands` накрывает >= 2 врагов. */
function setupBurningHands(r: Runner, casterId: EntityId): Vec3 | null {
  const caster = r.state.entities[casterId];
  const turn = r.state.combat?.turn;
  if (!caster || !turn || turn.actorId !== casterId) return null;

  const direct = findBestConePoint(r.state, caster, caster.pos, r.content, r.map);
  if (direct && direct.alliesHit === 0) return direct.point;

  const view = mapView(r.map, r.state);
  const ctx = { content: r.content, map: view };
  const hostiles = Object.values(r.state.entities).filter(
    (e) =>
      e.life.state === 'alive' &&
      !e.fled &&
      relationOf(caster, e) === 'enemy' &&
      Math.abs(e.pos.y - caster.pos.y) < 1.5,
  );
  if (hostiles.length < 2) return direct?.point ?? null;

  // Находим ближайшие пары врагов на одном уровне с кастером.
  const pairs: { mid: Vec3; spread: number; dist: number }[] = [];
  for (let i = 0; i < hostiles.length; i++) {
    const a = hostiles[i] as Creature;
    for (let j = i + 1; j < hostiles.length; j++) {
      const b = hostiles[j] as Creature;
      const spread = flatDistance(a.pos, b.pos);
      if (spread > 5.0) continue;
      const mid = { x: (a.pos.x + b.pos.x) / 2, y: a.pos.y, z: (a.pos.z + b.pos.z) / 2 };
      pairs.push({ mid, spread, dist: flatDistance(caster.pos, mid) });
    }
  }
  pairs.sort((a, b) => a.dist - b.dist);

  const moves: { dest: Vec3; point: Vec3; score: number }[] = [];
  for (const pair of pairs.slice(0, 3)) {
    for (const rad of [2.4, 3.2, 1.8, 3.8]) {
      const pts = [
        {
          x: pair.mid.x + ((caster.pos.x - pair.mid.x) / Math.max(0.1, pair.dist)) * rad,
          y: pair.mid.y,
          z: pair.mid.z + ((caster.pos.z - pair.mid.z) / Math.max(0.1, pair.dist)) * rad,
        },
        ...ring(pair.mid, rad),
      ];
      for (const raw of pts) {
        const destCand = { x: raw.x, y: groundHeightAt(view, raw.x, raw.z), z: raw.z };
        const plan = planPath(r.state, casterId, destCand, ctx);
        if (!plan || plan.cost > turn.movementLeft + EPS) continue;
        const dest = plan.points.at(-1);
        if (!dest) continue;
        const cone = findBestConePoint(r.state, caster, dest, r.content, r.map);
        if (!cone) continue;
        const oa = leavingReachProvokes(r.state, casterId, plan.points, r.content, view).length;
        const score = cone.hostilesHit * 25 - cone.alliesHit * 60 - oa * 60 - plan.cost * 0.5;
        moves.push({ dest, point: cone.point, score });
      }
      if (moves.some((m) => m.score >= 45)) break;
    }
    if (moves.some((m) => m.score >= 45)) break;
  }

  moves.sort((a, b) => b.score - a.score);
  for (const cand of moves.slice(0, 6)) {
    const probe = r.clone();
    if (!probe.tryRun({ t: 'moveTo', actor: casterId, dest: cand.dest })) continue;
    probe.resolveReactions();
    const updated = probe.state.entities[casterId];
    if (updated?.life.state !== 'alive') continue;
    const verified = findBestConePoint(probe.state, updated, updated.pos, probe.content, probe.map);
    if (!verified) continue;
    r.state = probe.state;
    r.log = probe.log;
    return verified.point;
  }
  return direct?.point ?? null;
}

/** Сближает кастера с ближайшей группой врагов (не тратя ячейки), если `burningHands` пока не достаёт. */
function approachHostilesForAoe(r: Runner, casterId: EntityId): void {
  const caster = r.state.entities[casterId];
  const turn = r.state.combat?.turn;
  if (!caster || !turn || turn.actorId !== casterId) return;
  const hostiles = Object.values(r.state.entities).filter(
    (e) =>
      e.life.state === 'alive' &&
      !e.fled &&
      relationOf(caster, e) === 'enemy' &&
      Math.abs(e.pos.y - caster.pos.y) < 1.5,
  );
  if (hostiles.length === 0) return;
  let targetPos = hostiles[0]?.pos as Vec3;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < hostiles.length; i++) {
    const a = hostiles[i] as Creature;
    for (let j = i + 1; j < hostiles.length; j++) {
      const b = hostiles[j] as Creature;
      if (flatDistance(a.pos, b.pos) > 5.0) continue;
      const mid = { x: (a.pos.x + b.pos.x) / 2, y: a.pos.y, z: (a.pos.z + b.pos.z) / 2 };
      const d = flatDistance(caster.pos, mid);
      if (d < bestDist) {
        bestDist = d;
        targetPos = mid;
      }
    }
  }
  if (!Number.isFinite(bestDist)) {
    hostiles.sort((a, b) => flatDistance(caster.pos, a.pos) - flatDistance(caster.pos, b.pos));
    targetPos = hostiles[0]?.pos as Vec3;
  }
  const view = mapView(r.map, r.state);
  const ctx = { content: r.content, map: view };
  const tryStep = () => {
    const cur = r.state.entities[casterId];
    const t = r.state.combat?.turn;
    if (!cur || !t || t.actorId !== casterId || t.movementLeft < 0.8) return false;
    const dist = flatDistance(cur.pos, targetPos);
    if (dist <= 3.0) return false;
    const step = Math.min(t.movementLeft - 0.3, Math.max(0.5, dist - 2.5));
    for (const frac of [1, 0.8, 0.6, 0.4]) {
      const len = step * frac;
      if (len < 0.5) continue;
      const raw = {
        x: cur.pos.x + ((targetPos.x - cur.pos.x) / dist) * len,
        y: cur.pos.y,
        z: cur.pos.z + ((targetPos.z - cur.pos.z) / dist) * len,
      };
      const cand = { x: raw.x, y: groundHeightAt(view, raw.x, raw.z), z: raw.z };
      const plan = planPath(r.state, casterId, cand, ctx);
      if (!plan || plan.cost > t.movementLeft + EPS) continue;
      const dest = plan.points.at(-1);
      if (dest && r.tryRun({ t: 'moveTo', actor: casterId, dest })) {
        r.resolveReactions();
        return true;
      }
    }
    return false;
  };
  tryStep();
  if (r.state.mode === 'combat' && r.state.combat?.turn.actorId === casterId) {
    const cur = r.state.entities[casterId];
    if (
      cur &&
      flatDistance(cur.pos, targetPos) > 4.5 &&
      r.tryRun({ t: 'useAction', actor: casterId, action: 'dash', targets: {} })
    ) {
      r.resolveReactions();
      tryStep();
    }
  }
  if (r.state.mode === 'combat' && r.state.combat?.turn.actorId === casterId) {
    r.tryRun({ t: 'endTurn', actor: casterId });
  }
}

/** Перемещает персонажа рядом с точкой, если он дальше `reach`. */
function moveNear(r: Runner, actorId: EntityId, pos: Vec3, reach = BASE_REACH): boolean {
  const actor = r.state.entities[actorId];
  if (!actor) return false;
  if (flatDistance(actor.pos, pos) <= reach && Math.abs(actor.pos.y - pos.y) < 1) return true;
  const view = mapView(r.map, r.state);
  const walk = approachPoint(
    r.state,
    actor,
    pos,
    Math.max(0.8, reach - 0.1),
    { content: r.content, map: view },
    (d) => Math.abs(d.y - pos.y) < 1,
  );
  if (!walk) return false;
  return r.tryRun({ t: 'moveTo', actor: actorId, dest: walk.dest });
}

function cloneBuilt(cp: BuiltCheckpoint): BuiltCheckpoint {
  return structuredClone(cp);
}

const cache = new WeakMap<ContentBundle, Map<string, Partial<Record<CheckpointId, BuiltCheckpoint>>>>();

function getCacheBucket(content: ContentBundle, key: string): Partial<Record<CheckpointId, BuiltCheckpoint>> {
  let byKey = cache.get(content);
  if (!byKey) {
    byKey = new Map();
    cache.set(content, byKey);
  }
  let bucket = byKey.get(key);
  if (!bucket) {
    if (byKey.size >= 16) byKey.clear();
    bucket = {};
    byKey.set(key, bucket);
  }
  return bucket;
}

export function buildCheckpoint(cp: CheckpointId, opts: BuildCheckpointOptions): BuiltCheckpoint {
  const scenarioId = opts.scenarioId ?? 'stage0-trial';
  const scenario = opts.content.scenarios[scenarioId];
  if (!scenario) throw new Error(`game.unknownScenario: ${scenarioId}`);

  const sortedRules = Object.entries(opts.houseRules ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const cacheKey = `${opts.seed}|${scenarioId}|${JSON.stringify(sortedRules)}`;
  const bucket = getCacheBucket(opts.content, cacheKey);
  const hit = bucket[cp];
  if (hit) return cloneBuilt(hit);

  const save = (built: BuiltCheckpoint): BuiltCheckpoint => {
    bucket[built.cp] = cloneBuilt(built);
    return built;
  };

  // ─── 1. start ───────────────────────────────────────────────────────────────
  const buildStart = (): Runner => {
    const initial = createInitialState({
      seed: opts.seed,
      scenario,
      content: opts.content,
      map: opts.map,
      ...(opts.houseRules ? { houseRules: opts.houseRules } : {}),
    });
    const r = createRunner(initial, [], opts.content, opts.map);
    const leader = r.state.party.leader;
    // Для дополнительных сюжетных глав (например, stage0-caravan) на `start` сохраняем
    // стартовый диалог засады, чтобы игрок сам прошёл сцену и выбрал исход проверки/боя.
    if (scenarioId !== 'stage0-trial') {
      save({
        cp: 'start',
        seed: opts.seed,
        state: structuredClone(r.state),
        log: structuredClone(r.log),
        input: { selection: [leader] },
      });
      return r;
    }
    // Закрываем стартовый диалог (proctor_intro) до режима исследования.
    let guard = 0;
    while (r.state.mode === 'dialogue' && r.state.dialogue && guard++ < 16) {
      const dlg = r.content.dialogues[r.state.dialogue.dialogueId];
      const node = dlg?.nodes[r.state.dialogue.nodeId];
      if (!node) break;
      if (node.kind === 'line' || (node.kind === 'check' && r.state.dialogue.lastCheck)) {
        r.run({ t: 'dialogueContinue' });
      } else if (node.kind === 'choice') {
        const direct =
          node.options.find((o) => dlg?.nodes[o.next]?.kind === 'end') ?? node.options[node.options.length - 1];
        if (!direct) break;
        r.run({ t: 'dialogueChoose', optionId: direct.id });
      } else break;
    }
    r.tryRun({ t: 'moveTo', actor: leader, dest: { x: 16.25, y: 0, z: 6.25 }, group: true });
    save({
      cp: 'start',
      seed: opts.seed,
      state: structuredClone(r.state),
      log: structuredClone(r.log),
      input: { selection: [leader] },
      script: [{ cmd: { t: 'moveTo', actor: leader, dest: { x: 16.25, y: 0, z: 10.25 }, group: true } }],
    });
    return r;
  };

  const r = buildStart();
  if (cp === 'start') return cloneBuilt(bucket.start as BuiltCheckpoint);

  // ─── 2. dialogue ────────────────────────────────────────────────────────────
  const leader = r.state.party.leader;
  if (r.state.mode !== 'dialogue') {
    r.tryRun({ t: 'moveTo', actor: leader, dest: { x: 16.25, y: 0, z: 15.25 }, group: true });
    const trigger = scenario.zoneTriggers?.[0];
    if (trigger) r.run({ t: 'triggerZone', zoneId: trigger.zone, actor: leader });
  }
  let dlgGuard = 0;
  while (r.state.mode === 'dialogue' && r.state.dialogue && dlgGuard++ < 12) {
    const dlg = r.content.dialogues[r.state.dialogue.dialogueId];
    const node = dlg?.nodes[r.state.dialogue.nodeId];
    if (!node || node.kind === 'choice') break;
    if (node.kind === 'line') r.run({ t: 'dialogueContinue' });
    else break;
  }
  const dlgDef = r.state.dialogue ? r.content.dialogues[r.state.dialogue.dialogueId] : undefined;
  const choiceNode = r.state.dialogue && dlgDef ? dlgDef.nodes[r.state.dialogue.nodeId] : undefined;
  const checkOption =
    choiceNode?.kind === 'choice'
      ? (choiceNode.options.find((o) => dlgDef?.nodes[o.next]?.kind === 'check') ?? choiceNode.options[0])
      : undefined;

  save({
    cp: 'dialogue',
    seed: opts.seed,
    state: structuredClone(r.state),
    log: structuredClone(r.log),
    input: { selection: [leader] },
    ...(checkOption ? { script: [{ cmd: { t: 'dialogueChoose', optionId: checkOption.id } }] } : {}),
  });
  if (cp === 'dialogue') return cloneBuilt(bucket.dialogue as BuiltCheckpoint);

  // ─── 3. roll ────────────────────────────────────────────────────────────────
  if (cp === 'roll') {
    const rollR = r.clone();
    if (checkOption) rollR.run({ t: 'dialogueChoose', optionId: checkOption.id });
    return save({
      cp: 'roll',
      seed: opts.seed,
      state: structuredClone(rollR.state),
      log: structuredClone(rollR.log),
      input: { selection: [leader] },
      script: [{ cmd: { t: 'dialogueContinue' } }],
    });
  }

  // ─── 4. combat ──────────────────────────────────────────────────────────────
  // Выбираем прямой вариант начала боя (`fight`), чтобы состав врагов был полным при любом сиде.
  const fightOption =
    choiceNode?.kind === 'choice'
      ? (choiceNode.options.find((o) => dlgDef?.nodes[o.next]?.kind === 'end') ??
        choiceNode.options[choiceNode.options.length - 1])
      : undefined;
  if (fightOption) r.run({ t: 'dialogueChoose', optionId: fightOption.id });
  while (r.state.mode === 'dialogue' && r.state.dialogue) {
    r.run({ t: 'dialogueContinue' });
  }

  // Если первыми по инициативе ходят враги — проигрываем их стартовые ходы до хода игрока.
  let initGuard = 0;
  while (r.state.mode === 'combat' && r.state.combat && initGuard++ < 16) {
    r.resolveReactions();
    const cur = r.state.entities[r.state.combat.turn.actorId];
    if (cur && cur.faction === 'party' && cur.controller !== 'ai' && cur.life.state === 'alive') break;
    playOneTurn(r);
  }

  const activeCombatActor = r.state.combat?.turn.actorId ?? leader;
  const combatScript = buildTurnScript(r, activeCombatActor);
  save({
    cp: 'combat',
    seed: opts.seed,
    state: structuredClone(r.state),
    log: structuredClone(r.log),
    input: { selection: [activeCombatActor], actor: activeCombatActor },
    script: combatScript,
  });
  if (cp === 'combat') return cloneBuilt(bucket.combat as BuiltCheckpoint);

  // ─── 5. aoe ─────────────────────────────────────────────────────────────────
  if (cp === 'aoe') {
    const aoeR = r.clone();
    const casterId =
      aoeR.state.party.members.find((id) => {
        const c = aoeR.state.entities[id];
        return c && actionIds(aoeR.state, c, aoeR.content).includes('burningHands');
      }) ??
      aoeR.state.party.members[0] ??
      leader;

    let conePoint: Vec3 | null = null;
    for (let guard = 0; guard < 36 && aoeR.state.mode === 'combat'; guard++) {
      aoeR.resolveReactions();
      const activeId = aoeR.state.combat?.turn.actorId;
      if (!activeId) break;
      if (activeId === casterId) {
        conePoint = setupBurningHands(aoeR, casterId);
        if (conePoint) break;
        approachHostilesForAoe(aoeR, casterId);
        continue;
      }
      const active = aoeR.state.entities[activeId];
      if (active?.faction === 'party') {
        // Союзники держат оборону, пока кастер выходит на позицию конуса — так враги сближаются и не погибают раньше времени.
        aoeR.tryRun({ t: 'useAction', actor: activeId, action: 'dodge', targets: {} });
        aoeR.resolveReactions();
        if (aoeR.state.mode === 'combat' && aoeR.state.combat?.turn.actorId === activeId) {
          aoeR.tryRun({ t: 'endTurn', actor: activeId });
        }
        continue;
      }
      playOneTurn(aoeR);
    }

    return save({
      cp: 'aoe',
      seed: opts.seed,
      state: structuredClone(aoeR.state),
      log: structuredClone(aoeR.log),
      input: {
        selection: [casterId],
        actor: casterId,
        action: { action: 'burningHands' },
        ...(conePoint ? { hover: { point: conePoint } } : {}),
      },
      ...(conePoint
        ? {
            script: [
              { cmd: { t: 'useAction', actor: casterId, action: 'burningHands', targets: { point: conePoint } } },
              { cmd: { t: 'endTurn', actor: casterId } },
            ],
          }
        : {}),
    });
  }

  // ─── 6. inventory ───────────────────────────────────────────────────────────
  // Проигрываем бой до победы тактическим ИИ (обе стороны).
  let turnGuard = 0;
  while (r.state.mode === 'combat' && turnGuard++ < 140) {
    playOneTurn(r);
  }
  r.resolveReactions();

  // Запасная страховка, если на крайне неудачном сиде бой не завершился победой в рамках бюджета.
  if (r.state.mode !== 'exploration') {
    const draft: Draft = { s: r.state, content: r.content, map: mapView(r.map, r.state), out: [] };
    for (const c of Object.values(draft.s.entities)) {
      if (c.faction === 'hostile' && c.life.state !== 'dead') {
        c.hp.current = 0;
        c.life.state = 'dead';
      }
      if (c.faction === 'party' && c.life.state !== 'alive') {
        c.hp.current = Math.max(1, Math.floor(c.hp.max / 2));
        c.life.state = 'alive';
      }
    }
    if (draft.s.combat) checkCombatEnd(draft);
    draft.s.mode = 'exploration';
    r.log.push(...draft.out);
  }

  const opener = r.state.party.members.find((id) => r.state.entities[id]?.life.state === 'alive') ?? leader;
  const chestProp = r.map.def.props.find((p) => p.id === 'chest_trial');

  // Забираем ключ от сундука с павшего владельца (если есть) и открываем сундук.
  const keyHolder = Object.values(r.state.entities).find(
    (c) =>
      c.life.state === 'dead' &&
      c.inventory.some((itemId) => {
        const defId = r.state.items[itemId]?.defId;
        return defId ? r.content.items[defId]?.key?.props.includes('chest_trial') : false;
      }),
  );
  if (keyHolder && moveNear(r, opener, keyHolder.pos, BASE_REACH)) {
    r.tryRun({ t: 'interact', actor: opener, target: { entity: keyHolder.id }, verb: 'loot' });
  }
  if (
    chestProp &&
    moveNear(r, opener, chestProp.pos, BASE_REACH + footprintRadius(r.state.entities[opener]?.size ?? 'medium') - 0.1)
  ) {
    if (r.state.props.chest_trial?.locked) {
      if (!r.tryRun({ t: 'interact', actor: opener, target: { prop: 'chest_trial' }, verb: 'open' })) {
        // Если ключа нет — пробуем взлом.
        for (let attempt = 0; attempt < 10 && r.state.props.chest_trial?.locked; attempt++) {
          r.tryRun({ t: 'interact', actor: opener, target: { prop: 'chest_trial' }, verb: 'pickLock' });
        }
        r.tryRun({ t: 'interact', actor: opener, target: { prop: 'chest_trial' }, verb: 'open' });
      }
    } else if (!r.state.props.chest_trial?.open) {
      r.tryRun({ t: 'interact', actor: opener, target: { prop: 'chest_trial' }, verb: 'open' });
    }
  }

  // Подбираем скрипт для инвентаря: переложить и надеть первый экипируемый предмет (например, Щит наставника).
  const invScript: { cmd: Command }[] = [];
  const lootIds = r.state.props.chest_trial?.lootIds ?? [];
  const equippable = lootIds.find((id) => {
    const def = r.content.items[r.state.items[id]?.defId ?? ''];
    return !!def?.slots?.length;
  });
  if (equippable) {
    const def = r.content.items[r.state.items[equippable]?.defId ?? ''];
    const slot = def?.slots?.[0] as EquipSlot | undefined;
    invScript.push({ cmd: { t: 'transferItem', itemId: equippable, from: { prop: 'chest_trial' }, to: leader } });
    if (slot) invScript.push({ cmd: { t: 'equip', actor: leader, itemId: equippable, slot } });
  }

  save({
    cp: 'inventory',
    seed: opts.seed,
    state: structuredClone(r.state),
    log: structuredClone(r.log),
    input: { selection: [leader] },
    ui: { inventory: { owner: leader, container: { prop: 'chest_trial' } } },
    script: invScript,
  });
  if (cp === 'inventory') return cloneBuilt(bucket.inventory as BuiltCheckpoint);

  // ─── 7. end ─────────────────────────────────────────────────────────────────
  if (chestProp) {
    for (const itemId of [...(r.state.props.chest_trial?.lootIds ?? [])]) {
      r.tryRun({ t: 'transferItem', itemId, from: { prop: 'chest_trial' }, to: leader });
    }
    if (equippable) {
      const slot = r.content.items[r.state.items[equippable]?.defId ?? '']?.slots?.[0];
      if (slot) r.tryRun({ t: 'equip', actor: leader, itemId: equippable, slot });
    }
  }

  const endDraft: Draft = {
    s: structuredClone(r.state),
    content: r.content,
    map: mapView(r.map, r.state),
    out: [],
  };
  applyStoryEffects(endDraft, leader, [
    { e: 'setFlag', flag: 'trialPassed', value: true },
    { e: 'xp', amount: 50 },
    { e: 'endScene', outcome: 'trialPassed' },
  ]);
  r.state = endDraft.s;
  r.log.push(...endDraft.out);

  return save({
    cp: 'end',
    seed: opts.seed,
    state: structuredClone(r.state),
    log: structuredClone(r.log),
    input: { selection: [leader] },
    ui: { endScreen: true },
    script: [],
  });
}
