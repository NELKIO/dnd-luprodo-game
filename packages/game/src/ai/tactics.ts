/**
 * Вывод тактического профиля и ролей действий исключительно из данных существа, состояния и контента.
 * Никаких зашитых имён или идентификаторов существ.
 */
import type { ActionDef, ContentBundle, Creature, Effect, GameState } from '@luprodo/rules';
import { attackInfoOf, queries, resolveBeastForm } from '@luprodo/rules';
import { healEffectOf } from '../client/common';
import { actionIds, actionRange, attackOf } from '../rulesAdapter';

/** Меняет только оценку легальных решений; не меняет правила, броски или видимость. */
export const AI_DIFFICULTIES = ['novice', 'tactician', 'master'] as const;
export type AiDifficulty = (typeof AI_DIFFICULTIES)[number];

// Keep replay, host prediction, automatic reactions and forked turns on the same policy.
export function battleDifficulty(state: GameState): AiDifficulty {
  const value = state.flags['battle.aiDifficulty'];
  return value === 'novice' || value === 'master' ? value : 'tactician';
}

export type TacticalProfile = 'ranged' | 'caster' | 'melee' | 'support' | 'beast';

export type ActionRole =
  | 'rangedAttack'
  | 'meleeAttack'
  | 'aoeHarmful'
  | 'singleHarmful'
  | 'heal'
  | 'buff'
  | 'dash'
  | 'disengage'
  | 'dodge'
  | 'other';

function collectEffects(effects: readonly Effect[] | undefined, out: Effect[]): void {
  if (!effects) return;
  for (const e of effects) {
    out.push(e);
    if (e.e === 'save') {
      collectEffects(e.onFail, out);
      collectEffects(e.onSuccess, out);
    } else if (e.e === 'if') {
      collectEffects(e.then, out);
      collectEffects(e.else, out);
    } else if (e.e === 'chance') {
      collectEffects(e.then, out);
    }
  }
}

export function allOutcomes(def: ActionDef): Effect[] {
  const o = def.outcomes;
  const out: Effect[] = [];
  collectEffects(o.once, out);
  collectEffects(o.always, out);
  collectEffects(o.onHit, out);
  collectEffects(o.onCrit, out);
  collectEffects(o.onSaveFail, out);
  if (Array.isArray(o.onSaveSuccess)) collectEffects(o.onSaveSuccess, out);
  collectEffects(o.onCheckSuccess, out);
  collectEffects(o.onCheckFail, out);
  return out;
}

export function dealsFireDamage(def: ActionDef): boolean {
  return allOutcomes(def).some((e) => e.e === 'damage' && e.type === 'fire');
}

const CONTROL_STATUSES = new Set([
  'paralyzed',
  'holdPerson',
  'stunned',
  'prone',
  'turned',
  'restrained',
  'hypnotized',
  'faerieFire',
  'viciousMockery',
  'banished',
  'confused',
  'compelled',
  'dominated',
  'polymorph',
  'resilientSphere',
  'waterySphereEngulfed',
  'phantasmalKiller',
  'irrationalFear',
  'blinded',
  'incapacitated',
  'charmed',
  'frightened',
  'slow',
  'drowsy',
  'laughing',
  'worldTreeRooted',
  'clairvoyantLink',
  'enemyAnalyzed',
  'grappled',
  'poisoned',
  'ottoIrresistibleDance',
  'eyebiteAsleep',
  'eyebitePanicked',
  'eyebiteSickened',
  'mentalPrison',
  'suggestRetreat',
  'fleshToStone',
  'sunbeamBlindness',
  'holyBurstBlindness',
  'elementalRestraint',
  'pillarPinned',
  'conjureFeyFrightened',
  'gravitySuspended',
  'whirlwindCaught',
  'indigoRay',
  'violetRay',
  'petrified',
  'deafened',
  'lichParalysis',
  'eyeRayParalyzed',
  'eyeRayFrightened',
  'eyeRayRestrained',
  'crimsonFrightened',
]);

export function hasControlEffect(def: ActionDef): boolean {
  return allOutcomes(def).some((e) => e.e === 'applyStatus' && CONTROL_STATUSES.has(e.status));
}

const NON_COMBAT_UTILITY_SPELLS = new Set([
  'fogCloud',
  'hallucinatoryTerrain',
  'privateSanctum',
  'locateCreature',
  'arcaneEye',
]);

const POINT_HAZARD_OFFENSE = new Set([
  'conjureFey',
  'feyGuardianStrike',
  'cloudkill',
  'maddeningDarkness',
  'earthquake',
  'incendiaryCloud',
  'insectPlague',
  'conjureElemental',
  'dawn',
  'wallOfForce',
  'illusoryReality',
  'wallOfStone',
  'wallOfFire',
  'wallOfIce',
  'bladeBarrier',
  'bonesOfTheEarth',
  'moveDawn',
  'moveMoonbeam',
  'moveWaterySphere',
  'moveConjureAnimals',
  'forcecage',
  'delayedBlastFireball',
  'detonateFireball',
  'reverseGravity',
  'conjureCelestial',
  'moveCelestial',
  'whirlwind',
  'moveWhirlwind',
  'antimagicConeSweep',
  'frightfulPresence',
]);

/** Классификация действия по его полям (`targeting`, `resolution`, `outcomes`, `tags`, `spell`). */
export function classifyAction(
  s: GameState,
  c: Creature,
  def: ActionDef,
  content: ContentBundle,
  itemId?: string,
): ActionRole {
  const always = def.outcomes.always ?? [];
  const outcomes = allOutcomes(def);
  if (
    [
      'globeOfInvulnerability',
      'heroesFeast',
      'greaterRestoration',
      'trueSeeing',
      'naturesSanctuary',
      'moveSanctuary',
    ].includes(def.id)
  )
    return 'buff';
  if (def.id === 'phylacteryDrain') return 'singleHarmful';
  if (def.id === 'timeStop' || def.id === 'bladeOfDisaster') return 'buff';
  if (always.some((e) => e.e === 'partyRestoration')) return 'heal';
  if (healEffectOf(def) || always.some((e) => e.e === 'heal' || e.e === 'massHeal' || e.e === 'powerWordHeal'))
    return 'heal';
  if (always.some((e) => e.e === 'applyStatus' && e.status === 'dashing')) return 'dash';
  if (always.some((e) => e.e === 'applyStatus' && e.status === 'disengaged')) return 'disengage';
  if (always.some((e) => e.e === 'applyStatus' && e.status === 'dodging')) return 'dodge';

  if (NON_COMBAT_UTILITY_SPELLS.has(def.id)) return 'other';
  if (POINT_HAZARD_OFFENSE.has(def.id)) return 'aoeHarmful';
  if (def.targeting.type === 'area' && def.tags.includes('harmful')) return 'aoeHarmful';

  const req = attackOf(s, c, def, content, '', itemId);
  if (req) {
    const range = actionRange(s, c, def, content).long;
    if (attackInfoOf(req.kind).range === 'ranged' || range > 3.5) return 'rangedAttack';
    return 'meleeAttack';
  }

  if (def.id === 'knowYourEnemy' || def.tags.includes('harmful')) return 'singleHarmful';

  if (
    outcomes.some(
      (e) =>
        e.e === 'applyStatus' ||
        e.e === 'tempHp' ||
        e.e === 'summon' ||
        e.e === 'removeStatus' ||
        (e.e === 'move' && e.kind === 'teleport') ||
        (e.e === 'resource' && e.res === 'action' && Number(e.delta) > 0),
    ) &&
    !def.tags.includes('harmful')
  ) {
    return 'buff';
  }

  return 'other';
}

export function isOffensiveRole(role: ActionRole): boolean {
  return role === 'rangedAttack' || role === 'meleeAttack' || role === 'aoeHarmful' || role === 'singleHarmful';
}

export function isRangedAction(
  s: GameState,
  c: Creature,
  def: ActionDef,
  content: ContentBundle,
  itemId?: string,
): boolean {
  const role = classifyAction(s, c, def, content, itemId);
  if (role === 'rangedAttack') return true;
  if (role === 'singleHarmful') return actionRange(s, c, def, content).long > 3.5;
  if (role === 'aoeHarmful') return def.targeting.type === 'area' && def.targeting.origin === 'point';
  return false;
}

/** Определение тактической роли существа исключительно по статам, экипировке, заклинаниям и действиям. */
export function inferProfile(s: GameState, c: Creature, content: ContentBundle): TacticalProfile {
  const poly = c.statuses.find((st) => st.statusId === 'polymorph');
  if (poly && !resolveBeastForm(poly.params).harmless) return 'beast';
  if (c.statuses.some((st) => st.statusId === 'wildShape')) return 'beast';

  const tpl = content.creatures[c.templateId];
  const ids = actionIds(s, c, content);
  const defs = ids.map((id) => content.actions[id]).filter((d): d is ActionDef => !!d);

  const primary = c.classes.reduce((best, next) => (!best || best.level < next.level ? next : best), c.classes[0]);
  if (primary?.classId === 'paladin') return 'melee';
  if (primary?.classId === 'ranger')
    return c.equipment.ranged &&
      (!c.equipment.mainHand ||
        queries.abilityScore(s, c.id, content, 'dex') >= queries.abilityScore(s, c.id, content, 'str'))
      ? 'ranged'
      : 'melee';
  const hasSpellSlots = (c.resources.spellSlot?.max ?? 0) > 0;
  const hasSpellcasting =
    hasSpellSlots || !!tpl?.spellcasting || c.classes.some((cl) => !!content.classes[cl.classId]?.spellcasting);

  const hasAllyHealSpell = defs.some(
    (d) => !d.tags.includes('item') && d.targeting.type === 'creature' && classifyAction(s, c, d, content) === 'heal',
  );
  if (hasSpellSlots && hasAllyHealSpell) return 'support';

  const hasRangedWeapon = (() => {
    const itemId = c.equipment.ranged;
    const def = itemId ? content.items[s.items[itemId]?.defId ?? ''] : undefined;
    const w = def?.weapon;
    return !!w && w.range === 'ranged' && !w.properties.includes('thrown');
  })();

  const hasDedicatedRangedMulti = defs.some((d) => {
    if (d.spell) return false;
    const req = attackOf(s, c, d, content);
    return !!req && req.count > 1 && attackInfoOf(req.kind).range === 'ranged';
  });

  const offensiveSpells = defs.filter((d) => d.spell && isOffensiveRole(classifyAction(s, c, d, content)));
  const ac = queries.ac(s, c.id, content);

  // Воин с несколькими врождёнными заклинаниями не должен убегать вместо серии ударов.
  const meleeCombo = defs.some((d) => {
    if (d.spell || !d.outcomes.always?.some((e) => e.e === 'attack')) return false;
    const req = attackOf(s, c, d, content);
    return !!req && req.count > 1 && attackInfoOf(req.kind).range === 'melee';
  });
  if (meleeCombo && !hasDedicatedRangedMulti) return 'melee';
  if (hasSpellSlots && (offensiveSpells.length >= 2 || (hasSpellcasting && offensiveSpells.length && !hasRangedWeapon)))
    return 'caster';
  if (hasSpellcasting && !hasRangedWeapon && offensiveSpells.length >= 1 && ac <= 14 && c.hp.max <= 24) {
    return 'caster';
  }

  if (tpl?.creatureType === 'beast') return 'beast';

  if (hasDedicatedRangedMulti) return 'ranged';
  if (hasRangedWeapon) {
    const hasMainMelee = (() => {
      const id = c.equipment.mainHand;
      const w = id ? content.items[s.items[id]?.defId ?? '']?.weapon : undefined;
      return !!w && w.range === 'melee';
    })();
    const dex = queries.abilityScore(s, c.id, content, 'dex');
    const str = queries.abilityScore(s, c.id, content, 'str');
    if (!hasMainMelee || dex >= str + 2) return 'ranged';
  }

  const hasAnyWeapon = !!(c.equipment.mainHand || c.equipment.ranged);
  const isMonk = c.classes.some((cl) => cl.classId === 'monk');
  if (!hasAnyWeapon && !hasSpellcasting && !isMonk) return 'beast';

  return 'melee';
}
