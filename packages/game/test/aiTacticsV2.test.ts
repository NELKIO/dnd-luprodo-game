import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import {
  compileMap,
  createInitialState,
  creatureDistance,
  type GameState,
  newTurnState,
  type ReactionPrompt,
  touchesHazard,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { type AiDifficulty, applyWithAiReactions, chooseAiCommand, evaluateAiReaction } from '../src/ai/brain';
import { areaTargets } from '../src/rulesAdapter';

const content = loadBundle(STAGE0_PACKS);
const pos = (x: number, z: number) => ({ x, y: 0, z });

/** 16×12 клеток по 1,5 м. Настоящие шаблоны, экономика, обзор и применение команд. */
function arena(templateId = 'bandit', count = 2) {
  const party = Array.from({ length: count }, (_, i) => ({
    spawnId: `foe${i}`,
    templateId: 'bandit',
    controller: 'p1' as const,
  }));
  const npcs = ['actor', 'ally'].map((spawnId) => ({
    spawnId,
    templateId: spawnId === 'actor' ? templateId : 'bandit',
    faction: 'hostile' as const,
  }));
  const map = compileMap({
    id: 'aiArena',
    name: 'aiArena',
    size: { w: 24, d: 18 },
    cell: 0.5,
    brushes: [],
    props: [],
    zones: [],
    lighting: { timeOfDay: 'day', sunDir: pos(0, 1) },
    spawns: [...npcs, ...party].map(({ spawnId, templateId }, i) => ({
      id: spawnId,
      entityTemplate: templateId,
      faction: i < 2 ? 'hostile' : 'party',
      facing: 0,
      pos: i === 0 ? pos(4, 9) : i === 1 ? pos(11, 9) : pos(13 + Math.floor((i - 2) / 4) * 2, 8 + ((i - 2) % 4) * 2),
    })),
  });
  const s = createInitialState({
    seed: 'ai-v2',
    content,
    map,
    scenario: {
      id: 'aiArena',
      mapId: map.def.id,
      party,
      npcs,
      encounters: {},
      dialogues: [],
    },
  });
  const { actor, ally, foe0, foe1 } = s.entities;
  if (!actor || !ally || !foe0 || !foe1) throw Error('arena spawns');
  for (const c of Object.values(s.entities)) if (c.templateId === 'bandit') c.hp = { current: 80, max: 80, temp: 0 };
  s.mode = 'combat';
  s.combat = {
    round: 1,
    index: 0,
    turn: newTurnState(s, actor.id, content),
    order: [actor.id, ally.id, ...party.map((p) => p.spawnId)].map((entityId, i) => ({
      entityId,
      initiative: 20 - i,
      tiebreak: 0,
    })),
  };
  const choose = (difficulty?: AiDifficulty, state: GameState = s) =>
    chooseAiCommand(state, actor.id, content, map, difficulty);
  const cast = (...actions: string[]) => {
    actor.classes = [{ classId: 'wizard', level: 8 }];
    actor.abilities.int = 18;
    actor.resources.spellSlot = { current: 6, max: 6, byLevel: [2, 2, 2] };
    actor.actions = [...actions, 'fireBolt'];
  };
  return { s, map, actor, ally, foe0, foe1, choose, cast };
}

describe('Tactics 2.0', () => {
  it('Fireball: смещает центр дальше 2 м, обе цели в зоне, союзник и маг снаружи', () => {
    const { s, map, actor, ally, cast, choose } = arena();
    cast('fireball');
    const cmd = choose();
    expect(cmd).toMatchObject({ t: 'useAction', action: 'fireball' });
    const t = content.actions.fireball?.targeting;
    if (cmd.t !== 'useAction' || t?.type !== 'area') throw Error('fireball');
    expect(areaTargets(s, actor, t, { point: pos(13, 9) }, { content, map })?.targets).toContain(ally.id);
    expect(areaTargets(s, actor, t, cmd.targets, { content, map })?.targets).toEqual(['foe0', 'foe1']);
    expect(choose('tactician')).toEqual(cmd);
    expect(choose('novice')).not.toMatchObject({ action: 'fireball' });
  });

  it.each(['holdPerson', 'spiritGuardians'])(
    'master фокусирует все дротики на %s, novice — на ближайшем противнике',
    (actionId) => {
      const { s, foe0, foe1, choose, cast } = arena();
      cast('magicMissile');
      foe0.pos = pos(9, 6);
      foe1.concentration = { actionId, statusIds: [] };
      const before = structuredClone(s);
      for (const difficulty of ['novice', 'master'] as const) {
        const target = difficulty === 'master' ? foe1 : foe0;
        const cmd = choose(difficulty);
        expect(cmd).toMatchObject({
          t: 'useAction',
          action: 'magicMissile',
          targets: { entities: Array(3).fill(target.id) },
        });
        expect(choose(difficulty)).toEqual(cmd);
        expect(
          choose(difficulty, { ...s, entities: Object.fromEntries(Object.entries(s.entities).reverse()) }),
        ).toEqual(cmd);
      }
      expect(s).toEqual(before);
    },
  );

  it.each(['pim', 'scout'])(
    '%s: уходит из-под удара, не возвращается в ближний бой и не приземляется в огонь',
    (template) => {
      const { s, map, actor, foe0, choose } = arena(template);
      foe0.pos = pos(5.5, 9);
      s.hazards.push({ id: 'hot', hazard: 'fire', radius: 2.5, center: pos(4, 3) });
      const cmd = choose();
      expect(cmd).toMatchObject({ t: 'useAction', action: template === 'pim' ? 'mistyStep' : 'disengage' });
      const result = applyWithAiReactions(s, cmd, content, map);
      if (!result.ok) throw Error('escape failed');
      let next = result.state;
      if (template === 'scout') {
        const move = choose(undefined, next);
        expect(move.t).toBe('moveTo');
        const walked = applyWithAiReactions(next, move, content, map);
        if (!walked.ok) throw Error('walk failed');
        next = walked.state;
        expect(choose(undefined, next).t).toBe('endTurn');
      }
      const body = next.entities[actor.id];
      if (!body) throw Error('lost actor');
      expect(creatureDistance(body, foe0)).toBeGreaterThan(1.5);
      expect(next.hazards.some((h) => touchesHazard(body, body.pos, h, content, next))).toBe(false);
      expect(body.hp.current).toBe(actor.hp.current);
    },
  );

  it('Shield и Parry работают только до новой границы КД, не на промахе или крите', () => {
    const { s, map, actor, foe0 } = arena('pim');
    const react = (reaction: string, total: number, crit = false) => {
      const prompt: ReactionPrompt = {
        id: 'ac',
        who: actor.id,
        reaction,
        window: 'afterRoll',
        trigger: {
          actor: foe0.id,
          target: actor.id,
          roll: {
            id: 'hit',
            kind: 'attack',
            who: foe0.id,
            against: actor.id,
            total,
            target: { kind: 'AC', value: 15 },
            outcome: crit ? 'critSuccess' : total >= 15 ? 'success' : 'failure',
            d20: [crit ? 20 : 12],
            kept: crit ? 20 : 12,
            mode: 'normal',
            mods: [],
          },
        },
      };
      return evaluateAiReaction(s, prompt, content, map, 'master').accept;
    };
    expect(react('shield', 14)).toBe(false);
    expect(react('shield', 19)).toBe(true);
    expect(react('shield', 20)).toBe(false);
    expect(react('shield', 19, true)).toBe(false);
    expect(react('parry', 16)).toBe(true);
    expect(react('parry', 17)).toBe(false);
  });

  it('master сохраняет Counterspell для контроля, массового урона или спасения павшего', () => {
    const { s, map, actor, foe0, foe1 } = arena('dreadLichSovereign');
    const counter = (action: string) =>
      evaluateAiReaction(
        s,
        {
          id: 'counter',
          who: actor.id,
          reaction: 'counterspell',
          window: 'beforeAction',
          options: ['3', '5'],
          trigger: { actor: foe0.id, target: foe1.id, action },
        },
        content,
        map,
        'master',
      );
    expect(counter('fireBolt').accept).toBe(false);
    expect(counter('healingWord').accept).toBe(false);
    expect(counter('fireball')).toEqual({ accept: true, option: '3' });
    expect(counter('holdPerson').accept).toBe(true);
    foe1.hp.current = 0;
    foe1.life.state = 'downed';
    expect(counter('healingWord').accept).toBe(true);
  });

  it('клирик возвращает павшего союзника в бой через Healing Word, сохраняя действие', () => {
    const { s, map, ally, choose } = arena('tamir');
    ally.life.state = 'downed';
    ally.hp.current = 0;
    const cmd = choose();
    expect(cmd).toMatchObject({ t: 'useAction', action: 'healingWord', targets: { entities: [ally.id] } });
    const result = applyWithAiReactions(s, cmd, content, map);
    if (!result.ok) throw Error('healing failed');
    expect(result.state.entities[ally.id]?.life.state).toBe('alive');
    expect(result.state.combat?.turn).toMatchObject({ bonusUsed: true, actionUsed: 0 });
  });

  it('L15 lich: полный ход на арене 16×12 с 12 участниками ограничен по времени и числу команд', () => {
    const { s, map, choose } = arena('dreadLichSovereign', 10);
    const run = (initial: GameState = s) => {
      let state = initial;
      const commands = [];
      for (let i = 0; i < 8; i++) {
        const cmd = choose('master', state);
        commands.push(cmd);
        if (cmd.t === 'endTurn') return commands;
        const result = applyWithAiReactions(state, cmd, content, map, 'master');
        if (!result.ok) throw Error('invalid command');
        state = result.state;
      }
      throw Error('turn loop');
    };
    const replay = run();
    const reordered = { ...s, entities: Object.fromEntries(Object.entries(s.entities).reverse()) };
    expect(run(reordered)).toEqual(replay);
    expect(replay.some((cmd) => cmd.t === 'useAction' && (cmd.slotLevel ?? 0) >= 6)).toBe(true);
    const start = performance.now();
    for (let i = 0; i < 3; i++) expect(run()).toEqual(replay);
    const ms = (performance.now() - start) / 3;
    console.info(`AI L15: ${ms.toFixed(1)} ms/turn, ${replay.length} commands`);
    expect(ms).toBeLessThan(250);
  });
});
