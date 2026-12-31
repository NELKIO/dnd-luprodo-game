import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import { collectModifiers, flatDistance, newTurnState, withModifierCache } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { applySessionCommand, buildBattleScenario, chooseAiCommand, createArchetypeDraft } from '../src';
import { scoreCandidates } from '../src/ai/score';
import { atPosition } from '../src/rulesAdapter';

const bundle = loadBundle(STAGE0_PACKS);
function battle(arenaId: string, seed: string, enemies: string[], level: number) {
  const { state, content, map } = buildBattleScenario({
    arenaId,
    seed,
    mode: 'pve',
    preset: 'twilight',
    alpha: (['vanguard', 'shadowblade', 'sunCleric', 'arcaneEvoker'] as const).map((id, i) => ({
      slotId: `alpha_${i + 1}`,
      team: 'alpha',
      controller: 'ai',
      source: { kind: 'custom', draft: createArchetypeDraft(id, bundle, { level }) },
    })),
    beta: enemies.map((templateId, i) => ({
      slotId: `beta_${i + 1}`,
      team: 'beta',
      controller: 'ai',
      source: { kind: 'template', templateId },
    })),
  });
  const turn = (actor: string) => {
    const b = state.combat;
    if (!b) throw Error('missing combat');
    b.index = b.order.findIndex((o) => o.entityId === actor);
    b.turn = newTurnState(state, actor, content);
  };
  return { state, content, map, turn };
}

describe('boss tactics', () => {
  it('Dashes and advances past a Huge ally toward a clustered, partly airborne party', () => {
    const { state, content, map, turn } = battle(
      'astralBridge',
      'stress-huge-astralBridge',
      ['ancientMagmaWyrm', 'stormTempestGiant'],
      20,
    );
    const { beta_1: wyrm, beta_2: giant, alpha_1: hero, alpha_2, alpha_3, alpha_4 } = state.entities;
    if (!giant || !wyrm || !hero || !alpha_2 || !alpha_3 || !alpha_4) throw Error('missing roster');
    // Round four: lightning is recharging, the giant's spell slots are spent.
    giant.usage = { 'recharge|lightningStrike': 1 };
    const slots = giant.resources.spellSlot;
    if (!slots?.byLevel) throw Error('missing slots');
    slots.current = 0;
    slots.byLevel.fill(0);
    giant.pos = { x: 35.25, y: 0, z: 15.75 };
    wyrm.pos = { x: 17.32, y: 0, z: 15.56 };
    hero.pos = { x: 10.84, y: 0, z: 16.05 };
    alpha_2.pos = { x: 10.84, y: 3, z: 15.04 };
    alpha_3.pos = { x: 8.25, y: 3, z: 18.25 };
    alpha_4.pos = { x: 6.25, y: 3, z: 17.25 };
    turn(giant.id);
    const dash = chooseAiCommand(state, giant.id, content, map);
    expect(dash).toMatchObject({ t: 'useAction', action: 'dash' });
    const after = applySessionCommand(state, dash, content, map);
    if (!after.ok) throw Error(JSON.stringify(after.reasons));
    const advance = chooseAiCommand(after.state, giant.id, content, map);
    expect(advance.t).toBe('moveTo');
    const result = applySessionCommand(after.state, advance, content, map);
    if (!result.ok) throw Error(JSON.stringify(result.reasons));
    const dest = result.state.entities[giant.id]?.pos;
    if (!dest) throw Error('missing giant');
    expect(dest.x).toBeLessThan(wyrm.pos.x);
    expect(flatDistance(wyrm.pos, dest)).toBeGreaterThanOrEqual(3);
  });

  it('does not strand the party waiting for a solo native, but retains permanent and multi-enemy control', () => {
    const { state, content, map, turn } = battle('floodedArchive', 'bal-abyssalHydra', ['abyssalHydra', 'scout'], 12);
    const { alpha_3: cleric, beta_1: boss, beta_2: other } = state.entities;
    if (!cleric || !boss || !other) throw Error('missing roster');
    turn(cleric.id);
    cleric.actions = ['banishment', 'sacredFlame'];
    boss.pos = { ...cleric.pos, x: cleric.pos.x + 3 };
    const rank = () => scoreCandidates(state, cleric.id, content, map, 'master');
    const banish = () => rank().some((c) => c.tag === `off:banishment:${boss.id}`);
    expect(banish()).toBe(true);
    other.life.state = 'dead';
    expect(banish()).toBe(false);
    expect(rank().some((c) => c.tag === `off:sacredFlame:${boss.id}`)).toBe(true);
    boss.templateId = 'pitFiendSovereign';
    expect(banish()).toBe(true);
  });

  it('isolates simulated positions, repeated scoring and mutations even after an interrupted planning pass', () => {
    const { state, content, map, turn } = battle('academyHall', 'stress-huge-academyHall', ['stormTempestGiant'], 20);
    const actor = state.entities.alpha_4;
    if (!actor) throw Error('missing wizard');
    turn(actor.id);
    const snapshot = structuredClone(state);
    const rank = () => scoreCandidates(state, actor.id, content, map, 'master');
    const first = rank();
    expect(first.length).toBeGreaterThan(0);
    expect(rank()).toEqual(first);
    expect(state).toEqual(snapshot);
    const shielded = atPosition(state, actor, { ...actor.pos, x: actor.pos.x + 3 });
    const projected = shielded.entities[actor.id];
    if (!projected) throw Error('missing projected wizard');
    projected.statuses = [
      ...actor.statuses,
      { id: 'testShield', statusId: 'shieldSpell', sourceId: actor.id, duration: { rounds: 1 }, appliedSeq: 1 },
    ];
    const hasShield = (s: typeof state) =>
      collectModifiers(s, actor.id, content).some((m) => m.source.id === 'shieldSpell');
    expect(() =>
      withModifierCache(content, () => {
        expect(hasShield(state)).toBe(false);
        expect(hasShield(shielded)).toBe(true);
        expect(hasShield(state)).toBe(false);
        throw Error('abort planning');
      }),
    ).toThrow('abort planning');
    actor.statuses = projected.statuses;
    expect(hasShield(state)).toBe(true);
  });
});
