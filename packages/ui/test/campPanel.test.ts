import { createSession } from '@luprodo/game';
import { expect, it } from 'vitest';
import { campRecovery, campView } from '../src/slots/CampPanel';

function fixture() {
  const session = createSession({ scenarioId: 'stage0-echo-archive', autoAi: false });
  const s = { ...structuredClone(session.getState()), dialogue: undefined, mode: 'exploration' as const };
  const { content } = session;
  session.dispose();
  s.flags['w3.campReady'] = 'archive';
  return { s, content };
}
it('projects the actual remaining hit dice and bond; dead companions cannot pay or speak', () => {
  const { s, content } = fixture();
  const c = s.entities.teamA_1;
  const friend = s.entities.teamA_2;
  if (!c?.classes[0] || !friend) throw new Error('party');
  c.classes[0].hitDiceSpent = 3;
  s.flags['w3.heldLine.riya'] = true;
  s.flags['w3.heard.riya'] = true;
  const camp = campView(s, content);
  if (camp?.kind !== 'camp') throw new Error('camp');
  expect(camp.party[0]?.dice).toEqual([{ left: 6, die: 10 }]);
  expect(camp.party[1]?.tier).toBe(2);
  c.life.state = 'dead';
  c.hp.current = 0;
  expect(campView(s, content)).toMatchObject({ kind: 'camp', actor: friend.id });
  const view = campView(s, content);
  expect(view?.kind === 'camp' && view.party.some((p) => p.id === c.id)).toBe(false);
});
it('summarises only committed short rests, including multiple dice', () => {
  const { s, content } = fixture();
  const view = campView(s, content);
  if (view?.kind !== 'camp') throw new Error('camp');
  const c = view.party[0];
  if (!c) throw new Error('actor');
  c.hp.current = 3;
  const heal = { t: 'healed', amount: 3, target: c.id, seq: 1 } as const;
  expect(campRecovery([heal], view.party, content, String)).toEqual([]);
  expect(
    campRecovery([heal, { ...heal, seq: 2 }, { t: 'rested', kind: 'short', seq: 3 }], view.party, content, String)[0],
  ).toContain('3 → 9');
});
it('offers a manual continuation only on a pending victory and a way home on retreat', () => {
  const { s, content } = fixture();
  delete s.flags['w3.campReady'];
  expect(campView(s, content)).toBeNull();
  s.flags['w3.afterVictory'] = 'inkWatch';
  expect(campView(s, content)).toMatchObject({ kind: 'continue', encounter: 'inkWatch' });
  delete s.flags['w3.afterVictory'];
  for (const c of Object.values(s.entities)) c.fled = true;
  expect(campView(s, content)?.kind).toBe('fled');
});
