import {
  type ActionDef,
  activeStatusIds,
  type ContentBundle,
  type Creature,
  collectModifiers,
  type DamageType,
  type GameState,
  globeBlocksSpell,
  inNullField,
  queries,
  relationOf,
  resistanceOf,
  spellCircle,
  toMeters,
  touchesHazard,
  type Vec3,
} from '@luprodo/rules';
import { isImmune } from '@luprodo/rules/src/statuses/apply';
import { actionIds } from '../rulesAdapter';

/** A target caught in multiple impacts is still damaged only once. Stable insertion order breaks ties. */
export function meteorPlan(impacts: { point: Vec3; values: Map<string, number> }[], limit: number) {
  const points: Vec3[] = [];
  const hit = new Set<string>();
  let score = 0;
  while (points.length < limit) {
    let best: (typeof impacts)[number] | undefined;
    let gain = 0;
    for (const impact of impacts) {
      let value = 0;
      for (const [id, weight] of impact.values) if (!hit.has(id)) value += weight;
      if (value > gain) {
        gain = value;
        best = impact;
      }
    }
    if (!best) break;
    points.push(best.point);
    for (const id of best.values.keys()) hit.add(id);
    score += gain;
  }
  return { points, score, count: hit.size };
}

/** Reserve a point for every casualty before distributing the rest by urgency. */
export function ninthHealingPlan(state: GameState, content: ContentBundle, allies: Creature[], massPool?: number) {
  const patients = allies
    .map((c) => {
      const missing = c.hp.max - c.hp.current;
      const disabled =
        !massPool &&
        ['stunned', 'paralyzed', 'charmed', 'frightened', 'poisoned'].some((id) =>
          activeStatusIds(c, content, state).has(id),
        );
      const urgency = (c.hp.current === 0 ? 160 : missing >= c.hp.max * 0.65 ? 60 : 0) + (disabled ? 85 : 0);
      return { c, missing, urgency };
    })
    .filter((p) => p.missing > 0 || p.urgency > 0)
    .sort((a, b) => b.urgency - a.urgency || b.missing - a.missing);
  const picked = patients.slice(0, massPool ?? 1);
  let remaining = massPool ?? Infinity;
  const healing: Record<string, number> = {};
  let score = 0;
  for (const [i, p] of picked.entries()) {
    const amount = Math.min(remaining - (picked.length - 1 - i), p.missing);
    remaining -= amount;
    healing[p.c.id] = amount;
    score += amount * 1.4 + p.urgency;
  }
  return { targets: { entities: picked.map((p) => p.c.id), ...(massPool ? { healing } : {}) }, score };
}

/** A granted repeat (e.g. Sunbeam) has no slot cost or spell declaration of its own. */
export function spellLevelOf(actor: Creature, def: ActionDef, content: ContentBundle): number | undefined {
  const level = spellCircle(def);
  if (level !== undefined) return level;
  if (def.tags.includes('spell')) return 0;
  if (actor.concentration && actor.grantedActions?.some((g) => g.action === def.id && g.concentrationOf === actor.id)) {
    return content.actions[actor.concentration.actionId]?.spell?.level;
  }
  return undefined;
}

export function arcanumCost(actor: Creature, def: ActionDef): string | undefined {
  const circle = def.spell?.level;
  if ((circle === 6 || circle === 7 || circle === 8 || circle === 9) && actor.mysticArcanum?.[circle] === def.id) {
    return `mysticArcanum${circle}`;
  }
  return undefined;
}

export function inAntimagic(s: GameState, c: Creature, content: ContentBundle, pos = c.pos): boolean {
  if (
    c.statuses.some(
      (st) => (pos === c.pos && st.statusId === 'antimagicSuppressed') || st.statusId === 'antimagicField',
    )
  )
    return true;
  const sim = pos === c.pos ? s : { ...s, entities: { ...s.entities, [c.id]: { ...c, pos } } };
  if (
    Object.values(s.entities).some(
      (x) =>
        x.features.includes('antimagicCone') || content.creatures[x.templateId]?.features?.includes('antimagicCone'),
    ) &&
    collectModifiers(sim, c.id, content).some((m) => m.source.auraId === 'antimagicCone')
  )
    return true;
  return (
    inNullField(s, pos, c.size) ||
    s.hazards.some((h) => h.hazard === 'antimagicField' && touchesHazard(c, pos, h, content))
  );
}

/** Use the printed level even for upcasts. A globe is directional; antimagic is not. */
export function spellBlocked(
  s: GameState,
  from: Vec3,
  target: Creature,
  level: number | undefined,
  content: ContentBundle,
): boolean {
  return level !== undefined && (inAntimagic(s, target, content) || globeBlocksSpell(s, from, target.pos, level));
}

export function damageFactor(
  s: GameState,
  actor: Creature,
  target: Creature,
  type: DamageType,
  action: string,
  content: ContentBundle,
): number {
  const r = resistanceOf(s, target.id, type, content, actor.id, { action });
  return r.immune ? 0 : (r.resist ? 0.5 : 1) * (r.vulnerable ? 2 : 1);
}

/** Paralysis precedes both damage saves. Walk the tiny outcome tree so one LR cannot negate three failures. */
export function eyeRayVolleyValue(s: GameState, actor: Creature, target: Creature, content: ContentBundle, cover = 0) {
  const paralysis = content.statuses.eyeRayParalyzed ?? content.statuses.paralyzed;
  const already = activeStatusIds(target, content, s).has('paralyzed');
  const immune = paralysis
    ? isImmune(s, target.id, paralysis, content)
    : content.creatures[target.templateId]?.conditionImmunities?.includes('paralyzed');
  const failure = (ability: 'con' | 'dex', action: string) =>
    queries.saveFailureChance(s, target.id, content, ability, 17, ability === 'dex' ? cover : 0, action, actor.id);
  const control = already || immune ? 0 : failure('con', 'eyeRayParalyzing');
  const necrotic = 36 * damageFactor(s, actor, target, 'necrotic', 'eyeRayEnervation', content);
  const force = 45 * damageFactor(s, actor, target, 'force', 'eyeRayDisintegration', content);
  const con = failure('con', 'eyeRayEnervation');
  const dex = failure('dex', 'eyeRayDisintegration');
  const lr =
    target.reactionPolicy?.legendaryResistance === 'off' ? 0 : (target.resources.legendaryResistance?.current ?? 0);
  let damage = 0,
    bonus = 0;
  for (const failedControl of [false, true]) {
    const p = failedControl ? control : 1 - control;
    const paralyzed = already || (failedControl && !lr);
    if (failedControl && !lr) bonus += p * 28;
    const left = Math.max(0, lr - Number(failedControl));
    const harm = necrotic > 0 ? con : 0;
    if (!left) damage += p * harm * necrotic;
    const exposed = left === 0 ? 1 : left === 1 ? harm : 0;
    damage += p * exposed * (paralyzed ? 1 : dex) * force;
  }
  return { damage, control: bonus };
}

export const PRISMATIC_ELEMENTS: readonly DamageType[] = ['fire', 'acid', 'lightning', 'poison', 'cold'];

export interface DivineWordValue {
  tier: 'kill' | 'stun' | 'blind' | 'deaf' | 'none';
  base: number;
  lrMult: number;
}

/** D&D 2024 Divine Word thresholds by target current HP. */
export function divineWordTargetValue(hp: number, hasLegendaryResistance: boolean): DivineWordValue {
  if (hp <= 20) return { tier: 'kill', base: 105, lrMult: hasLegendaryResistance ? 0.35 : 1 };
  if (hp <= 30) return { tier: 'stun', base: 80, lrMult: hasLegendaryResistance ? 0.45 : 1 };
  if (hp <= 40) return { tier: 'blind', base: 54, lrMult: hasLegendaryResistance ? 0.65 : 1 };
  if (hp <= 50) return { tier: 'deaf', base: 24, lrMult: 1 };
  return { tier: 'none', base: 0, lrMult: 0 };
}

/** Expected damage and control value for D&D 2024 Prismatic Spray (d8: 1-5=12d6, 6=indigo, 7=violet, 8=2 rays). */
export function prismaticSprayExpectedValue(
  avgElementFactor: number,
  dexFail: number,
  conFail: number,
  wisFail: number,
  canIndigo: boolean,
  canViolet: boolean,
): { expectedDmg: number; controlScore: number } {
  // Expected ray count with reroll-two on 8: (7/8)*1 + (1/8)*2 = 9/8 over uniform 1..7.
  const rayMult = 9 / 8;
  const elementalEv = 42 * avgElementFactor * (dexFail + (1 - dexFail) * 0.5);
  const expectedDmg = elementalEv * (5 / 7) * rayMult;
  const indigoEv = canIndigo ? conFail * 62 : 0;
  const violetEv = canViolet ? wisFail * 66 : 0;
  const controlScore = ((indigoEv + violetEv) / 7) * rayMult;
  return { expectedDmg, controlScore };
}

/** Greedy prefix (1..6 allies) maximizing net Temp HP from Power Word Fortify's 120 pool. */
export function powerWordFortifyPlan(allies: Creature[]): { picked: Creature[]; perAlly: number; netTempHp: number } {
  const pool = allies
    .filter((a) => a.life.state === 'alive' && a.hp.temp < 20)
    .sort((a, b) => {
      const ratioDiff = a.hp.current / Math.max(1, a.hp.max) - b.hp.current / Math.max(1, b.hp.max);
      if (Math.abs(ratioDiff) > 0.05) return ratioDiff;
      if (a.hp.temp !== b.hp.temp) return a.hp.temp - b.hp.temp;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    })
    .slice(0, 6);
  let best: { picked: Creature[]; perAlly: number; netTempHp: number } = { picked: [], perAlly: 0, netTempHp: 0 };
  for (let k = 1; k <= pool.length; k++) {
    const slice = pool.slice(0, k);
    const perAlly = Math.floor(120 / k);
    const netTempHp = slice.reduce((sum, a) => sum + Math.max(0, perAlly - a.hp.temp), 0);
    if (netTempHp > best.netTempHp || (netTempHp === best.netTempHp && netTempHp > 0 && k > best.picked.length)) {
      best = { picked: slice, perAlly, netTempHp };
    }
  }
  return best;
}

export function isFlyingOrAirborne(c: Creature, content: ContentBundle): boolean {
  if (content.creatures[c.templateId]?.tags?.includes('flying')) return true;
  return c.statuses.some(
    (st) =>
      st.statusId === 'astralHover' ||
      st.statusId === 'crimsonAirborne' ||
      st.statusId === 'gravitySuspended' ||
      content.statuses[st.statusId]?.modifiers?.some((m) => m.m === 'tag' && m.tags.includes('flying')) === true,
  );
}

/** Whether a creature currently has a spellcasting threat (harmful leveled spell + remaining slot/arcanum). */
export function isCasterThreat(
  s: GameState,
  c: Creature,
  content: ContentBundle,
  filter?: (def: ActionDef, spellLevel: number) => boolean,
): boolean {
  return actionIds(s, c, content).some((id) => {
    const def = content.actions[id];
    if (!def?.spell || !def.tags.includes('harmful')) return false;
    const spellLevel = def.spell?.level;
    if (spellLevel === undefined) return false;
    if (filter && !filter(def, spellLevel)) return false;
    if (c.spellMastery && Object.values(c.spellMastery).includes(id)) return true;
    const pool = arcanumCost(c, def);
    if (pool) return (c.resources[pool]?.current ?? 0) > 0;
    return (
      !def.costs?.some((cost) => cost.res === 'spellSlot') ||
      c.resources.spellSlot?.byLevel?.some((n, i) => n > 0 && i + 1 >= spellLevel) === true
    );
  });
}

export function hasActiveMagicBuff(c: Creature, content: ContentBundle): boolean {
  if (c.concentration) return true;
  return c.statuses.some((st) => content.statuses[st.statusId]?.groups?.includes('magical') === true);
}

/** Scores an antimagic cone/sweep from the caster's perspective: suppress enemy casters, avoid allied casters. */
export function antimagicConeScore(s: GameState, actor: Creature, inCone: Creature[], content: ContentBundle): number {
  let enemyValue = 0;
  let allyPenalty = 0;
  for (const target of inCone) {
    if (target.id === actor.id || target.fled || target.life.state !== 'alive') continue;
    if (inAntimagic(s, target, content)) continue;
    const rel = relationOf(actor, target);
    if (rel === 'neutral' || rel === 'self') continue;
    const isEnemy = rel === 'enemy';
    const conc = !!target.concentration;
    const caster = isCasterThreat(s, target, content);
    const buff = hasActiveMagicBuff(target, content);
    if (isEnemy) {
      if (target.summon) enemyValue += 40;
      if (conc) enemyValue += 40;
      if (caster) enemyValue += 28;
      if (buff && !conc) enemyValue += 15;
    } else {
      if (target.summon) allyPenalty += 55;
      if (conc || caster) allyPenalty += 45;
      else if (buff) allyPenalty += 18;
    }
  }
  if (hasActiveMagicBuff(actor, content)) allyPenalty += 18;
  return enemyValue > 0 ? enemyValue - allyPenalty : 0;
}

/** Don't spend the party's best slot to ward against weapons, exhausted casters, or spells cast inside the dome. */
export function wardScore(
  s: GameState,
  actor: Creature,
  allies: Creature[],
  hostiles: Creature[],
  content: ContentBundle,
  globe: boolean,
  slot: number,
): number {
  const radius = toMeters({ ft: globe ? 10 : 30 });
  const inside = (c: Creature) =>
    Math.hypot(c.pos.x - actor.pos.x, c.pos.z - actor.pos.z, c.pos.y - actor.pos.y) <= radius;
  const statuses = activeStatusIds(actor, content);
  if (
    globe
      ? s.hazards.some((h) => h.hazard === 'globeOfInvulnerability' && touchesHazard(actor, actor.pos, h, content))
      : statuses.has('circleOfPower') || statuses.has('circleWard')
  )
    return 0;
  const protectedCount = allies.filter(
    (a) => a.life.state === 'alive' && inside(a) && !inAntimagic(s, a, content),
  ).length;
  let threats = 0;
  for (const enemy of hostiles) {
    if ((globe && inside(enemy)) || inAntimagic(s, enemy, content)) continue;
    const dangerous = isCasterThreat(
      s,
      enemy,
      content,
      (def, spellLevel) =>
        spellLevel > 0 &&
        (globe ? spellLevel < slot : def.resolution.kind === 'save' || def.targeting.type === 'point'),
    );
    if (dangerous) threats++;
  }
  if (!threats || !protectedCount) return 0;
  const shelteredEnemies = globe ? hostiles.filter(inside).length : 0;
  return (globe ? 43 : 36) + Math.min(3, threats) * 18 + Math.min(5, protectedCount) * 13 - shelteredEnemies * 25;
}
