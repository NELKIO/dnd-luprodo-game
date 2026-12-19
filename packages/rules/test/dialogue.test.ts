import { expect, it } from 'vitest';
import { applyCommand, type Command } from '../src';
import { campaign, meta } from './fixtures/campaign';
import { eventsOf } from './fixtures/duel';

it('zone → choice → check → one reroll → ambush', () => {
  const f = campaign();
  let s = f.s;
  f.content.dialogues.talk = {
    ...meta,
    id: 'talk',
    start: 'ask',
    nodes: {
      ask: { kind: 'choice', options: [{ id: 'yes', text: 'test', next: 'check' }] },
      check: { kind: 'check', ability: 'cha', skill: 'persuasion', dc: 50, onSuccess: 'end', onFail: 'end' },
      end: { kind: 'end', effects: [{ e: 'startCombat', encounter: 'battle', ambush: true }] },
    },
  };
  const play = (cmd: Command) => {
    const r = applyCommand(s, cmd, f.content, f.map);
    if (!r.ok) throw Error(JSON.stringify(r.reasons));
    s = r.state;
    return r.events;
  };
  play({ t: 'triggerZone', zoneId: 'entry', actor: 'a' });
  play({ t: 'dialogueChoose', optionId: 'yes' });
  expect(s.dialogue?.lastCheck?.roll.skill).toBe('persuasion');
  expect(eventsOf(play({ t: 'useInspiration' }), 'dialogue')[0]?.op).toBe('checkResult');
  expect(s.entities.a?.resources.heroicInspiration?.current).toBe(0);
  expect(() => play({ t: 'useInspiration' })).toThrow('alreadyRerolled');
  const ev = play({ t: 'dialogueContinue' });
  expect(s.mode).toBe('combat');
  expect(eventsOf(ev, 'roll').map((e) => e.roll.mode)).toEqual([
    'disadvantage',
    'disadvantage',
    'disadvantage',
    'normal',
  ]);
});
