import type { GameEvent, GameState, Warning } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { type BanterInput, createBanterTracker, selectBanterCue } from '../src/client/banter';
import { createSession } from '../src/session';

const riya = 'teamA_2',
  leon = 'teamA_3';
function fixture() {
  const session = createSession({ scenarioId: 'stage0-echo-forge', autoAi: false });
  const { map, content } = session;
  for (let i = 0; i < 8 && session.getState().dialogue; i++) {
    const choice = session.vm.dialogue()?.options.length;
    const result = session.send(choice ? { t: 'dialogueChoose', optionId: 'ask' } : { t: 'dialogueContinue' });
    expect(result.ok).toBe(true);
  }
  const state: GameState = structuredClone(session.getState());
  session.dispose();
  if (!state.combat) throw new Error('anvil');
  state.combat.encounterId = 'imprint';
  const input = (events: GameEvent[], now = 0): BanterInput => ({ state, events, map, content, now });
  return { state, combat: state.combat, input };
}
const rescue: GameEvent[] = [
  { t: 'healed', seq: 7, source: leon, target: riya, amount: 6 },
  { t: 'deathSaves', seq: 8, who: riya, s: 0, f: 0 },
  { t: 'life', seq: 9, state: 'alive', who: riya },
];
const w: Warning = {
  id: 'w1',
  pattern: 'whiteTemper',
  action: 'whiteTemper',
  kind: 'lair',
  owner: 'teamB_1',
  at: { x: 16.25, y: 0, z: 7.25 },
  anchor: 'forgeN',
  dueRound: 2,
};
const mark: GameEvent = { t: 'fieldWarning', warning: w, seq: 10 };
const fire: GameEvent = { t: 'fieldResolved', id: w.id, at: w.at, action: w.action, kind: 'lair', seq: 12 };
describe('Echo subtitles', () => {
  it('pairs a real revival, tolerates death save resets and does not spend RNG or seq', () => {
    const { input, state } = fixture();
    const snapshot = structuredClone(state);
    expect(selectBanterCue(input(rescue))).toMatchObject({
      speaker: riya,
      replyBy: leon,
      line: { key: 'ui.echo.sleeve' },
      anchorSeq: 9,
    });
    expect(selectBanterCue(input(rescue.slice(0, 1)))).toBeUndefined();
    expect(
      selectBanterCue(input([{ t: 'healed', target: riya, seq: 7, amount: 1 }, ...rescue.slice(1)]))?.line,
    ).toEqual({ key: 'ui.echo.back' });
    expect(state).toEqual(snapshot);
  });
  it('drops clips behind reactions, death, focus and missing speakers', () => {
    const { input, state } = fixture();
    expect(selectBanterCue({ ...input(rescue), blocked: true })).toBeUndefined();
    expect(selectBanterCue(input([...rescue, { t: 'life', who: 'teamB_1', state: 'dead', seq: 10 }]))).toBeUndefined();
    state.mode = 'dialogue';
    expect(selectBanterCue(input(rescue))).toBeUndefined();
    state.mode = 'combat';
    state.party.members = state.party.members.filter((id) => id !== leon);
    expect(selectBanterCue(input(rescue))).toBeUndefined();
  });
  it('enforces both limits independently, with no delayed queue', () => {
    const { combat, input } = fixture();
    const t = createBanterTracker();
    expect(t.observe(input(rescue))).toBeDefined();
    combat.round++;
    expect(t.observe(input(rescue, 13000))).toBeUndefined();
    combat.round++;
    expect(t.observe(input(rescue, 11999))).toBeUndefined();
    expect(t.observe(input([], 12000))).toBeUndefined();
    expect(t.observe(input(rescue, 12000))?.line).toEqual({ key: 'ui.echo.back' });
  });
  it('requires prior danger, movement and a genuinely empty volley', () => {
    const { combat, state, input } = fixture();
    const c = state.entities[riya];
    if (!c) throw new Error('actor');
    const home = c.pos;
    c.pos = { ...w.at };
    const t = createBanterTracker();
    t.observe(input([mark]));
    combat.round = 2;
    expect(selectBanterCue(input([fire]))).toBeUndefined();
    const move: GameEvent = { t: 'moved', seq: 11, actor: riya, cost: 5, path: [w.at, home], kind: 'walk' };
    t.observe(input([move]));
    expect(t.observe(input([fire]))).toBeUndefined();
    t.observe(input([mark]));
    c.pos = home;
    t.observe(input([move]));
    expect(t.observe(input([fire]))?.line).toEqual({ key: 'ui.echo.clear' });
  });
  it('connects the same forge anchor, cancellation and personal conversation', () => {
    const { state, input } = fixture();
    const t = createBanterTracker();
    const quench = (prop: string): GameEvent[] => [
      { t: 'prop', seq: 11, prop, change: { active: true } },
      { t: 'fieldCancelled', seq: 12, id: w.id, reason: 'quench' },
    ];
    t.observe(input([mark]));
    expect(t.observe(input(quench('quenchN')))).toBeUndefined();
    state.flags['w3.heard.riya'] = true;
    t.observe(input([mark]));
    expect(t.observe(input(quench('quenchS')))).toBeUndefined();
    t.observe(input([mark]));
    expect(t.observe(input(quench('quenchN')))?.line).toEqual({ key: 'ui.echo.cool' });
  });
});
