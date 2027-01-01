import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import { applyCommand, compileMap, createInitialState, newTurnState } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { buildBattleScenario, createSession, ECHO_EPISODES, type EchoEpisode, echoTransition } from '../src';

const content = loadBundle(STAGE0_PACKS);

function echo(id: EchoEpisode) {
  const scenario = content.scenarios[id];
  const def = scenario && content.maps[scenario.mapId];
  if (!scenario || !def) throw Error(id);
  const map = compileMap(def);
  const state = createInitialState({ content, map, scenario, seed: 'echo-guards' });
  delete state.dialogue;
  state.mode = 'exploration';
  return { state, map };
}

describe('Echo episode continuity', () => {
  it('keeps independent copies of custom house rules across both transitions', () => {
    const { state } = echo(ECHO_EPISODES[0]);
    state.houseRules.jumpAsBonusAction = false;
    state.houseRules.karmicDice = true;
    state.mode = 'ended';
    state.flags = { 'scene.outcome': 'victory', 'w3.campClosed.archive': true, 'w3.savedLens': true };
    const orrery = echoTransition(state, content);
    expect(orrery.houseRules).toEqual(state.houseRules);
    expect(orrery.houseRules).not.toBe(state.houseRules);
    delete orrery.dialogue;
    orrery.mode = 'ended';
    orrery.flags['scene.outcome'] = 'victory';
    orrery.flags['w3.relayRead'] = true;
    const forge = echoTransition(orrery, content);
    expect(forge.houseRules).toEqual(state.houseRules);
    expect(forge.houseRules).not.toBe(orrery.houseRules);
  });

  it.each([
    [ECHO_EPISODES[0], 'archive'],
    [ECHO_EPISODES[2], 'forge'],
  ] as const)('excludes dead companions from %s camp choices and rejects stale commands', (id, campId) => {
    const { state, map } = echo(id);
    state.flags['w3.campReady'] = campId;
    for (const id of ['teamA_2', 'teamA_3', 'teamA_4']) {
      const companion = state.entities[id];
      expect.assert(companion);
      companion.life.state = 'dead';
      companion.hp.current = 0;
    }
    const rest = applyCommand(state, { t: 'rest', kind: 'short', campId }, content, map);
    expect.assert(rest.ok);
    const session = createSession({ saveState: rest.state, content, autoAi: false });
    try {
      expect(session.vm.dialogue()?.options.map((o) => o.id)).toEqual(['quiet']);
      for (const optionId of ['riya', 'leon', 'selena']) {
        expect(applyCommand(rest.state, { t: 'dialogueChoose', optionId }, content, map)).toMatchObject({
          ok: false,
          reasons: [{ code: 'noOption' }],
        });
      }
      expect(applyCommand(rest.state, { t: 'dialogueChoose', optionId: 'quiet' }, content, map).ok).toBe(true);
    } finally {
      session.dispose();
    }
  });
});

function jumpSession(action: string) {
  const { state, content } = buildBattleScenario({
    arenaId: 'academyHall',
    seed: 'jump-warning',
    preset: 'sakura',
    mode: 'pve',
    houseRules: { jumpAsBonusAction: action === 'jumpBonus' },
    alpha: [{ slotId: 'hero', team: 'alpha', controller: 'p1', source: { kind: 'template', templateId: 'kairen' } }],
    beta: [{ slotId: 'foe', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'bandit' } }],
  });
  const { hero, foe } = state.entities;
  if (!hero || !foe || !state.combat) throw Error('missing jump fixture');
  hero.pos = { x: 18.25, y: 0, z: 5.25 };
  foe.pos = { x: 18.25, y: 0, z: 3.75 };
  foe.controller = 'p2';
  foe.reactions = ['opportunityAttack'];
  foe.reactionPolicy.opportunityAttack = 'ask';
  state.combat.index = state.combat.order.findIndex((o) => o.entityId === hero.id);
  state.combat.turn = newTurnState(state, hero.id, content);
  const session = createSession({ saveState: state, content, autoAi: false });
  session.input.beginAction({ action }, hero.id);
  return session;
}

it.each(['jump', 'jumpBonus'])('%s previews the actual opportunity attack without charging a walk', (action) => {
  const session = jumpSession(action);
  try {
    const pick = { point: { x: 18.25, y: 0, z: 8.25 } };
    session.input.pointerMove(pick);
    const { path, markers } = session.input.overlay;
    expect(markers).toContainEqual({ kind: 'jumpArc', at: pick.point });
    expect(path?.warnOA).toHaveLength(1);
    expect(session.vm.hoverInfo()).toMatchObject({
      valid: true,
      oaCount: 1,
      warnings: [{ kind: 'opportunityAttack', entities: ['foe'], at: path?.warnOA }],
    });
    expect(session.vm.hoverInfo()?.path).toBeUndefined();
    session.input.pointerMove({ point: { x: 19.25, y: 0, z: 5.25 } });
    expect(session.vm.hoverInfo()).toMatchObject({ valid: true, oaCount: 0, warnings: [] });
    expect(session.input.overlay.path?.warnOA).toEqual([]);
    session.input.pointerMove({ point: { x: 18.25, y: 0, z: 15.25 } });
    expect(session.vm.hoverInfo()).toMatchObject({
      valid: false,
      warnings: expect.not.arrayContaining([expect.objectContaining({ kind: 'opportunityAttack' })]),
    });
    expect(session.input.overlay.path).toBeUndefined();
    session.input.pointerDown(pick, 'left');
    expect(session.getState().pendingReaction).toMatchObject({ who: 'foe', reaction: 'opportunityAttack' });
  } finally {
    session.dispose();
  }
});

it.each([
  ['hornedAbyssalFiend', 'horned-abyssal-fiend'],
  ['arcaneArchon', 'arcane-archon'],
  ['titanIronGolem', 'titan-iron-golem'],
  ['archmageOfEclipse', 'archmage-of-eclipse'],
])('%s uses its own boss portrait', (id, portrait) => {
  expect(content.creatures[id]?.portrait).toBe(portrait);
});
