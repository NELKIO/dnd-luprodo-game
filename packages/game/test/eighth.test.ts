import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import {
  absentFromMap,
  activeStatusIds,
  applyStatus,
  collectModifiers,
  compileMap,
  createInitialState,
  endConcentration,
  type GameEvent,
  isBanished,
  newTurnState,
  queries,
  resistanceOf,
  resolveAction,
  startConcentration,
  touchesHazard,
  turnEndRules,
  turnStartRules,
  validateAction,
  wallBlocks,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { scoreCandidates } from '../src/ai/score';
import { inferProfile } from '../src/ai/tactics';

const content = loadBundle(STAGE0_PACKS);
const spells = Object.values(content.actions).filter((a) => a.spell?.level === 8 && a.spell.lists);
const pos = (x: number) => ({ x, y: 0, z: 15 });
const map = compileMap({
  id: 'circle8',
  name: 'circle8',
  size: { w: 60, d: 40 },
  cell: 0.5,
  brushes: [],
  props: [],
  zones: [],
  lighting: { timeOfDay: 'day', sunDir: { x: 0, y: 1, z: 0 } },
  spawns: ['a', 'b', 'c'].map((id, i) => ({
    id,
    entityTemplate: 'bandit',
    faction: i === 0 ? 'party' : 'hostile',
    facing: 0,
    pos: pos(i === 0 ? 5 : 23 + i),
  })),
});
function encounter() {
  const s = createInitialState({
    seed: 'circle8',
    map,
    content,
    scenario: {
      id: 'circle8',
      mapId: 'circle8',
      party: [{ templateId: 'bandit', spawnId: 'a', controller: 'p1' }],
      npcs: ['b', 'c'].map((spawnId) => ({ spawnId, templateId: 'bandit', faction: 'hostile' as const })),
      encounters: {},
      dialogues: [],
    },
  });
  const { a, b, c } = s.entities;
  if (!a || !b || !c) throw new Error('test arena');
  const out: GameEvent[] = [];
  for (const actor of [a, b, c]) {
    actor.classes = [{ classId: 'wizard', level: 16 }];
    actor.abilities.int = actor === a ? 20 : 8;
    actor.hp.current = actor.hp.max = 300;
    actor.reactions = [];
    actor.actions = [...spells.map((v) => v.id), 'fireBolt', 'heal', 'meleeAttack'];
    actor.resources.spellSlot = { current: 4, max: 4, byLevel: [0, 0, 0, 0, 0, 1, 0, 3] };
  }
  s.rng.bias = 'min';
  s.mode = 'combat';
  s.combat = {
    round: 1,
    index: 0,
    turn: newTurnState(s, a.id, content),
    order: [a, b, c].map((x, i) => ({ entityId: x.id, initiative: 15 - i, tiebreak: 0 })),
  };
  const turn = (actor = a) => {
    if (!s.combat) throw new Error();
    s.combat.turn = newTurnState(s, actor.id, content, s.combat.turn);
    s.combat.index = s.combat.order.findIndex((x) => x.entityId === actor.id);
  };
  const cast = (action: string, actor = a, target = b) => {
    turn(actor);
    const def = content.actions[action];
    const targets =
      def?.targeting.type === 'creature'
        ? { entities: [target.id] }
        : def?.targeting.type === 'self'
          ? {}
          : { point: target.pos };
    const opts = def?.spell?.level ? { slotLevel: def.spell.level } : {};
    expect(validateAction(s, actor.id, action, targets, opts, content).reasons, action).toEqual([]);
    resolveAction(s, { t: 'useAction', actor: actor.id, action, targets, ...opts }, content, undefined, out);
    expect(s.pendingReaction).toBeUndefined();
  };
  return { s, a, b, c, cast, turn, out };
}

describe('VIII spell and tactical resolution', () => {
  it('loads the full bilingual spell lists', () => {
    expect(spells).toHaveLength(12);
    for (const action of spells) {
      for (const id of action.spell?.lists ?? []) expect(content.lists[`${id}Spells`]?.items).toContain(action.id);
      for (const lang of ['ru', 'en'] as const) expect(content.loc[lang][action.description]).toBeTruthy();
    }
  });
  it.each([150, 151])('Power Word at %i HP: no initial roll, different expiration clocks', (hp) => {
    const { s, b, out, cast } = encounter();
    b.pos = pos(12);
    b.hp.current = hp;
    cast('powerWordStun');
    expect(out.some((e) => e.t === 'roll')).toBe(false);
    expect(activeStatusIds(b, content)).toContain(hp === 150 ? 'stunned' : 'wordHalt');
    if (hp === 151) expect(queries.speed(s, b.id, content)).toBe(0);
    s.rng.bias = 'max';
    b.abilities.con = 30;
    turnEndRules(s, b.id, content, undefined, out);
    expect(activeStatusIds(b, content).has('wordHalt')).toBe(hp === 151);
    turnStartRules(s, 'a', content, undefined, out);
    expect(b.statuses).toHaveLength(0);
  });
  it('Maze spends the action, not a save or a Legendary Resistance, and ends concentration on escape', () => {
    const { a, s, b, out, turn, cast } = encounter();
    b.pos = pos(12);
    b.resources.legendaryResistance = { current: 3, max: 3 };
    cast('maze');
    expect(isBanished(s, b, content)).toBe(true);
    expect(absentFromMap(s, b)).toBe(true);
    turn(b);
    turnStartRules(s, b.id, content, undefined, out);
    expect(s.combat?.turn.actionUsed).toBe(1);
    expect(isBanished(s, b, content)).toBe(true);
    s.rng.bias = 'max';
    b.abilities.int = 20;
    turn(b);
    turnStartRules(s, b.id, content, undefined, out);
    expect(isBanished(s, b, content)).toBe(false);
    expect(a.concentration).toBeUndefined();
    expect(b.resources.legendaryResistance.current).toBe(3);
  });
  it('keeps Maze off-plane under a moving field and returns using Investigation to a free cell', () => {
    const { s, a, b, c, cast, turn, out } = encounter();
    b.pos = pos(12);
    c.pos = pos(21);
    cast('maze');
    cast('antimagicField', c);
    c.pos = { ...b.pos };
    expect(absentFromMap(s, b)).toBe(true);
    expect(isBanished(s, b, content)).toBe(true);
    b.abilities.int = 20;
    s.rng.bias = 'max';
    turn(b);
    turnStartRules(s, b.id, content, map, out);
    expect(out.some((e) => e.t === 'roll' && e.roll.skill === 'investigation')).toBe(true);
    expect(out).toContainEqual(
      expect.objectContaining({ t: 'statusRemoved', target: b.id, statusId: 'maze', reason: 'escaped' }),
    );
    expect(absentFromMap(s, b)).toBe(false);
    expect(b.pos).not.toEqual(c.pos);
    expect(a.concentration).toBeUndefined();
  });
  it('keeps half-casters with Cure Wounds in a weapon role', () => {
    const { s, a } = encounter();
    a.actions.push('cureWounds');
    a.classes = [{ classId: 'paladin', level: 15 }];
    expect(inferProfile(s, a, content)).toBe('melee');
    a.classes = [{ classId: 'ranger', level: 15 }];
    a.abilities.dex = 20;
    expect(inferProfile(s, a, content)).toBe(a.equipment.ranged ? 'ranged' : 'melee');
  });
  it('steps clear of an enemy field to regain spellcasting, but never tries to outrun its own field', () => {
    const { s, a, b, cast, turn } = encounter();
    b.pos = pos(7);
    cast('antimagicField');
    for (const actor of [a, b]) {
      turn(actor);
      const step = scoreCandidates(s, actor.id, content, map).find((x) => x.tag === 'exitAntimagic');
      if (actor === a) expect(step).toBeUndefined();
      else expect(step?.cmd.t).toBe('moveTo');
    }
  });
  it('rejects generic escape for a restraint implied by Flesh to Stone', () => {
    const { s, a, b, out, turn } = encounter();
    applyStatus(s, b.id, 'fleshToStone', { sourceId: a.id, duration: 'permanent' }, content, out);
    turn(b);
    expect(validateAction(s, b.id, 'escapeRestraint', {}, {}, content, map).reasons).toContainEqual({
      code: 'invalidTarget',
    });
  });
  it('suppresses and restores spells, conditions, summons, aura projection, magical walls and only covered portions of zones', () => {
    const { s, a, b, c, out, turn, cast } = encounter();
    b.pos = pos(7);
    c.pos = pos(11);
    cast('holyAura', c);
    cast('antimagicField');
    applyStatus(s, b.id, 'mindBlank', { sourceId: b.id }, content, out);
    applyStatus(s, b.id, 'sunburst', { sourceId: c.id }, content, out);
    const buffs = () => collectModifiers(s, b.id, content).map((m) => m.source.id);
    expect(buffs()).not.toContain('holyAura');
    expect(resistanceOf(s, b.id, 'psychic', content).immune).toBe(false);
    expect(activeStatusIds(b, content, s)).not.toContain('blinded');
    for (const actor of [a, b]) {
      turn(actor);
      expect(validateAction(s, actor.id, 'fireBolt', { entities: ['c'] }, {}, content).reasons).toContainEqual({
        code: 'spellBlockedAntimagic',
      });
      expect(
        scoreCandidates(s, actor.id, content, map).filter(
          (x) => x.cmd.t === 'useAction' && content.actions[x.cmd.action]?.spell,
        ),
      ).toEqual([]);
    }
    const h = { id: 'cloud', hazard: 'incendiaryCloud', center: b.pos, radius: 6, spellLevel: 8, ownerId: c.id };
    s.hazards.push(h);
    expect(touchesHazard(b, b.pos, h, content, s)).toBe(false);
    expect(touchesHazard(c, c.pos, h, content, s)).toBe(true);
    s.hazards.push({
      ...h,
      id: 'wall',
      hazard: 'wallOfForce',
      shape: 'line',
      center: { ...pos(6), z: 5 },
      end: { ...pos(6), z: 25 },
    });
    expect(wallBlocks(s, content, a.pos, b.pos, 'blocksMovement')).toBe(false);
    expect(wallBlocks(s, content, { ...a.pos, z: 21 }, { ...b.pos, z: 21 }, 'blocksMovement')).toBe(true);
    b.summon = { ownerId: c.id, sourceAction: 'summonFey' };
    expect(isBanished(s, b, content)).toBe(true);
    a.pos = pos(1);
    expect(isBanished(s, b, content)).toBe(false);
    expect(buffs()).toContain('holyAura');
    expect(resistanceOf(s, b.id, 'psychic', content).immune).toBe(true);
    expect(activeStatusIds(b, content, s)).toContain('blinded');
    expect(touchesHazard(b, b.pos, h, content, s)).toBe(true);
    expect(wallBlocks(s, content, a.pos, b.pos, 'blocksMovement')).toBe(true);
  });
  it('excludes the covered portion of an incoming area spell and rejects direct magic', () => {
    const { s, a, b, c, cast, turn } = encounter();
    b.pos = pos(7);
    c.pos = pos(16);
    cast('antimagicField');
    turn(c);
    expect(
      validateAction(s, c.id, 'powerWordStun', { entities: [a.id] }, { slotLevel: 8 }, content).reasons,
    ).toContainEqual({ code: 'targetInAntimagic', params: { target: a.id } });
    cast('sunburst', c, b);
    expect([a.hp.current, b.hp.current, c.hp.current]).toEqual([300, 300, 288]);
    expect(activeStatusIds(b, content)).not.toContain('blinded');
  });
  it('temporarily restores original control without discarding the domination spell', () => {
    const { s, a, b, c, cast, out } = encounter();
    b.pos = pos(10);
    c.pos = pos(12);
    cast('dominateMonster');
    expect(b.controller).toBe(a.controller);
    cast('antimagicField', c);
    expect(b.controller).toBe('ai');
    expect(b.faction).toBe('hostile');
    endConcentration(s, c.id, content, out);
    expect(b.controller).toBe(a.controller);
    expect(b.faction).toBe(a.faction);
    endConcentration(s, a.id, content, out);
    expect(b.controller).toBe('ai');
    expect(b.faction).toBe('hostile');
  });
  it('triggers one Balor death blast with a DEX save for each nearby survivor', () => {
    const { s, a, b, c, cast, out } = encounter();
    b.templateId = 'abyssalBalorOverlord';
    b.pos = pos(9);
    b.hp.current = 1;
    cast('befuddlement');
    expect(b.life.state).toBe('dead');
    expect(a.hp.current).toBe(280);
    expect(c.hp.current).toBe(300);
    expect(out.filter((e) => e.t === 'damage' && e.type === 'fire')).toHaveLength(1);
    expect(s.pendingReaction).toBeUndefined();
  });
  it('AI protects both nearby allies with Bulwark rather than spending another die on covered allies', () => {
    const { s, a, b, c, turn, cast } = encounter();
    s.entities.enemy = { ...structuredClone(c), id: 'enemy' };
    b.faction = c.faction = a.faction;
    b.pos = pos(7);
    c.pos = pos(10);
    a.actions = ['bulwarkOfForce'];
    a.resources.bulwarkOfForce = { current: 1, max: 1 };
    a.resources.psionicDice = { current: 2, max: 2 };
    const protect = () =>
      scoreCandidates(s, a.id, content, map).find((x) => x.cmd.t === 'useAction' && x.cmd.action === 'bulwarkOfForce');
    expect(protect()?.cmd).toMatchObject({ targets: { entities: ['a', 'b', 'c'] } });
    cast('bulwarkOfForce');
    turn();
    expect(protect()?.cmd).toMatchObject({ targets: { entities: ['a', 'c'] } });
  });
  it('projects both Holy Aura modifiers and blinds an undead melee attacker on a failed CON save', () => {
    const { s, a, b, c, cast, out } = encounter();
    b.faction = a.faction;
    b.pos = pos(10);
    c.pos = pos(11.5);
    c.templateId = 'skeleton';
    c.abilities.con = 1;
    cast('holyAura');
    const mods = collectModifiers(s, b.id, content).filter((m) => m.source.auraId === 'holyAura');
    expect(mods.map((m) => m.mod)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ mode: 'advantage' }),
        expect.objectContaining({ mode: 'disadvantage' }),
      ]),
    );
    s.rng.bias = 'max';
    a.abilities.int = 30;
    cast('meleeAttack', c, b);
    expect(out.find((e) => e.t === 'roll' && e.roll.kind === 'attack')).toMatchObject({
      roll: { mode: 'disadvantage' },
    });
    expect(activeStatusIds(c, content)).toContain('blinded');
  });
  it('Domination works on non-humanoids, then a damage save restores control', () => {
    const { s, a, b, c, cast } = encounter();
    b.pos = pos(10);
    b.templateId = 'wolf';
    cast('dominateMonster');
    expect(b.faction).toBe(a.faction);
    b.abilities.wis = 30;
    s.rng.bias = 'max';
    cast('fireBolt', c, b);
    expect(b.faction).toBe('hostile');
  });
  it('gives hostile targets advantage and drops empty domination on a successful save', () => {
    const { s, a, b, out, cast } = encounter();
    b.pos = pos(10);
    b.abilities.wis = 30;
    s.rng.bias = 'max';
    cast('dominateMonster');
    expect(out.find((e) => e.t === 'roll' && e.roll.kind === 'save')).toMatchObject({ roll: { mode: 'advantage' } });
    expect(a.concentration).toBeUndefined();
    expect(b.faction).toBe('hostile');
  });
  it('Mind Blank prevents charm and psychic damage', () => {
    const { s, a, b, cast, out } = encounter();
    b.pos = pos(10);
    cast('mindBlank', a, a);
    cast('dominateMonster', b, a);
    expect(a.faction).toBe('party');
    expect(activeStatusIds(a, content)).not.toContain('charmed');
    cast('befuddlement', b, a);
    expect(a.hp.current).toBe(300);
    expect(out.length).toBeGreaterThan(0);
    expect(resistanceOf(s, a.id, 'psychic', content).immune).toBe(true);
  });
  it('Befuddlement blocks magic until Heal', () => {
    const { s, b, c, turn, cast } = encounter();
    cast('befuddlement');
    expect(b.hp.current).toBe(290);
    turn(b);
    expect(validateAction(s, b.id, 'fireBolt', { entities: ['a'] }, {}, content).reasons).toContainEqual({
      code: 'spellBlockedBefuddled',
    });
    turn(c);
    expect(scoreCandidates(s, c.id, content, map).some((x) => x.tag === `heal:heal:${b.id}`)).toBe(true);
    cast('heal', c, b);
    expect(activeStatusIds(b, content)).not.toContain('befuddlement');
  });
  it('Sunburst dispels magical darkness, blinds and rolls twelve dice', () => {
    const { s, b, c, cast, out } = encounter();
    cast('maddeningDarkness', c, b);
    expect(s.hazards).toHaveLength(1);
    cast('sunburst');
    expect(activeStatusIds(b, content)).toContain('blinded');
    expect(s.hazards).toHaveLength(0);
    expect(out.find((e) => e.t === 'damage' && e.target === 'b')).toMatchObject({ amount: 12 });
  });
  it('Incendiary Cloud burns on creation, drifts away and burns again on turn end', () => {
    const { s, a, b, out, cast, turn } = encounter();
    cast('incendiaryCloud');
    expect(b.hp.current).toBe(290);
    turnStartRules(s, a.id, content, undefined, out);
    expect(s.hazards[0]?.center.x).toBeCloseTo(b.pos.x + 3);
    turn(b);
    turnStartRules(s, b.id, content, undefined, out);
    turnEndRules(s, b.id, content, undefined, out);
    expect(b.hp.current).toBe(280);
  });
  it('Earthquake disrupts concentration and repeats on the caster clock', () => {
    const { s, a, b, out, cast } = encounter();
    startConcentration(s, b.id, 'haste', content, out);
    cast('earthquake');
    expect(b.concentration).toBeUndefined();
    expect(activeStatusIds(b, content)).toContain('prone');
    turnStartRules(s, a.id, content, undefined, out);
    const saves = () => out.filter((e) => e.t === 'roll' && e.roll.who === 'b' && e.roll.kind === 'save');
    expect(saves()).toHaveLength(1);
    turnEndRules(s, a.id, content, undefined, out);
    expect(b.hp.current).toBe(300);
    expect(saves()).toHaveLength(2);
    endConcentration(s, a.id, content, out);
    expect(s.hazards).toHaveLength(0);
  });
  it('Maddening Darkness pulses at turn start, Horrid Wilting spares undead', () => {
    const { s, b, c, out, cast } = encounter();
    cast('maddeningDarkness');
    turnStartRules(s, b.id, content, undefined, out);
    expect(b.hp.current).toBe(292);
    c.templateId = 'skeleton';
    cast('horridWilting');
    expect(b.hp.current).toBe(280);
    expect(c.hp.current).toBe(300);
  });
  it.each([
    'incendiaryCloud',
    'earthquake',
    'sunburst',
    'maddeningDarkness',
    'powerWordStun',
    'maze',
    'dominateMonster',
    'antimagicField',
    'holyAura',
    'befuddlement',
  ])('AI finds a valid tactical use for %s', (id) => {
    const { s, a, b } = encounter();
    a.actions = [id];
    b.hp.current = 140;
    if (['maze', 'powerWordStun', 'dominateMonster'].includes(id)) b.pos = pos(10);
    if (id === 'antimagicField') b.pos = pos(7);
    if (s.combat) s.combat.turn.movementLeft = 0;
    expect(
      scoreCandidates(s, a.id, content, map).filter(
        (x) => x.cmd.t === 'useAction' && x.cmd.action === id && x.score > 0,
      ),
    ).not.toHaveLength(0);
  });
});
