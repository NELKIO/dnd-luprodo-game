import { readFileSync } from 'node:fs';
import {
  applyCommand,
  type Command,
  canLand,
  compileMap,
  createInitialState,
  createRng,
  type GameEvent,
  type GameState,
  hasLineOfSight,
  isGameState,
  ownActions,
  rollDie,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { astralBridge, loadBundle, STAGE0_PACKS, validateBundle } from '../src';

const content = loadBundle(STAGE0_PACKS);
function required<T>(value: T | undefined): T {
  if (value === undefined) throw Error('Missing tournament fixture');
  return value;
}
const scenario = required(content.scenarios['stage0-tournament']);
const map = compileMap(required(content.maps[scenario.mapId]));
const heroes = ['kairen', 'ilvera', 'tamir', 'pim'];
const rivals = ['rivalCaptain', 'rivalMage', 'rivalCleric', 'rivalArcher'];
const start = (seed: string) => createInitialState({ seed, scenario, content, map });

function run(state: GameState, cmd: Command) {
  const r = applyCommand(state, cmd, content, map);
  if (!r.ok) throw Error(`${JSON.stringify(cmd)}: ${JSON.stringify(r.reasons)}`);
  return r;
}

function choose(seed: string, optionId: string) {
  let s = start(seed);
  expect(s.dialogue).toMatchObject({ dialogueId: 'tournament_intro', npc: 'arbiterHorven', actor: 'teamA_1' });
  const intro = required(content.dialogues.tournament_intro);
  const speakers = new Set<string>();
  for (let i = 0; i < 16 && s.dialogue; i++) {
    const node = required(intro.nodes[s.dialogue.nodeId]);
    if (node.kind === 'choice') {
      expect(node.options.map((o) => o.id)).toEqual(['insight', 'honor', 'fight']);
      break;
    }
    if (node.kind !== 'line') throw Error('Expected opening line');
    if (node.speaker !== 'narrator') speakers.add(required(s.entities[node.speaker]).templateId);
    s = run(s, { t: 'dialogueContinue' }).state;
  }
  expect(speakers).toEqual(new Set([...heroes, ...rivals, 'arbiterHorven']));
  const result = run(s, { t: 'dialogueChoose', optionId });
  if (optionId === 'fight') return result;
  const approach = required(intro.nodes[required(result.state.dialogue).nodeId]);
  if (approach.kind !== 'choice') throw Error('Expected choice of skill');
  expect(approach.options.map((o) => o.id)).toEqual(
    optionId === 'insight' ? ['observe', 'arcana'] : ['persuade', 'intimidate'],
  );
  return result;
}

// Stand the opponents down on their turns. Play the entire fight through the engine, including
// initiative, ranges, attack rolls, spell slots, elimination and the return to exploration.
function win(state: GameState) {
  let s = state;
  const events: GameEvent[] = [];
  for (let turn = 0; s.combat && turn < 240; turn++) {
    const actor = s.combat.turn.actorId;
    const target = required(Object.values(s.entities).find((c) => c.faction === 'hostile' && c.life.state === 'alive'));
    const attack = actor === 'teamA_2' ? 'rangedAttack' : actor === 'teamA_4' ? 'fireBolt' : undefined;
    if (actor === 'teamA_2' && required(s.entities[actor]).pos.x < 12) {
      // The eastern formation starts outside shortbow range. Advance along the bridge before firing.
      s = run(s, { t: 'moveTo', actor, dest: { x: 13.25, y: 0, z: 14.75 } }).state;
    }
    if (attack) {
      const missile = actor === 'teamA_4' && s.entities[actor]?.resources.spellSlot?.byLevel?.[0];
      const r = run(s, {
        t: 'useAction',
        actor,
        action: missile ? 'magicMissile' : attack,
        targets: { entities: Array(missile ? 3 : 1).fill(target.id) },
        ...(missile ? { slotLevel: 1 } : {}),
      });
      s = r.state;
      events.push(...r.events);
    }
    if (s.combat) s = run(s, { t: 'endTurn', actor }).state;
  }
  expect(events).toContainEqual(expect.objectContaining({ t: 'combatEnded', result: 'victory' }));
  expect(s.mode).toBe('exploration');
  return s;
}

describe('Trial Chapter 1: Tournament Finals (stage0-tournament)', () => {
  it('uses the original hero templates, four level-three finalists and one protected referee', () => {
    const s = start('roster');
    expect(isGameState(s)).toBe(true);
    expect(s.mapId).toBe('astralBridge');
    expect(s.party.members).toEqual(['teamA_1', 'teamA_2', 'teamA_3', 'teamA_4']);
    expect(s.party.members.map((id) => s.entities[id]?.templateId)).toEqual(heroes);
    expect(Object.keys(s.entities)).toHaveLength(9);
    expect(s.entities.arbiterHorven).toMatchObject({ faction: 'neutral', portrait: 'horven-dol' });
    expect(content.creatures.arbiterHorven?.kind).toBe('npc');
    const enemies = Object.values(s.entities).filter((c) => c.faction === 'hostile');
    expect(enemies.map((e) => e.templateId)).toEqual(rivals);
    expect(new Set(enemies.map((e) => e.modelKey)).size).toBe(4);
    const hp = enemies.reduce((sum, e) => sum + e.hp.max, 0);
    expect(hp).toBeGreaterThanOrEqual(85);
    expect(hp).toBeLessThanOrEqual(110);
    for (const c of Object.values(s.entities)) {
      if (c.faction === 'neutral') continue;
      expect(c.classes[0]?.level).toBe(3);
      expect(ownActions(s, c, content)).toContain('search');
      expect(c.pos).toEqual(astralBridge.spawns.find((p) => p.id === c.id)?.pos);
    }
    expect(s.entities.teamB_5?.pos.y).toBeGreaterThan(0);
    expect(s.entities.teamB_4?.actions).toEqual(expect.arrayContaining(['healingWord', 'bless']));
    for (const spawn of map.def.spawns) expect(canLand(map, spawn.pos, 0.5), spawn.id).toBe(true);
    const east = map.def.spawns.filter((p) => p.id.startsWith('teamB_'));
    expect(east).toHaveLength(6);
    for (const hero of s.party.members) {
      const pos = required(s.entities[hero]).pos;
      for (const b of east) expect(hasLineOfSight(map, pos, b.pos), `${hero} -> ${b.id}`).toBe(true);
    }
    expect(map.def.zones.find((z) => z.id === 'tournamentClear')?.poly).toEqual(
      astralBridge.zones.find((z) => z.kind === 'cameraBounds')?.poly,
    );
  });

  it('resolves every portrait in both art sets and all RU/EN lines, checks, rewards and notes', () => {
    const art = JSON.parse(
      readFileSync(new URL('../../../apps/web/public/assets/art/index.json', import.meta.url), 'utf8'),
    ) as Record<string, { key: string }[]>;
    const portraits = Object.values(start('art').entities).map((c) => c.portrait);
    expect(new Set(portraits).size).toBe(9);
    for (const style of ['painted', 'manhwa']) {
      const keys = required(art[`portraits/${style}`]).map((p) => p.key);
      for (const portrait of portraits) expect(keys).toContain(portrait);
    }
    const keys = ['tournamentInsight', 'tournamentHonor', 'tournamentChampion'].map((f) => `ui.end.note.${f}`);
    for (const id of scenario.dialogues) {
      for (const node of Object.values(required(content.dialogues[id]).nodes)) {
        if ('text' in node && node.text) keys.push(node.text);
        if (node.kind === 'choice') keys.push(...node.options.map((o) => o.text));
      }
    }
    for (const table of Object.values(content.loc)) {
      for (const key of keys) expect(table[key]?.trim(), key).toBeTruthy();
      for (const [i, id] of ['tournament', 'caravan', 'new'].entries())
        expect(table[`ui.hub.${id}`]).toContain(`${i + 1}:`);
    }
    expect(validateBundle(content)).toEqual({ errors: [], warnings: [] });
  });

  it('restores a charge spent to turn a failed check into a success', () => {
    let s = choose('cup', 'insight').state;
    s = run(s, { t: 'dialogueChoose', optionId: 'observe' }).state;
    const roller = required(s.dialogue?.lastCheck).roll.who;
    expect(roller).not.toBe(s.party.leader);
    s = run(s, { t: 'useInspiration' }).state;
    expect(s.dialogue?.lastCheck?.roll.who).toBe(roller);
    expect(s.entities[roller]?.resources.heroicInspiration?.current).toBe(0);
    expect(s.entities.teamA_1?.resources.heroicInspiration?.current).toBe(1);
    s = run(s, { t: 'dialogueContinue' }).state;
    expect(s.flags.tournamentInsight).toBe(true);
    s = run(s, { t: 'dialogueContinue' }).state;
    expect(s.entities[roller]?.resources.heroicInspiration?.current).toBe(1);
  });

  it.each([
    ['insight', 'observe', 'insight', 'hint', 'tournamentInsight'],
    ['insight', 'observe', 'insight', 'feint', undefined],
    ['insight', 'arcana', 'arcana', 'hint', 'tournamentInsight'],
    ['insight', 'arcana', 'arcana', 'feint', undefined],
    ['honor', 'persuade', 'persuasion', 'blush', 'tournamentHonor'],
    ['honor', 'persuade', 'persuasion', 'quip', undefined],
    ['honor', 'intimidate', 'intimidation', 'blush', 'tournamentHonor'],
    ['honor', 'intimidate', 'intimidation', 'quip', undefined],
    ['fight', undefined, undefined, undefined, undefined],
  ] as const)('%s → %s (%s) → %s → battle → trophy and victory', (option, approach, skill, line, flag) => {
    let r = choose(line ?? 'fight', option);
    const initialXp = r.state.xp;
    if (approach) {
      // Exercise both branches independently of which specialist now makes the check.
      const seed = required(
        Array.from({ length: 256 }, (_, i) => String(i)).find(
          (seed) => rollDie(createRng(seed), 20) === (flag ? 20 : 1),
        ),
      );
      r = run({ ...r.state, rng: createRng(seed) }, { t: 'dialogueChoose', optionId: approach });
      const check = r.state.dialogue?.lastCheck?.roll;
      expect(check?.skill).toBe(skill);
      expect(check?.target?.value).toBe(option === 'insight' ? 12 : 13);
      r = run(r.state, { t: 'dialogueContinue' });
      expect(r.state.dialogue?.nodeId).toBe(line);
      r = run(r.state, { t: 'dialogueContinue' });
    }
    const battle = r.state;
    expect(battle.mode).toBe('combat');
    expect(battle.combat?.order).toHaveLength(8);
    expect(battle.flags).toEqual(flag ? { [flag]: true } : {});
    for (const c of Object.values(battle.entities)) {
      expect(
        c.statuses.some((x) => x.statusId === 'tournamentInspiration'),
        c.id,
      ).toBe(!!flag && c.faction === 'party');
    }
    if (flag) {
      const give = r.events.findIndex((e) => e.t === 'actionDeclared' && e.action === 'giveInspiration');
      expect(give).toBeGreaterThanOrEqual(0);
      expect(give).toBeLessThan(r.events.findIndex((e) => e.t === 'combatStarted'));
    }
    let s = win(battle);
    if (option === 'fight') {
      s = run(s, { t: 'interact', actor: 'teamA_4', target: { entity: 'arbiterHorven' }, verb: 'talk' }).state;
    } else {
      s = run(s, { t: 'triggerZone', zoneId: 'tournamentClear', actor: 'teamA_2' }).state;
      expect(s.flags['zone:tournamentClear']).toBe(true);
    }
    expect(s.dialogue).toMatchObject({ dialogueId: 'tournament_victory', npc: 'arbiterHorven' });
    for (let i = 0; s.dialogue && i < 10; i++) {
      r = run(s, { t: 'dialogueContinue' });
      s = r.state;
    }
    expect(s.entities.teamB_1).toMatchObject({
      templateId: 'rivalCaptain',
      faction: 'neutral',
      life: { state: 'alive' },
    });
    expect(s.mode).toBe('ended');
    expect(isGameState(s)).toBe(true);
    expect(r.events).toContainEqual(expect.objectContaining({ t: 'sceneEnded', outcome: 'victory' }));
    expect(s.flags.tournamentChampion).toBe(true);
    expect(s.xp - initialXp).toBe(150);
    expect(s.party.gold).toBe(12000);
    expect(content.items.tournamentTrophy?.kind).toBe('treasure');
    const loot = required(s.entities[s.party.leader]).inventory.map((id) => s.items[id]?.defId);
    expect(loot.filter((id) => id === 'tournamentTrophy')).toHaveLength(1);
  });
});
