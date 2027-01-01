import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import { findPath, flatDistance, footprintRadius } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  type BattleConfig,
  type CombatantSlot,
  chooseAiReaction,
  createBattleSession,
  createDefaultDraft,
  listAvailableArenas,
  listAvailableEnemies,
  listEncounterPresets,
  validateBattleConfig,
} from '../src';

import { ownsCommand } from '../src/control';
import { applySessionCommand } from '../src/transport/local';

const bundle = loadBundle(STAGE0_PACKS);
const hero = createDefaultDraft('fighter', bundle, { level: 5, name: 'Knight' });
const a: CombatantSlot = { slotId: 'a', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft: hero } };
const b: CombatantSlot = {
  slotId: 'b',
  team: 'beta',
  controller: 'ai',
  source: { kind: 'template', templateId: 'wolf' },
};
const config: BattleConfig = {
  arenaId: 'trialCourtyard',
  mode: 'pve',
  seed: 'hero',
  preset: 'sakura',
  alpha: [a],
  beta: [b],
};

describe('Battle simulator', () => {
  it('exposes the live registries and only playable encounter references', () => {
    expect(listAvailableArenas(bundle).map((m) => m.id)).toEqual(Object.keys(bundle.maps));
    const enemies = listAvailableEnemies(bundle);
    expect(enemies.map((t) => t.id)).toEqual(
      Object.values(bundle.creatures)
        .filter(
          (t) =>
            t.kind !== 'character' &&
            !/Token|^poly|^echo\d+_/.test(t.id) &&
            !t.tags?.includes('summon') &&
            (t.kind === 'monster' || t.actions?.length),
        )
        .map((t) => t.id),
    );
    expect(enemies.map((t) => t.id)).not.toContain('spiritualWeaponToken');
    for (const enemy of enemies) {
      expect(enemy.ac).toBeGreaterThan(0);
      expect(enemy.hp).toBeGreaterThan(0);
      expect(enemy.tags).toContain(enemy.role);
    }
    for (const p of listEncounterPresets(bundle)) {
      expect(p.templateIds.length).toBeGreaterThan(0);
      for (const id of p.templateIds) expect(bundle.creatures[id]).toBeDefined();
    }
  });
  it.each(Object.keys(bundle.maps))('spawns both sides on distinct reachable cells with overflow on %s', (arenaId) => {
    const s = createBattleSession(
      {
        ...config,
        arenaId,
        alpha: Array.from({ length: 6 }, (_, i) => ({ ...a, slotId: `a${i}` })),
        beta: Array.from({ length: 7 }, (_, i) => ({ ...b, slotId: `b${i}` })),
      },
      { autoAi: false },
    );
    const all = Object.values(s.getState().entities);
    expect(all).toHaveLength(13);
    for (const c of all) {
      const r = footprintRadius(c.size);
      expect(findPath(s.map, c.pos, c.pos, { radius: r })).not.toBeNull();
      for (const other of all)
        if (c !== other) expect(flatDistance(c.pos, other.pos)).toBeGreaterThanOrEqual(r + footprintRadius(other.size));
    }
    s.dispose();
  });
  it('authorizes corpse loot only to the active hero and reaction preferences off-turn', () => {
    const s = createBattleSession(config, { autoAi: false });
    const state = structuredClone(s.getState());
    const enemy = state.entities.b;
    if (!enemy || !state.combat) throw new Error();
    state.combat.turn.actorId = 'a';
    enemy.controller = 'p2';
    const loot = { t: 'transferItem', from: 'b', to: 'a', itemId: 'dagger' } as const;
    expect(ownsCommand(state, loot, 'p1')).toBe(false);
    const policy = { t: 'setReactionPolicy', actor: 'b', reaction: 'shield', policy: 'off' } as const;
    expect(ownsCommand(state, policy, 'p2')).toBe(true);
    expect(ownsCommand(state, policy, 'p1')).toBe(false);
    enemy.life.state = 'dead';
    expect(ownsCommand(state, loot, 'p1')).toBe(true);
    expect(ownsCommand(state, loot, 'p2')).toBe(false);
    s.dispose();
  });
  it('checks reachability with the dire wolf footprint', () => {
    const s = createBattleSession(
      { ...config, beta: [{ ...b, source: { kind: 'template', templateId: 'direWolf' } }] },
      { autoAi: false },
    );
    const { a: anchor, b: wolf } = s.getState().entities;
    if (!anchor || !wolf) throw new Error();
    expect(findPath(s.map, anchor.pos, wolf.pos, { radius: footprintRadius(wolf.size) })).not.toBeNull();
    s.dispose();
  });
  it('replays the AI counterspell decline before the Hurl Through Hell prompt on Eldritch Blast', () => {
    const draft = createDefaultDraft('warlock', bundle, { level: 16, subclassId: 'fiend' });
    const s = createBattleSession(
      {
        ...config,
        arenaId: 'academyHall',
        alpha: [{ ...a, source: { kind: 'custom', draft } }],
        beta: [{ ...b, source: { kind: 'template', templateId: 'imperialEclipseEmperor' } }],
      },
      { autoAi: false },
    );
    const state = structuredClone(s.getState());
    const { a: caster, b: emperor } = state.entities;
    if (!caster || !emperor || !state.combat) throw Error();
    state.combat.turn.actorId = caster.id;
    state.rng.bias = 'max';
    caster.pos = { x: 8, y: 0, z: 8 };
    emperor.pos = { x: 8, y: 0, z: 13 };
    caster.reactionPolicy.hurlThroughHell = 'ask';
    emperor.reactionPolicy.counterspell = 'ask';
    expect(emperor.reactions).toContain('counterspell');
    const first = applySessionCommand(
      state,
      { t: 'useAction', actor: caster.id, action: 'eldritchBlast', targets: { entities: ['b', 'b', 'b'] } },
      s.content,
      s.map,
    );
    if (!first.ok) throw Error(JSON.stringify(first.reasons));
    expect(first.state.pendingReaction?.reaction).toBe('hurlThroughHell');
    const cmd = chooseAiReaction(first.state, s.content, s.map, { anyController: true });
    if (!cmd) throw Error('Expected Hurl Through Hell decision');
    const resumed = applySessionCommand(first.state, cmd, s.content, s.map);
    expect(resumed.ok).toBe(true);
    s.dispose();
  });
  it('keeps the original Beta squad and victory perspective when its only member is dominated', () => {
    const s = createBattleSession(
      { ...config, mode: 'pvp', localPlayerId: 'p2', beta: [{ ...b, controller: 'p2' }] },
      { autoAi: false },
    );
    const state = structuredClone(s.getState());
    const unit = state.entities.b;
    if (!unit) throw Error();
    expect(s.vm.party().members.map((m) => m.id)).toEqual(['b']);
    unit.statuses.push({
      id: 'dom',
      statusId: 'dominated',
      sourceId: 'a',
      duration: 'permanent',
      appliedSeq: 1,
      params: { origController: 'p2', origFaction: 'hostile', spellLevel: 8 },
    });
    unit.faction = 'party';
    unit.controller = 'p1';
    s.debug.load(state);
    expect(s.vm.party().members.map((m) => m.id)).toEqual(['b']);
    expect(s.vm.party().leader).toBe('b');
    const { combat: _combat, ...ended } = state;
    s.debug.load({ ...ended, mode: 'ended', flags: { ...state.flags, 'scene.outcome': 'betaVictory' } });
    expect(s.vm.endScreen()?.outcome).toBe('victory');
    s.dispose();
  });
  it('counts available attacks before starting, during and after a fighter Attack action', () => {
    const draft = createDefaultDraft('fighter', bundle, { level: 16 });
    const s = createBattleSession(
      { ...config, alpha: [{ ...a, source: { kind: 'custom', draft } }] },
      { autoAi: false },
    );
    const state = structuredClone(s.getState());
    if (!state.combat) throw Error();
    for (const [actionUsed, attacksLeft, left] of [
      [0, 0, 3],
      [1, 2, 2],
      [1, 0, 0],
    ] as const) {
      Object.assign(state.combat.turn, { actorId: 'a', actionUsed, attacksLeft });
      s.debug.load(structuredClone(state));
      expect(s.vm.resources('a').attacks).toEqual({ left, max: 3 });
    }
    s.dispose();
  });
  it('shows the same Beta win from each local perspective', () => {
    const duel: BattleConfig = { ...config, mode: 'pvp', beta: [{ ...b, controller: 'p2' }] };
    const alpha = createBattleSession({ ...duel, localPlayerId: 'p1' }, { autoAi: false });
    const beta = createBattleSession({ ...duel, localPlayerId: 'p2' }, { autoAi: false });
    const state = structuredClone(beta.getState());
    if (!state.entities.a || !state.combat) throw new Error();
    state.entities.a.life.state = 'dead';
    const actor = state.combat.turn.actorId;
    const active = actor === 'a' ? alpha : beta;
    active.debug.load(state);
    expect(active.send({ t: 'endTurn', actor }).ok).toBe(true);
    expect(active.getState().flags['scene.outcome']).toBe('betaVictory');
    (active === alpha ? beta : alpha).debug.load(active.getState());
    expect(beta.vm.party().leader).toBe('b');
    expect(beta.vm.endScreen()).toMatchObject({ outcome: 'victory', title: { key: 'ui.log.combatEnded.victory' } });
    expect(alpha.vm.endScreen()?.outcome).toBe('defeat');
    alpha.dispose();
    beta.dispose();
  });
  it('validates input and keeps bundle registries separate in PvE', () => {
    for (const change of [
      { arenaId: 'oops' },
      { seed: ' ' },
      { alpha: [] },
      { beta: [{ ...b, slotId: 'a' }] },
      { beta: [{ ...b, source: { kind: 'template' as const, templateId: 'unknown' } }] },
    ])
      expect(validateBattleConfig({ ...config, ...change }, bundle).ok).toBe(false);
    const s = createBattleSession(config, { autoAi: false });
    expect(s.getState().mode).toBe('combat');
    expect(s.getState().entities.b?.controller).toBe('ai');
    expect(s.appearances.a).toEqual(hero.appearance);
    const key = String(s.getState().entities.a?.name);
    expect(s.content.loc.ru[key]).toBe('Knight');
    expect(s.content.loc.en[key]).toBe('Knight');
    expect(bundle.loc.en[key]).toBeUndefined();
    s.dispose();
  });
  it('hotseat switches input/VM to hostile p2, previews and resolves a ranged shot against p1', () => {
    const s = createBattleSession(
      { ...config, mode: 'pvp', beta: [{ ...a, slotId: 'b', team: 'beta', controller: 'p2' }] },
      { autoAi: false },
    );
    if (s.input.actor === 'b') s.input.endTurn();
    expect(s.input.actor).toBe('a');
    expect(s.send({ t: 'useAction', actor: 'a', action: 'dodge', targets: {} }).ok).toBe(true);
    s.input.endTurn();
    expect(s.input.actor).toBe('b');
    expect(s.vm.hotbar('b').endTurn).toMatchObject({ enabled: true, visible: true });
    expect(s.vm.portrait('b')?.isTurn).toBe(true);
    expect(s.vm.resources('b').isTurn).toBe(true);
    s.input.pointerMove({ entity: 'a' });
    expect(s.vm.hoverInfo()?.actor).toBe('b');
    expect(s.vm.hoverInfo()?.action?.choice.action).toBe('rangedAttack');
    const result = s.send({ t: 'useAction', actor: 'b', action: 'rangedAttack', targets: { entities: ['a'] } });
    expect(result.ok ? [] : result.reasons).toEqual([]);
    s.input.endTurn();
    expect(s.input.actor).toBe('a');
    s.dispose();
  });
  it('co-op keeps both players on alpha, only the configured player can issue commands', () => {
    const s = createBattleSession(
      { ...config, mode: 'coop', localPlayerId: 'p1', alpha: [a, { ...a, slotId: 'friend', controller: 'p2' }] },
      { autoAi: false },
    );
    expect(s.getState().party.members).toEqual(['a', 'friend']);
    expect(s.getState().entities.friend?.controller).toBe('p2');
    expect(s.vm.hotbar('friend').endTurn.visible).toBe(false);
    expect(s.send({ t: 'endTurn', actor: 'friend' }).ok).toBe(false);
    s.dispose();
  });
  it('runs spectate deterministically to victory', async () => {
    async function run() {
      const s = createBattleSession({ ...config, mode: 'spectate', alpha: [{ ...a, controller: 'ai' }] });
      expect(s.input.actor).toBeUndefined();
      await new Promise<void>((resolve) =>
        s.subscribe((state) => {
          if (state.mode !== 'combat' || (state.combat?.round ?? 0) > 30) {
            s.setAutoAi?.(false);
            resolve();
          }
        }),
      );
      expect(s.getState().flags['scene.outcome']).toBe('victory');
      const json = JSON.stringify(s.getState());
      s.dispose();
      return json;
    }
    expect(await run()).toBe(await run());
  });
});
