import { createMockSession } from '@luprodo/game';
import type { GameState, MapDef, WeatherId } from '@luprodo/rules';
import * as scene3d from '@luprodo/scene3d';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createS4Renderer,
  deriveSceneMood,
  readSceneMood,
  resolveMoodProfile,
  SCENE_MOODS,
  sceneMoodContext,
} from '../src';

const arena: Pick<MapDef, 'lighting' | 'field'> = {
  lighting: { timeOfDay: 'day' },
  field: { weather: 'rain', allowed: ['rain', 'storm', 'clear'], devices: [], anchors: [], patches: [] },
};
function battle(weather: WeatherId, templateId = 'guard'): GameState {
  return {
    mode: 'combat',
    combat: { field: { weather }, order: [{ entityId: 'enemy' }] },
    entities: {
      enemy: { templateId, faction: 'hostile', hp: { current: 10 }, life: { state: 'alive' }, resources: {} },
    },
  } as unknown as GameState;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('adaptive scene mood', () => {
  it('uses the live weather, including clear, before authored weather; ignores stale combat', () => {
    const state = battle('clear');
    expect(sceneMoodContext(arena).weather).toBe('rain');
    const live = sceneMoodContext(arena, state);
    expect(deriveSceneMood('sakura', live)).toBe('radiant');
    expect(deriveSceneMood('twilight', live)).toBe('twilight');
    expect(deriveSceneMood('sakura', sceneMoodContext(arena, { ...state, mode: 'exploration' }))).toBe('damp');
    expect(deriveSceneMood('twilight', sceneMoodContext(arena, battle('eclipse')))).toBe('eclipse');
    expect(deriveSceneMood('sakura', sceneMoodContext(arena, battle('sakura')))).toBe('radiant');
  });

  it('layers arena, living lair owners and boss pressure over weather, without using spent actions or dead actors', () => {
    const state = battle('clear', 'banditCaptain');
    expect(deriveSceneMood('sakura', sceneMoodContext(arena, state))).toBe('ominous');
    const actor = state.entities.enemy;
    const field = state.combat?.field;
    if (!actor || !field) throw Error('Expected a combatant and field');
    actor.templateId = 'guard';
    expect(sceneMoodContext(arena, state).pressure).toBe(false);
    actor.resources.legendaryActions = { current: 0, max: 3 };
    expect(sceneMoodContext(arena, state).pressure).toBe(true);
    delete actor.resources.legendaryActions;
    field.owner = 'enemy';
    field.weather = 'storm';
    const storm = resolveMoodProfile('sakura', sceneMoodContext(arena, state));
    expect(storm.mood).toBe('storm');
    actor.fled = true;
    const quiet = resolveMoodProfile('sakura', sceneMoodContext(arena, state));
    expect(quiet.mood).toBe('storm');
    expect(quiet.vignette).toBeLessThan(storm.vignette);
    expect(quiet.optics[0]).toBeLessThan(storm.optics[0]);
    actor.fled = false;
    actor.life.state = 'dead';
    expect(sceneMoodContext(arena, state).pressure).toBe(false);
    expect(sceneMoodContext({ lighting: { timeOfDay: 'dusk', mood: 'indoor-forge' } }).pressure).toBe(true);
  });

  it.each(['rain', 'fog', 'storm'] as const)('keeps %s in daylight out of the night grade', (weather) => {
    const context = { weather, pressure: true };
    const day = resolveMoodProfile('sakura', context);
    const night = resolveMoodProfile('twilight', context);
    expect(day.mood).toBe(weather === 'storm' ? 'storm' : 'damp');
    expect(day.day).toBe(true);
    expect(day.optics[2]).toBe(0);
    expect(day.lights.hemiIntensity).toBeGreaterThan(1);
    expect(day.exposure).toBeGreaterThan(night.exposure);
    expect(day.density).toBeLessThan(night.density);
    expect(day.surface.wetness).toBeGreaterThan(0.5);
    expect(night.optics[2]).toBe(1);
    expect(resolveMoodProfile('sakura', context, 'eclipse').day).toBe(false);
  });

  it('accepts only known URL cues and isolates an explicit mood from simultaneous weather and pressure', () => {
    for (const id of SCENE_MOODS) expect(readSceneMood(`?style=classic&mood=${id}`)).toBe(id);
    expect(readSceneMood('?mood=grimdark')).toBe('auto');
    expect(readSceneMood('')).toBe('auto');
    const storm = { weather: 'storm', pressure: true } as const;
    expect(resolveMoodProfile('twilight', storm, 'radiant')).toEqual(resolveMoodProfile('sakura'));
    expect(resolveMoodProfile('sakura', storm, 'twilight')).toEqual(resolveMoodProfile('twilight'));
  });

  it('remembers live changes through URL and DM overrides, leaving Pixel 3D alone and reusing the rig', async () => {
    vi.stubGlobal('location', { search: '?preset=sakura&mood=twilight' });
    const root = new THREE.Group();
    const lights = new THREE.Group();
    lights.name = 'lights';
    const sun = new THREE.DirectionalLight();
    lights.add(sun);
    root.add(lights);
    const world = new THREE.Scene();
    world.fog = new THREE.FogExp2('grey', 0.0016);
    const setRenderProfile = vi.fn();
    const scene = {
      root,
      three: { scene: world, renderer: { shadowMap: {} } },
      presentApi: {},
      init: vi.fn(),
      dispose: vi.fn(),
      setRenderProfile,
    } as unknown as scene3d.Scene3D;
    const factory = vi.spyOn(scene3d, 'createScene3D').mockReturnValue(scene);
    const session = createMockSession('combat');
    const renderer = createS4Renderer({ session, quality: 'high' } as never, { visualStyle: 'realism' });
    const publish = factory.mock.calls[0]?.[1].hooks?.state;
    await renderer.init();
    expect(renderer.mood).toBe('twilight');
    publish?.(battle('rain'));
    expect(renderer.resolvedMood).toBe('twilight');
    renderer.setMood('radiant');
    const gold = sun.color.clone();
    publish?.(battle('storm'));
    expect(sun.color).toEqual(gold);
    renderer.setMood('auto');
    expect(renderer.resolvedMood).toBe('storm');
    expect(sun.color).not.toEqual(gold);
    const profile = renderer.settings.profile;
    publish?.(battle('storm'));
    expect(renderer.settings.profile).toBe(profile);
    expect(setRenderProfile).not.toHaveBeenCalled();
    renderer.setVisualStyle('classic');
    const pixel = [sun.intensity, world.fog.density, renderer.settings.bloom.intensity];
    publish?.(battle('eclipse'));
    expect([sun.intensity, world.fog.density, renderer.settings.bloom.intensity]).toEqual(pixel);
    renderer.setVisualStyle('diorama');
    const eclipse = sun.color.clone();
    expect(renderer.resolvedMood).toBe('eclipse');
    publish?.(battle('clear'));
    expect(renderer.resolvedMood).toBe('radiant');
    expect(sun.color).not.toEqual(eclipse);
    expect(setRenderProfile).toHaveBeenCalledTimes(2);
    expect(factory).toHaveBeenCalledOnce();
    renderer.dispose();
    renderer.setMood('eclipse');
    expect(renderer.mood).toBe('auto');
  });
});
