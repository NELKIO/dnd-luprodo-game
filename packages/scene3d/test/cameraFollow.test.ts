import { createCameraController, createTacticalRig, type ViewHost } from '@luprodo/render-core';
import type { GameEvent } from '@luprodo/rules';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCombatCamera } from '../src/combatCamera';
import { createPresenter, type PresentApi } from '../src/present';
import { createParticleSystem } from '../src/vfx/particles';
import { createProjectiles } from '../src/vfx/projectile';

const from = { x: 0, y: 0, z: 0 };
const to = { x: 15, y: 0, z: 0 };
const move = (kind: 'walk' | 'dash' | 'jump' | 'teleport', actor = 'enemy'): GameEvent => ({
  t: 'moved',
  actor,
  path: [from, to],
  cost: 0,
  seq: 1,
  kind,
});
function cast(action: string, targets: string[] = ['hero']): GameEvent[] {
  const attack = ['ranged', 'chromaticOrb', 'eldritchBlast'].includes(action);
  return [
    {
      t: 'actionDeclared',
      actor: 'enemy',
      action,
      targets:
        action === 'lightningBolt'
          ? { direction: { x: 1, y: 0, z: 0 } }
          : attack || action === 'magicMissile'
            ? { entities: targets }
            : { point: to },
    },
    ...targets.flatMap((target) => [
      ...(attack ? [{ t: 'roll', roll: { kind: 'attack', who: 'enemy', against: target, outcome: 'success' } }] : []),
      { t: 'damage', source: 'enemy', target, amount: 4, type: 'fire', crit: false, parts: [] },
    ]),
  ] as GameEvent[];
}
const area = {
  targeting: { type: 'area', shape: 'sphere', origin: 'point', size: { m: 4 } },
  resolution: { kind: 'save' },
  tags: ['spell'],
  outcomes: { onSaveFail: [{ e: 'damage', type: 'fire' }] },
};
const attack = {
  targeting: { type: 'creature' },
  resolution: { kind: 'attack', attack: 'rangedSpell' },
  tags: [],
  outcomes: {},
};
const actions = {
  ranged: { ...attack, resolution: { kind: 'attack', attack: 'rangedWeapon' } },
  eldritchBlast: attack,
  chromaticOrb: attack,
  magicMissile: { ...attack, resolution: { kind: 'auto' }, tags: ['harmful'] },
  fireball: area,
  callLightning: area,
  moonbeam: area,
  lightningBolt: { ...area, targeting: { type: 'area', shape: 'line', origin: 'self', size: { m: 30 } } },
};

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanups.splice(0)) fn();
});

function setup(followTurns = true) {
  const host: ViewHost = {
    camera: new THREE.PerspectiveCamera(),
    size: { width: 800, height: 600, pixelRatio: 1 },
    onResize: () => () => {},
  };
  const free = createTacticalRig(host, { initialDist: 15, heightAt: () => 0 });
  const controller = createCameraController(host, { free });
  const dom = new EventTarget();
  controller.attach(dom as HTMLElement);
  const pan = () => {
    dom.dispatchEvent(
      Object.assign(new Event('pointerdown'), { button: 0, altKey: true, clientX: 0, clientY: 0, pointerId: 1 }),
    );
    dom.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 50, clientY: 0, pointerId: 1 }));
  };
  const root = new THREE.Group();
  const camera = createCombatCamera(host, controller, () => root.position);
  const focusPoint = vi.spyOn(camera, 'focusPoint');
  const followPoint = vi.spyOn(camera, 'followPoint');
  const followEntity = vi.spyOn(camera, 'followEntity');
  const onCameraPan = vi.spyOn(camera, 'onCameraPan');
  const particles = createParticleSystem();
  const projectiles = createProjectiles(particles);
  const fire = projectiles.fire;
  const flights: number[][] = [];
  vi.spyOn(projectiles, 'fire').mockImplementation((kind, a, b, opts) => {
    const result = fire(kind, a, b, opts);
    const samples = [];
    for (let i = 0; i < 180 && projectiles.group.children.length; i++) {
      projectiles.update(1 / 60);
      controller.update(1 / 60);
      samples.push(free.target.x);
      expect(free.target.y).toBe(0);
    }
    flights.push(samples);
    return result;
  });
  let arrive!: () => void;
  const arrival = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  const wait = vi.fn(async (_ms: number) => {});
  const focus = vi.fn();
  const api = {
    ...camera,
    focus,
    wait,
    particles,
    projectiles,
    session: {
      getState: () => ({ mode: 'combat', entities: { enemy: { controller: 'ai' } } }),
      content: { actions },
      input: { actor: 'hero' },
      live: { get: () => ({ pos: to }), arrival: () => arrival, speed: 4.5 },
    },
    point: (id: string) => new THREE.Vector3(id === 'enemy' ? 0 : id === 'other' ? -10 : 15, 1, 0),
    character: () => undefined,
    faceToward: vi.fn(),
    flash: vi.fn(),
    shake: vi.fn(),
    jump: () => arrival,
    setVisible: vi.fn(),
  } as unknown as PresentApi;
  const presenter = createPresenter(api, {}, { followTurns, speed: 1, getNpcSpeed: () => 2 });
  cleanups.push(() => {
    presenter.cancel();
    controller.dispose();
    projectiles.dispose();
    particles.dispose();
  });
  return {
    api,
    presenter,
    root,
    free,
    controller,
    arrive,
    pan,
    wait,
    flights,
    focusPoint,
    followPoint,
    followEntity,
    focus,
    onCameraPan,
  };
}

describe('active combat camera', () => {
  it.each(['walk', 'dash', 'jump'] as const)(
    'follows rendered enemy %s throughout the move, ignoring airborne Y',
    async (kind) => {
      const { presenter, root, free, controller, arrive } = setup();
      const packet = presenter.present([move(kind)]);
      for (let i = 0; i <= 60; i++) {
        root.position.set(i / 4, kind === 'jump' ? Math.sin((Math.PI * i) / 60) * 2 : 0, i / 8);
        controller.update(1 / 60);
        expect(free.goal.target.toArray()).toEqual([i / 4, 0, i / 8]);
        if (i > 0) {
          expect(free.target.x).toBeLessThan(i / 4);
          expect(free.target.x).toBeGreaterThan(i / 4 - 1.2);
        }
      }
      arrive();
      await packet;
      root.position.x = -20;
      controller.update(0.1);
      expect(free.goal.target.x).toBe(15);
    },
  );

  it('only follows the local hero outside the safe frame but follows a remote player immediately', async () => {
    for (const id of ['hero', 'remote']) {
      const { presenter, root, free, controller, arrive } = setup();
      const packet = presenter.present([move('walk', id)]);
      root.position.x = 1;
      controller.update(1 / 60);
      expect(free.goal.target.x).toBe(id === 'hero' ? 0 : 1);
      root.position.x = 10;
      controller.update(1 / 60);
      expect(free.goal.target.x).toBe(10);
      arrive();
      await packet;
    }
  });

  it('frames blink destination with a speed-scaled beat', async () => {
    const { presenter, free, wait } = setup();
    await presenter.present([move('teleport')]);
    expect(free.goal.target.x).toBe(15);
    expect(wait).toHaveBeenCalledExactlyOnceWith(110);
  });

  it.each(['ranged', 'fireball', 'eldritchBlast', 'magicMissile', 'throwPotion'])(
    'tracks %s from launch through impact',
    async (action) => {
      const { presenter, flights, free, focusPoint, controller } = setup();
      await presenter.present(cast(action));
      expect(flights).toHaveLength(1);
      expect(flights[0]?.some((x) => x > 4 && x < 11)).toBe(true);
      expect(flights[0]?.at(-1)).toBeGreaterThan(13);
      expect(focusPoint).toHaveBeenLastCalledWith(expect.objectContaining({ x: 15 }));
      controller.update(0.1);
      expect(free.goal.target.toArray()).toEqual([15, 0, 0]);
    },
  );

  it.each(['eldritchBlast', 'chromaticOrb'])('tracks each successive %s contact', async (action) => {
    const { presenter, flights, free, followPoint } = setup();
    await presenter.present(cast(action, ['hero', 'other']));
    expect(followPoint).toHaveBeenCalledTimes(2);
    expect(flights[1]?.some((x) => x < -5)).toBe(true);
    expect(free.goal.target.x).toBe(-10);
  });

  it.each(['callLightning', 'moonbeam', 'lightningBolt'])(
    'frames distant %s at the strike or along the beam',
    async (action) => {
      const { presenter, free, flights } = setup();
      await presenter.present(cast(action));
      expect(flights).toHaveLength(0);
      expect(free.goal.target.x).toBe(action === 'lightningBolt' ? 13.5 : 15);
    },
  );

  it('yields the entire packet to manual pan, including a later projectile impact', async () => {
    const { presenter, free, controller, arrive, pan, followPoint, focusPoint } = setup();
    const packet = presenter.present([move('walk'), ...cast('ranged')]);
    controller.update(0.1);
    pan();
    const at = free.target.x;
    arrive();
    await packet;
    expect(followPoint).not.toHaveBeenCalled();
    expect(focusPoint).not.toHaveBeenCalled();
    expect(free.target.x).toBeCloseTo(at);
  });

  it('cancel releases immediately; a late finally cannot detach a newer track', async () => {
    const { presenter, free, root, controller, arrive } = setup();
    const packet = presenter.present([move('dash')]);
    presenter.cancel();
    root.position.x = 11;
    controller.update(0.1);
    expect(free.goal.target.x).toBe(0);
    controller.follow(() => to);
    arrive();
    await packet;
    controller.update(0.1);
    expect(free.goal.target.x).toBe(15);
  });

  it('uses only the primary bolt in a staggered volley', async () => {
    const { presenter, followPoint, free, flights } = setup();
    await presenter.present(cast('magicMissile', ['hero', 'other', 'hero']));
    expect(flights).toHaveLength(3);
    expect(followPoint).toHaveBeenCalledOnce();
    expect(free.goal.target.x).toBe(15);
  });

  it('does not let a late projectile steal focus after cancellation', async () => {
    const { presenter, api, controller, free, focusPoint } = setup();
    let launch!: () => void;
    const started = new Promise<void>((resolve) => {
      launch = resolve;
    });
    const bolt = createProjectiles(api.particles);
    cleanups.push(() => bolt.dispose());
    vi.mocked(api.projectiles.fire).mockImplementationOnce((...args) => {
      launch();
      return bolt.fire(...args);
    });
    const packet = presenter.present(cast('ranged'));
    await started;
    bolt.update(0.1);
    controller.update(0.1);
    expect(free.goal.target.x).toBeGreaterThan(0);
    presenter.cancel();
    controller.focus({ point: from }, { instant: true });
    bolt.update(1);
    controller.update(0.1);
    await packet;
    expect(free.goal.target.x).toBe(0);
    expect(focusPoint).not.toHaveBeenCalled();
  });

  it('frames off-screen reactions, spawns, explosions and standalone attacks', async () => {
    const { presenter, api, free, controller } = setup();
    const barrel = new THREE.Group();
    barrel.position.x = 15;
    api.prop = (id) => ({
      id,
      kind: 'barrel',
      root: barrel,
      collider: barrel,
      meshes: [],
      setState: vi.fn(),
      update: vi.fn(),
      dispose: vi.fn(),
    });
    const events: GameEvent[] = [
      { t: 'reactionUsed', reaction: 'counterspell', who: 'hero', seq: 1 },
      { t: 'flag', key: 'spawned.hero', value: true, seq: 2 },
      { t: 'prop', prop: 'barrel', fx: 'explode', change: {}, seq: 3 },
    ];
    for (const e of events) {
      controller.focus({ point: from }, { instant: true });
      await presenter.present([e]);
      expect(free.goal.target.x).toBe(15);
    }
    controller.focus({ point: from }, { instant: true });
    await presenter.present(cast('ranged').slice(1));
    expect(free.goal.target.x).toBe(15);
  });

  it('does not ping-pong back to the shooter on ranged multiattack volleys', async () => {
    const { presenter, flights, free, focusPoint } = setup();
    await presenter.present(cast('ranged', ['hero', 'hero']));
    expect(flights).toHaveLength(2);
    // Shot 1 tracks from shooter to hero; shot 2 stays smoothly on hero without whipping back to x = 0.
    expect(Math.min(...(flights[1] ?? [15]))).toBeGreaterThan(10);
    expect(free.goal.target.x).toBe(15);
    // Only shot 1's impact and action start may have framed x = 0 (not shot 2).
    expect(focusPoint.mock.calls.filter(([p]) => p.x === 0)).toHaveLength(0);
  });

  it('keeps manual pan override across subsequent packets of the same combat turn until turnStarted', async () => {
    const { api, presenter, free, controller, arrive, pan, followPoint, focusPoint } = setup();
    const combat = { round: 1, index: 0, turn: { actorId: 'enemy' } };
    vi.spyOn(api.session, 'getState').mockImplementation(
      () => ({ mode: 'combat', combat, entities: { enemy: { controller: 'ai' } } }) as never,
    );
    const packet1 = presenter.present([move('walk')]);
    controller.update(0.1);
    pan();
    const at = free.target.x;
    arrive();
    await packet1;

    // Next packet in the same turn stays suppressed after manual pan.
    await presenter.present(cast('ranged'));
    expect(followPoint).not.toHaveBeenCalled();
    expect(focusPoint).not.toHaveBeenCalled();
    expect(free.target.x).toBeCloseTo(at);

    // Next turn re-enables camera tracking cleanly.
    combat.index = 1;
    combat.turn = { actorId: 'hero' };
    await presenter.present([{ t: 'turnStarted', actor: 'hero', seq: 99 } as GameEvent]);
    await presenter.present(cast('ranged'));
    expect(focusPoint).toHaveBeenCalled();
  });

  it('makes no camera calls when disabled', async () => {
    const { presenter, focus, followEntity, followPoint, focusPoint, onCameraPan, arrive } = setup(false);
    arrive();
    await presenter.present([
      { t: 'turnStarted', actor: 'enemy', seq: 0 },
      move('walk'),
      move('teleport'),
      ...cast('fireball'),
    ]);
    for (const method of [focus, followEntity, followPoint, focusPoint, onCameraPan])
      expect(method).not.toHaveBeenCalled();
  });
});
