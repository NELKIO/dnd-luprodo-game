import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import { newTurnState } from '@luprodo/rules';
import { expect, it } from 'vitest';
import { type BattleConfig, buildBattleScenario, chooseAiCommand, createArchetypeDraft } from '../src';
import { applyWithAiReactions } from '../src/ai/brain';
import { scoreCandidates } from '../src/ai/score';

const bundle = loadBundle(STAGE0_PACKS);
const heroes = ['classWizard', 'classFighter', 'classCleric', 'classRogue'] as const;
// Freeze the original v0 rosters so a change in matchmaking cannot hide a stall.
const fixtures = [
  { seed: 'audit:13-13', level: 13, size: 2, escorts: [] },
  {
    seed: 'audit:12-12-12-12',
    level: 12,
    size: 4,
    escorts: ['abyssalArchmage', 'primordialBehemoth', 'stoneGargoyle'],
  },
  { seed: 'unit:archmageOfEclipse', level: 14, size: 2, escorts: [] },
];
function fixture({ seed, level, size, escorts }: (typeof fixtures)[number]) {
  const config: BattleConfig = {
    arenaId: 'trialCourtyard',
    mode: 'spectate',
    preset: 'sakura',
    seed,
    alpha: heroes.slice(0, size).map((id, i) => ({
      slotId: `hero_${i}`,
      team: 'alpha',
      controller: 'ai',
      source: { kind: 'custom', draft: createArchetypeDraft(id, bundle, { level }) },
    })),
    beta: ['archmageOfEclipse', ...escorts].map((templateId, i) => ({
      slotId: seed.startsWith('unit:') ? 'boss' : `beta_auto_0_${i + 1}`,
      team: 'beta',
      controller: 'ai',
      source: { kind: 'template', templateId },
    })),
  };
  return buildBattleScenario(config);
}
it('dismisses an unproductive enclosure after two rounds, not on the first turn', () => {
  const first = fixtures[0];
  if (!first) throw Error('missing fixture');
  const { state, content, map } = fixture(first);
  let s = state;
  for (let i = 0; i < 30 && s.combat; i++) {
    const cmd = chooseAiCommand(s, s.combat.turn.actorId, content, map);
    const result = applyWithAiReactions(s, cmd, content, map);
    if (!result.ok) throw Error('invalid command');
    s = result.state;
    if (cmd.t !== 'useAction' || cmd.action !== 'wallOfIce' || !s.combat) continue;
    const owner = cmd.actor;
    const round = s.combat.round;
    expect(s.entities[owner]?.grantedActions?.some((g) => g.action === 'releaseWall')).toBe(true);
    for (let n = 0; n < 12 && s.combat; n++) {
      const actor = s.combat.turn.actorId;
      if (actor === owner && s.combat.round > round) {
        const move = chooseAiCommand(s, owner, content, map);
        if (s.combat.round === round + 1) expect(move).not.toMatchObject({ action: 'releaseWall' });
        else {
          expect(move).toMatchObject({ t: 'useAction', action: 'releaseWall' });
          const end = applyWithAiReactions(s, move, content, map);
          if (!end.ok) throw Error('release rejected');
          expect(end.state.entities[owner]?.concentration).toBeUndefined();
          expect(end.state.hazards.some((h) => h.concentrationOf === owner)).toBe(false);
          expect(end.state.combat?.turn.actionUsed).toBe(0);
          return;
        }
      }
      const pass = applyWithAiReactions(s, { t: 'endTurn', actor }, content, map);
      if (!pass.ok) throw Error('end rejected');
      s = pass.state;
    }
  }
  throw Error('no release opportunity');
});
it('prefers Gore for a vulnerable standing caster but not an already prone target', () => {
  const { state, content, map } = buildBattleScenario({
    arenaId: 'trialCourtyard',
    mode: 'spectate',
    preset: 'sakura',
    seed: 'mino:10:0',
    alpha: [
      {
        slotId: 'mage',
        team: 'alpha',
        controller: 'ai',
        source: { kind: 'custom', draft: createArchetypeDraft('classWizard', bundle, { level: 10 }) },
      },
    ],
    beta: [
      { slotId: 'mino', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'minotaurCharger' } },
    ],
  });
  const mage = state.entities.mage,
    mino = state.entities.mino;
  if (!state.combat || !mage || !mino) throw Error('missing duel');
  mage.pos = { x: 6.5, y: 0, z: 9 };
  mino.pos = { x: 5, y: 0, z: 9 };
  state.combat.index = state.combat.order.findIndex((x) => x.entityId === 'mino');
  state.combat.turn = newTurnState(state, 'mino', content);
  const opener = chooseAiCommand(state, 'mino', content, map);
  const prepared = applyWithAiReactions(state, opener, content, map);
  if (!prepared.ok) throw Error('opener rejected');
  const attack = () =>
    scoreCandidates(state, 'mino', content, map)
      .filter((c) => c.cmd.t === 'useAction' && c.cmd.action.startsWith('minotaur'))
      .sort((a, b) => b.score - a.score)[0]?.cmd;
  expect(attack()).toMatchObject({ action: 'minotaurGore' });
  const strike =
    opener.t === 'useAction' && opener.action === 'recklessAttack'
      ? chooseAiCommand(prepared.state, 'mino', content, map)
      : opener;
  expect(strike).toMatchObject({ action: 'minotaurGore' });
  mage.statuses.push({
    id: 'test',
    statusId: 'prone',
    duration: 'permanent',
    sourceId: mino.id,
    appliedSeq: state.seq,
  });
  expect(attack()).toMatchObject({ action: 'minotaurGreataxe' });
});
it.each(fixtures)(
  'breaks the ice stalemate in $seed',
  (fixtureData) => {
    const { seed } = fixtureData;
    const { state, content, map } = fixture(fixtureData);
    let s = state,
      round = 0,
      gap = 0,
      longest = 0,
      commands = 0,
      casts = 0,
      breaches = 0,
      releases = 0;
    while (s.combat && s.combat.round <= 45 && commands++ < 600) {
      round = s.combat.round;
      const cmd = chooseAiCommand(s, s.combat.turn.actorId, content, map);
      if (cmd.t === 'useAction' && cmd.action === 'wallOfIce') casts++;
      if (cmd.t === 'useAction' && cmd.targets.props?.some((id) => s.hazards.some((h) => h.id === id))) breaches++;
      if (cmd.t === 'useAction' && cmd.action === 'releaseWall') releases++;
      const result = applyWithAiReactions(s, cmd, content, map);
      if (!result.ok) throw Error(JSON.stringify({ cmd, reasons: result.reasons }));
      if (result.events.some((e) => e.t === 'damage' || (e.t === 'prop' && e.change.hp !== undefined))) gap = 0;
      else longest = Math.max(longest, ++gap);
      s = result.state;
    }
    const label = JSON.stringify({ seed, round, longest, commands, casts, breaches, releases });
    expect(breaches + releases, label).toBeGreaterThan(0);
    expect(s.combat, label).toBeUndefined();
    expect(casts, label).toBeGreaterThan(0);
    expect(round, label).toBeLessThan(45);
    expect(longest, label).toBeLessThan(30);
  },
  60000,
);
