import { ECHO_EPISODES } from '@luprodo/game/src/scenario/echoTransition';
import type { GameState } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { hubT } from './i18n/hubT';
import { saveChapterLabel } from './SaveSlotsModal';
import { AUTOSAVE_SLOT, chapterId, createMemoryStorage, latestChapterSave, loadGame, saveGame } from './saves';
import { createGameSession, prepareNextEcho } from './session';
import { parseRoute, routeSearch } from './url';

const [archive, orrery, forge] = ECHO_EPISODES;
function start(scenarioId: string, saveState?: GameState) {
  return createGameSession({ cp: 'end', scenarioId, saveState, autoAi: false });
}
function completed() {
  const { session } = start(archive);
  const state: GameState = structuredClone(session.getState());
  session.dispose?.();
  state.mode = 'ended';
  delete state.dialogue;
  Object.assign(state.flags, {
    'scene.outcome': 'victory',
    'w3.campClosed.archive': true,
    'w3.savedLens': true,
    'w3.heard.riya': true,
    'w3.heldLine.riya': true,
    'w3.other': true,
  });
  return start(archive, state).session;
}
describe('Echo hub navigation', () => {
  it.each(ECHO_EPISODES)('opens %s standalone, never a tutorial checkpoint or another slot', (id) => {
    const route = parseRoute(`?scenario=${id}&cp=combat&lang=en`);
    if (route.page !== 'game') throw new Error('route');
    expect(route.cp).toBe('start');
    expect(parseRoute(routeSearch(route))).toEqual(route);
    const { session, script } = start(id);
    expect(script('end')).toBeNull();
    const state = session.getState();
    expect(state.mode).toBe('dialogue');
    expect(state.flags).toEqual({});
    expect(session.map.def.id).toBe(state.mapId);
    const storage = createMemoryStorage();
    const result = saveGame(storage, 'slot-1', state, { preset: route.preset, partyNames: [] });
    expect(result.ok).toBe(true);
    expect(latestChapterSave(storage, archive)?.scenarioId).toBe(id);
    expect(latestChapterSave(storage, 'stage0-trial')).toBeNull();
    expect(chapterId(id)).toBe(chapterId(forge));
    for (const lang of ['ru', 'en'] as const)
      expect(saveChapterLabel(result, hubT(lang))).toContain(`L${[9, 12, 15][ECHO_EPISODES.indexOf(id)]}`);
    session.dispose?.();
  });
  it('retains the completed session on write failure and makes a fresh, saved session on retry', () => {
    const prev = completed();
    const before = structuredClone(prev.getState());
    const storage = createMemoryStorage();
    expect(() =>
      prepareNextEcho(
        prev,
        {
          ...storage,
          setItem() {
            throw new Error('disk full');
          },
        },
        [],
      ),
    ).toThrow('echo.saveFailed');
    expect(prev.getState()).toEqual(before);
    const { hub, route } = prepareNextEcho(prev, storage, []);
    expect(hub.session).not.toBe(prev);
    expect(hub.session.map.def.id).toBe('skyOrrery');
    expect(route.scenario).toBe(orrery);
    const rec = loadGame(storage, AUTOSAVE_SLOT);
    expect(rec?.state.flags).toEqual({ 'w3.savedLens': true, 'w3.heard.riya': true, 'w3.heldLine.riya': true });
    expect(rec?.state.rng.seed).toBe(route.seed);
    expect(prev.getState()).toEqual(before);
    hub.session.dispose?.();
    prev.dispose?.();
  });
  it('loads before the fire, during the conversation, and on the way out without paying twice', () => {
    const game = start(archive);
    const state: GameState = structuredClone(game.session.getState());
    game.session.dispose?.();
    delete state.dialogue;
    state.mode = 'exploration';
    state.flags['w3.afterVictory'] = 'inkWatch';
    const storage = createMemoryStorage();
    function reload(s: Readonly<GameState>) {
      expect(saveGame(storage, 'slot-1', s, { preset: 'twilight', partyNames: [] }).ok).toBe(true);
      const loaded = loadGame(storage, 'slot-1');
      if (!loaded) throw new Error('slot');
      return start(archive, loaded.state).session;
    }
    let session = reload(state);
    const next = () => {
      const old = session;
      session = reload(old.getState());
      old.dispose?.();
    };
    expect(session.send({ t: 'continueEncounter', encounter: 'inkWatch', actor: 'teamA_1' }).ok).toBe(true);
    next();
    const rest = { t: 'rest', kind: 'short', campId: 'archive' } as const;
    expect(session.send(rest).ok).toBe(true);
    next();
    expect(session.send(rest).ok).toBe(false);
    expect(session.vm.dialogue()?.options.map((o) => o.id)).toContain('quiet');
    expect(session.send({ t: 'dialogueChoose', optionId: 'quiet' }).ok).toBe(true);
    next();
    expect(session.send(rest).ok).toBe(false);
    expect(session.getState().flags['w3.campClosed.archive']).toBe(true);
    session.dispose?.();
  });
});
