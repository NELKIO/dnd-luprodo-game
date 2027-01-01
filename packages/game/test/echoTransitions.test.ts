import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import { applyCommand, type Command, checkCombatEnd, compileMap, type GameState } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { buildCreatureTemplate, createArchetypeDraft, validateCharacterDraft } from '../src/creator/builder';
import { buildCheckpoint } from '../src/scenario/checkpoints';
import { ECHO_EPISODES, echoTransition } from '../src/scenario/echoTransition';
import { createSession } from '../src/session';

const content = loadBundle(STAGE0_PACKS);
const maps = Object.fromEntries(
  ECHO_EPISODES.map((id) => {
    const sc = content.scenarios[id];
    const def = sc && content.maps[sc.mapId];
    if (!sc || !def) throw new Error(id);
    return [sc.mapId, compileMap(def)] as const;
  }),
);
function start(i = 0, seed = 'post') {
  const scenarioId = ECHO_EPISODES[i];
  const map = scenarioId && maps[content.scenarios[scenarioId]?.mapId ?? ''];
  if (!map) throw new Error('map');
  return buildCheckpoint('start', { seed, scenarioId, content, map }).state;
}
const actor = 'teamA_1';
function run(initial: GameState) {
  let s = initial;
  const compiled = maps[s.mapId];
  if (!compiled) throw new Error('map');
  const map = compiled;
  function send(cmd: Command, valid = true) {
    // A cold resume must not depend on catalog-scoped hooks from earlier dialogue or round starts.
    const r = applyCommand(s, cmd, { ...content, maps: { ...content.maps } }, map);
    expect(r.ok, JSON.stringify([cmd, s.dialogue, !r.ok && r.reasons])).toBe(valid);
    if (r.ok) {
      s = JSON.parse(JSON.stringify(r.state));
      return r.events;
    }
    return [];
  }
  function lines() {
    for (let i = 0; s.dialogue && i < 12; i++) {
      const node = content.dialogues[s.dialogue.dialogueId]?.nodes[s.dialogue.nodeId];
      if (node?.kind !== 'line') break;
      send({ t: 'dialogueContinue' });
    }
  }
  function choose(optionId: string, valid = true) {
    lines();
    send({ t: 'dialogueChoose', optionId }, valid);
    if (valid) lines();
  }
  function win(encounter: string) {
    lines();
    expect(s.combat?.encounterId).toBe(encounter);
    for (const c of Object.values(s.entities))
      if (c.faction === 'hostile') {
        c.life.state = 'dead';
        c.hp.current = 0;
      }
    expect(checkCombatEnd({ s, content, map, out: [] })).toBe(true);
    expect(s.flags['w3.afterVictory']).toBe(encounter);
    send({ t: 'rest', kind: 'short' }, false);
    send({ t: 'continueEncounter', actor, encounter: 'wrong' }, false);
    send({ t: 'continueEncounter', actor, encounter });
    send({ t: 'continueEncounter', actor, encounter }, false);
  }
  return {
    get s() {
      return s;
    },
    send,
    choose,
    win,
    lines,
  };
}
function one(person = 'riya', carry = 'ledger', skip = false) {
  const r = run(start());
  r.choose(person);
  r.win('inkWatch');
  const leader = r.s.entities[actor];
  if (!leader) throw new Error('actor');
  leader.hp.current -= 10;
  const rest = { t: 'rest', kind: 'short', campId: 'archive' } as const;
  r.send({ ...rest, kind: 'long' }, false);
  r.send({ ...rest, campId: 'forge' }, false);
  if (skip) {
    expect(
      r.send({ t: 'continueEncounter', actor, encounter: 'inkWatch', skipCamp: true }).some((e) => e.t === 'rested'),
    ).toBe(false);
    expect(r.s.entities[actor]?.hp.current).toBe(leader.hp.current);
  } else {
    expect(r.send(rest).filter((e) => e.t === 'rested')).toHaveLength(1);
    expect(r.s.entities[actor]?.classes[0]?.hitDiceSpent).toBeGreaterThan(0);
    r.send(rest, false);
    r.choose(person);
  }
  r.win('boiler');
  r.choose(carry);
  expect(r.s.mode).toBe('ended');
  return r.s;
}
function two(s: GameState) {
  const r = run(echoTransition(s, content));
  r.choose(s.flags['w3.savedLens'] ? 'lens' : 'cross');
  r.win('meridian');
  r.choose('trail');
  return r.s;
}
function three(s: GameState, skip = false) {
  const r = run(echoTransition(s, content));
  r.choose(s.flags['w3.decoded'] ? 'name' : 'ask');
  r.win('anvil');
  if (skip) r.send({ t: 'continueEncounter', actor, encounter: 'anvil', skipCamp: true });
  else {
    r.send({ t: 'rest', kind: 'short', campId: 'forge' });
    r.choose('quiet');
  }
  r.win('imprint');
  return r;
}
describe('Echo dates', () => {
  it('matches validated character builds at all three dates', () => {
    for (const level of [9, 12, 15])
      for (const [i, id] of (['vanguard', 'shadowblade', 'sunCleric', 'arcaneEvoker'] as const).entries()) {
        const d = createArchetypeDraft(id, content, { level });
        d.originFeatId = i === 1 ? 'savageAttacker' : 'alert';
        expect(validateCharacterDraft(d, content).ok).toBe(true);
        const c = buildCreatureTemplate(d, content);
        const t = content.creatures[`echo${level}_${['kairen', 'ilvera', 'tamir', 'pim'][i]}`];
        expect(t).toEqual({ ...c, id: t?.id, name: t?.name, description: t?.description, pack: 'campaign-stage0' });
      }
  });
  it.each(['riya', 'leon', 'selena'])('five fights, two camps and one trusted hand: %s', (person) => {
    const r = three(two(one(person)));
    r.choose(person);
    expect(r.s.flags['w3.ending.writing']).toBe(true);
    expect(r.s.flags[`w3.kept.${person}`]).toBe(true);
    expect(r.s.mode).toBe('ended');
  });
  it('allows skipping both camps and never requires a check', () => {
    const r = three(two(one('leon', 'ledger', true)), true);
    r.choose('leon', false);
    r.choose('table');
    expect(r.s.flags['w3.ending.table']).toBe(true);
    expect(r.s.flags['w3.campUsed.forge']).toBeUndefined();
  });
  it('can finish a standalone rehearsal without a ledger or any companion', () => {
    const r = run(start(2));
    r.choose('ask');
    r.win('anvil');
    r.send({ t: 'continueEncounter', actor, encounter: 'anvil', skipCamp: true });
    r.win('imprint');
    for (const id of ['riya', 'leon', 'selena', 'door', 'copy14', 'copy16']) r.choose(id, false);
    r.choose('table');
    expect(r.s.flags['w3.ending.table']).toBe(true);
    expect(() => echoTransition(r.s, content)).toThrow();
  });
  it('does not award an ending before confirming the DC 16 check; failure saves the courier', () => {
    const date = two(one('leon', 'ledger', true));
    const outcomes = new Set<string>();
    for (let i = 0; i < 32 && outcomes.size < 2; i++) {
      date.rng.seed = String(i);
      const r = three(date, true);
      r.choose('copy14', false);
      // A living Arcana expert can meet DC 16 even on a low roll.
      const expert = r.s.entities.teamA_4;
      expect.assert(expert);
      if (i > 0) {
        expert.life.state = 'dead';
        expert.hp.current = 0;
      }
      const preview = createSession({ content, saveState: r.s, autoAi: false });
      const check = preview.vm.dialogue()?.options.find((o) => o.id === 'copy16')?.check;
      preview.dispose();
      expect(check?.who === expert.id).toBe(i === 0);
      r.choose('copy16');
      const roll = r.s.dialogue?.lastCheck?.roll;
      if (!roll) throw new Error('check');
      expect(roll.who).toBe(check?.who);
      expect(roll.target).toEqual({ kind: 'DC', value: 16 });
      expect(Object.keys(r.s.flags).some((k) => k.startsWith('w3.ending.'))).toBe(false);
      r.send({ t: 'dialogueContinue' });
      r.lines();
      const ending = roll.outcome === 'success' || roll.outcome === 'critSuccess' ? 'writing' : 'table';
      outcomes.add(ending);
      expect(r.s.flags[`w3.ending.${ending}`]).toBe(true);
      expect(r.s.flags['scene.outcome']).toBe('victory');
    }
    expect(outcomes.size).toBe(2);
  });
  it('filters a fallen speaker and keeps a silent exit across reload', () => {
    const r = run(start());
    r.choose('riya');
    r.win('inkWatch');
    const c = r.s.entities.teamA_2;
    if (!c) throw new Error('actor');
    c.life.state = 'dead';
    c.hp.current = 0;
    r.send({ t: 'rest', kind: 'short', campId: 'archive' });
    expect(r.s.entities.teamA_2?.hp.current).toBe(0);
    r.choose('riya', false);
    const live = createSession({ content, saveState: r.s, autoAi: false });
    expect(live.vm.dialogue()?.options.map((o) => o.id)).toEqual(['leon', 'selena', 'quiet']);
    live.dispose();
    r.choose('quiet');
    expect(r.s.combat?.encounterId).toBe('boiler');
  });
  it('derives a fresh seed and imports only true decisions, not the old world or a cached start', () => {
    const prev = one();
    Object.assign(prev.flags, {
      'w3.heard.forged': true,
      'w3.heard.leon': 'true',
      yasReceipt: true,
      'zone:fake': true,
    });
    prev.xp = 1;
    const next = echoTransition(prev, content);
    expect(next).toEqual(echoTransition(prev, content));
    expect(next.rng.seed).not.toBe(prev.rng.seed);
    expect(next.flags).toEqual({ 'w3.savedLedger': true, 'w3.heldLine.riya': true, 'w3.heard.riya': true });
    expect(start(1, next.rng.seed).flags).toEqual({});
    expect(next.xp).toBeGreaterThan(1);
    expect(() => echoTransition(start(), content)).toThrow();
    expect(() => echoTransition(prev, content, ECHO_EPISODES[2])).toThrow();
    expect(() => echoTransition({ ...prev, flags: { 'scene.outcome': 'victory' } }, content)).toThrow();
  });
  it('waits for confirmation, allows Inspiration and opens the two-way road only with the cipher and lens', () => {
    const prev = one('riya', 'lens');
    let success = false;
    for (let i = 0; i < 32 && !success; i++) {
      prev.rng.seed = String(i);
      const r = run(echoTransition(prev, content));
      r.choose('lens');
      r.win('meridian');
      r.choose('read13');
      expect(r.s.flags['w3.decoded']).toBeUndefined();
      if (r.s.dialogue?.lastCheck?.roll.outcome === 'failure') {
        r.send({ t: 'useInspiration' });
        expect(r.s.flags['w3.decoded']).toBeUndefined();
      }
      r.send({ t: 'dialogueContinue' });
      r.lines();
      if (r.s.flags['w3.decoded']) {
        const f = three(r.s);
        f.choose('door');
        expect(f.s.flags['w3.ending.door']).toBe(true);
        success = true;
      }
    }
    expect(success).toBe(true);
  });
});
