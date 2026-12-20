import { createMockSession } from '@luprodo/game';
import type { Creature } from '@luprodo/rules';
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { createCharacterSet } from '../src/characters';
import { Animator } from '../src/characters/animator';
import { type CharacterView, clipMapFor } from '../src/characters/loadCharacter';
import { createPresenter, type PresentApi } from '../src/present';

function fixture() {
  const session = createMockSession('combat');
  const source = session.getState();
  const actor = structuredClone(Object.values(source.entities)[0] as Creature);
  const state = { ...source, entities: { [actor.id]: actor } };
  const root = new THREE.Group();
  const clips = ['Idle', 'Walking_A', 'Running_A', 'Lie_Down', 'Lie_Idle', 'Death_A'].map(
    (name) => new THREE.AnimationClip(name, 1, []),
  );
  const animator = new Animator(root, clips, clipMapFor('kaykit'));
  const view = { root, animator, dispose: () => animator.dispose() } as CharacterView;
  const auras = { add: vi.fn(), remove: vi.fn(), removeAll: vi.fn(), clear: vi.fn(), update: vi.fn() };
  const characters = createCharacterSet({
    session,
    parent: new THREE.Group(),
    auras,
    create: () => view,
    presenting: () => false,
  });
  const prone = { id: 'trip', statusId: 'prone', sourceId: actor.id, appliedSeq: 1, duration: 'permanent' } as const;
  return { actor, animator, view, session, state, characters, prone, auras };
}

it('recovers from prone on add, snap and movement, including a fall interrupted before its last frame', async () => {
  const { actor, animator, session, state, characters, prone } = fixture();
  actor.statuses = [prone];
  characters.reconcile(state, true);
  expect(animator.baseState).toBe('downed');
  actor.statuses = [];
  const live = vi.spyOn(session.live, 'get').mockReturnValue(undefined);
  characters.update(1 / 60, state);
  expect(animator.baseState).toBe('idle');
  actor.statuses = [prone];
  characters.snap(state);
  expect(animator.baseState).toBe('downed');
  for (const kind of ['walk', 'dash'] as const) {
    live.mockReturnValue({ pos: actor.pos, facing: 0, moving: true, kind, progress: 0.3 });
    actor.statuses = [prone];
    characters.update(0.1, state);
    expect(animator.baseState).toBe('downed');
    actor.statuses = [];
    characters.update(0.1, state);
    expect(animator.baseState).toBe(kind === 'walk' ? 'walk' : 'run');
  }
  const fall = animator.play('downed');
  animator.update(0.15);
  characters.update(0.05, state);
  characters.update(1.2, state);
  expect(animator.state).toBe('run');
  await fall.done;
  for (const life of ['downed', 'stable', 'dead', 'alive'] as const) {
    actor.life.state = life;
    characters.snap(state);
    expect(animator.baseState).toBe(life === 'dead' ? 'dead' : life === 'alive' ? 'idle' : 'downed');
  }
  live.mockRestore();
  characters.dispose();
});

it('applies and clears the prone base immediately in the presenter, except on unconscious actors', async () => {
  const { actor, animator, view, state, characters, auras } = fixture();
  characters.snap(state);
  const api = { character: () => view, session: { getState: () => state }, auras } as unknown as PresentApi;
  const presenter = createPresenter(api, {}, { followTurns: false, speed: 1 });
  const status = { statusId: 'prone', instanceId: 'trip', target: actor.id };
  for (const life of ['alive', 'stable'] as const) {
    actor.life.state = life;
    await presenter.present([{ t: 'statusApplied', seq: 1, ...status }]);
    expect(animator.baseState).toBe('downed');
    await presenter.present([{ t: 'statusRemoved', seq: 2, ...status }]);
    expect(animator.baseState).toBe(life === 'alive' ? 'idle' : 'downed');
  }
  characters.dispose();
});
