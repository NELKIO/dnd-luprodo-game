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
  const attack = ['ranged', 'chromaticOrb', 'eldritchBlast', 'scorchingRay', 'fireBolt', 'thornWhip'].includes(action);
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
  scorchingRay: attack,
  fireBolt: attack,
  thornWhip: { ...attack, resolution: { kind: 'attack', attack: 'meleeSpell' } },
  bless: { ...attack, resolution: { kind: 'auto' } },
  holdPerson: { ...attack, resolution: { kind: 'save' }, tags: ['harmful'] },
  massHealingWord: { ...attack, resolution: { kind: 'auto' }, outcomes: { always: [{ e: 'heal' }] } },
  moveMoonbeam: area,
  shatter: area,
  callLightningBolt: area,
  spiritualWeapon: { ...attack, targeting: { type: 'point' }, resolution: { kind: 'auto' } },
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
  const wait = vi.fn(async (ms: number) => {
    // Real projection and smoothing, including wind-up and settle, without wall-clock sleeps.
    for (let i = 0; i < ms; i += 1000 / 60) controller.update(1 / 60);
  });
  const focus = vi.fn();
  const api = {
    ...camera,
    focus,
    wait,
    particles,
    projectiles,
    surfaces: { change: vi.fn(), create: vi.fn(), center: () => new THREE.Vector3(-10, 0, 0) },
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
    host,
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
  it('reduced motion suppresses critical shake and frames only the distant target, never the projectile', async () => {
    const { api, presenter, followPoint, focusPoint, flights } = setup();
    const critical = cast('ranged');
    for (const e of critical) if (e.t === 'damage') e.crit = true;
    api.reducedMotion = () => true;
    await presenter.present(critical);
    expect(api.shake).not.toHaveBeenCalled();
    expect(followPoint).not.toHaveBeenCalled();
    expect(focusPoint).toHaveBeenCalledTimes(1);
    expect(focusPoint).toHaveBeenCalledWith(expect.objectContaining({ x: 15 }));
    expect(flights).toHaveLength(1);
    api.reducedMotion = () => false;
    await presenter.present(critical);
    expect(api.shake).toHaveBeenCalled();
  });

  it('reduced motion keeps the composition for a visible target even outside the central safe zone', async () => {
    const { api, presenter, focusPoint, followPoint } = setup();
    api.reducedMotion = () => true;
    api.isOnScreen = () => true;
    api.isInSafeFrame = () => false;
    await presenter.present(cast('magicMissile', ['hero', 'other']));
    expect(focusPoint).not.toHaveBeenCalled();
    expect(followPoint).not.toHaveBeenCalled();
  });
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
    expect(wait).toHaveBeenNthCalledWith(1, 50);
    expect(wait).toHaveBeenLastCalledWith(110);
    expect(free.target.x).toBeGreaterThan(14);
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

  it.each(['eldritchBlast', 'chromaticOrb', 'scorchingRay'])('tracks each successive %s contact', async (action) => {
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

  it('groups repeated darts but also follows the other impact of a split volley', async () => {
    const { presenter, followPoint, free, flights } = setup();
    await presenter.present(cast('magicMissile', ['hero', 'other', 'hero']));
    expect(flights).toHaveLength(3);
    expect(followPoint).toHaveBeenCalledTimes(2);
    expect(free.goal.target.x).toBe(-10);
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

  it('follows a shot with no creature against it all the way to the exploding prop', async () => {
    const { presenter, api, flights } = setup();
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
    vi.mocked(api.flash).mockImplementation((p) => {
      expect(flights).toHaveLength(1);
      expect(api.isInSafeFrame?.(p)).toBe(true);
    });
    await presenter.present([
      { t: 'actionDeclared', actor: 'enemy', action: 'ranged', targets: { props: ['barrel'] }, seq: 1 },
      { t: 'roll', roll: { id: 'arrow', kind: 'attack', who: 'enemy', outcome: 'success' }, seq: 2 },
      { t: 'prop', prop: 'barrel', fx: 'explode', change: {}, seq: 3 },
    ] as GameEvent[]);
    expect(api.flash).toHaveBeenCalledOnce();
    expect(flights[0]?.at(-1)).toBeGreaterThan(13);
  });

  it('does not shoot twice when shield revises the same attack roll', async () => {
    const { presenter, flights, api } = setup();
    const roll = { kind: 'attack', who: 'enemy', against: 'hero', id: 'a1' };
    await presenter.present([
      { t: 'actionDeclared', actor: 'enemy', action: 'ranged', targets: { entities: ['hero'] }, seq: 1 },
      { t: 'roll', roll: { ...roll, outcome: 'success' }, seq: 2 },
      { t: 'reactionUsed', reaction: 'shield', who: 'hero', seq: 3 },
      { t: 'roll', roll: { ...roll, outcome: 'failure' }, seq: 4 },
    ] as GameEvent[]);
    expect(flights).toHaveLength(1);
    expect(vi.mocked(api.projectiles.fire).mock.calls[0]?.[2].x).toBeGreaterThan(15);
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

  it('respects manual takeover between AI packets and drops the listener on cancellation', async () => {
    const { api, presenter, pan, followPoint, focusPoint, onCameraPan } = setup();
    vi.spyOn(api.session, 'getState').mockReturnValue({
      mode: 'combat',
      combat: { round: 2, index: 0, turn: { actorId: 'enemy' } },
    } as never);
    await presenter.present([{ t: 'turnStarted', actor: 'enemy', seq: 1 } as GameEvent]);
    pan();
    await presenter.present(cast('fireBolt'));
    expect(followPoint).not.toHaveBeenCalled();
    expect(focusPoint).not.toHaveBeenCalled();
    expect(onCameraPan).toHaveBeenCalledOnce();
    presenter.cancel();
    pan();
    await presenter.present(cast('fireBolt'));
    expect(followPoint).toHaveBeenCalledOnce();
  });

  function localCast(action: string, ids = ['enemy']) {
    return cast(action, ids).map((e) => {
      if (e.t === 'actionDeclared') return { ...e, actor: 'hero' };
      if (e.t === 'roll') return { ...e, roll: { ...e.roll, who: 'hero' } };
      return { ...e, source: 'hero' };
    });
  }

  it('re-arms on a fresh local cast after movement pan, then yields to pan during the cast', async () => {
    const { api, presenter, pan, arrive, followPoint, focusPoint, controller } = setup();
    vi.spyOn(api.session, 'getState').mockReturnValue({
      mode: 'combat',
      combat: { round: 2, index: 1, turn: { actorId: 'hero' } },
    } as never);
    controller.focus({ point: to }, { instant: true });
    const walk = presenter.present([move('walk', 'hero')]);
    pan();
    arrive();
    await walk;
    await presenter.present(localCast('fireBolt'));
    expect(followPoint).toHaveBeenCalledOnce();
    expect(focusPoint).toHaveBeenLastCalledWith(expect.objectContaining({ x: 0 }));
    controller.focus({ point: to }, { instant: true });
    focusPoint.mockClear();
    const next = presenter.present(localCast('fireBolt'));
    pan();
    await next;
    expect(followPoint).toHaveBeenCalledOnce();
    expect(focusPoint).not.toHaveBeenCalled();
  });

  it('manual focus during a flight releases the director, including later beats', async () => {
    const { presenter, api, controller, free, focusPoint } = setup();
    const fire = vi.mocked(api.projectiles.fire).getMockImplementation();
    expect.assert(fire);
    vi.mocked(api.projectiles.fire).mockImplementationOnce((...args) => {
      controller.focus({ point: { ...from, x: 6 } });
      return fire(...args);
    });
    await presenter.present(cast('scorchingRay', ['hero', 'other']));
    expect(free.goal.target.x).toBe(6);
    expect(focusPoint).not.toHaveBeenCalled();
  });

  it('recovers the local launch after panning away from both the caster and destination', async () => {
    const { presenter, controller, flights, focusPoint } = setup();
    controller.focus({ point: { ...from, x: -12 } }, { instant: true });
    await presenter.present(localCast('fireBolt'));
    expect(focusPoint.mock.calls[0]?.[0].x).toBe(15);
    expect(flights[0]?.[0]).toBeGreaterThan(12);
    expect(flights[0]?.at(-1)).toBeLessThan(2);
  });

  it.each(['fireball', 'callLightning'])(
    'keeps the player-selected distant %s destination instead of visiting the caster',
    async (action) => {
      const { presenter, focusPoint, followPoint, flights, controller, free } = setup();
      controller.focus({ point: from }, { instant: true });
      await presenter.present([{ t: 'actionDeclared', actor: 'hero', action, targets: { point: from }, seq: 2 }]);
      expect(followPoint).not.toHaveBeenCalled();
      expect(focusPoint).not.toHaveBeenCalled();
      expect(flights.flat().every((x) => x < 1)).toBe(true);
      expect(free.goal.target.x).toBe(0);
    },
  );

  it.each(['callLightning', 'callLightningBolt', 'moonbeam', 'shatter', 'fireball'])(
    'shows local %s before the first strike flash',
    async (action) => {
      const { api, presenter, controller, wait } = setup();
      controller.focus({ point: to }, { instant: true });
      const shots: boolean[] = [];
      vi.mocked(api.flash).mockImplementation((p) => {
        shots.push(!!api.isInSafeFrame?.(p));
      });
      await presenter.present([{ t: 'actionDeclared', actor: 'hero', action, targets: { point: from }, seq: 2 }]);
      expect(shots[0]).toBe(true);
      if (action === 'fireball') expect(wait).toHaveBeenCalledWith(160);
    },
  );

  it.each(['bless', 'holdPerson', 'massHealingWord'])(
    'uses a common centre for local %s, not just the first target',
    async (action) => {
      const { presenter, free, flights } = setup();
      await presenter.present([
        { t: 'actionDeclared', actor: 'hero', action, targets: { entities: ['enemy', 'other'] }, seq: 1 },
      ]);
      expect(free.goal.target.x).toBe(-5);
      expect(flights).toHaveLength(0);
    },
  );

  it.each(['magicMissile', 'scorchingRay', 'eldritchBlast', 'chromaticOrb'])(
    'shows a far second contact after a near first %s',
    async (action) => {
      const { api, presenter, free, controller, flights } = setup();
      controller.focus({ point: to }, { instant: true });
      const point = api.point;
      api.point = (id, where) => (id === 'near' ? new THREE.Vector3(13, 1, 0) : point(id, where));
      await presenter.present(localCast(action, ['near', 'enemy']));
      expect(flights).toHaveLength(2);
      expect(flights[1]?.at(-1)).toBeLessThan(2);
      expect(free.goal.target.x).toBe(0);
    },
  );

  it.each([
    [390, 844],
    [375, 667],
    [1600, 940],
  ])('reserves the HUD after resize to %ix%i', (width, height) => {
    const { host, api, controller } = setup();
    Object.assign(host.size, { width, height });
    controller.update(1 / 60);
    const screen = (x: number, y: number) => new THREE.Vector3(2 * x - 1, 1 - 2 * y, 0).unproject(host.camera);
    expect(api.isInSafeFrame?.(new THREE.Vector3(NaN, 0, 0))).toBe(false);
    expect(api.isInSafeFrame?.(screen(0.5, 0.5))).toBe(true);
    expect(api.isInSafeFrame?.(screen(0.5, 0.74))).toBe(false);
    expect(api.isInSafeFrame?.(screen(0.1, 0.45))).toBe(false);
    expect(api.isInSafeFrame?.(screen(0.5, 0.26))).toBe(true);
  });

  it('shows the trigger on a split counterspell prompt and the reactor on acceptance', async () => {
    const { presenter, controller, free, flights } = setup();
    controller.focus({ point: to }, { instant: true });
    await presenter.present([
      { t: 'actionDeclared', actor: 'enemy', action: 'fireball', targets: { point: to }, seq: 1 },
      {
        t: 'reactionPrompt',
        seq: 2,
        prompt: {
          id: 'rp2',
          who: 'hero',
          reaction: 'counterspell',
          window: 'beforeAction',
          trigger: { actor: 'enemy', action: 'fireball' },
        },
      },
    ]);
    expect(flights).toHaveLength(0);
    expect(free.goal.target.x).toBe(0);
    await presenter.present([{ t: 'reactionUsed', reaction: 'counterspell', who: 'hero', seq: 3 }]);
    expect(free.goal.target.x).toBe(15);
  });

  it.each(['shield', 'parry', 'counterspell', 'hellishRebuke', 'riposte', 'opportunityAttack'])(
    'acquires %s before its effect',
    async (reaction) => {
      const { presenter, api, free } = setup();
      await presenter.present([{ t: 'reactionUsed', reaction, who: 'hero', seq: 3 }]);
      expect(free.goal.target.x).toBe(15);
      expect(api.isInSafeFrame?.(to)).toBe(true);
    },
  );

  it('tracks a moved moonbeam from its old centre and reveals the summon once', async () => {
    const { presenter, focusPoint, api } = setup();
    await presenter.present([
      { t: 'actionDeclared', actor: 'enemy', action: 'moveMoonbeam', targets: { point: to }, seq: 1 },
      { t: 'hazard', op: 'changed', hazard: { center: to, id: 'moon', radius: 2 }, seq: 2 },
    ] as GameEvent[]);
    expect(focusPoint.mock.calls.map(([p]) => p.x)).toEqual([-10, 15]);
    await presenter.present([
      { t: 'actionDeclared', actor: 'hero', action: 'spiritualWeapon', targets: { point: from }, seq: 3 },
      { t: 'spawned', who: 'enemy', seq: 4 },
      { t: 'flag', key: 'spawn:spawn:enemy', value: true, seq: 5 },
    ]);
    expect(api.setVisible).toHaveBeenCalledExactlyOnceWith('enemy', true);
    expect(focusPoint).toHaveBeenLastCalledWith(expect.objectContaining({ x: 0 }));
  });

  it('takes forced push and pull tracks even for local heroes and settles on the landing', async () => {
    const { presenter, followEntity, free, arrive } = setup();
    arrive();
    for (const path of [
      [from, to],
      [to, from],
    ]) {
      await presenter.present([{ t: 'moved', actor: 'hero', kind: 'forced', path, seq: 1, cost: 0 }]);
      expect(followEntity).toHaveBeenLastCalledWith('hero', { onlyIfOffCenter: false });
      expect(free.goal.target.x).toBe(path[1]?.x);
    }
  });

  it('frames hazard creation, standalone damage and an offscreen fall', async () => {
    const { presenter, free } = setup();
    await presenter.present([
      { t: 'hazard', op: 'created', hazard: { id: 'fire', center: to }, seq: 3 },
    ] as GameEvent[]);
    expect(free.goal.target.x).toBe(15);
    await presenter.present([
      { t: 'damage', target: 'other', type: 'fire', amount: 3, crit: false, parts: [], seq: 4 },
    ]);
    expect(free.goal.target.x).toBe(-10);
    await presenter.present([{ t: 'life', who: 'hero', state: 'downed', seq: 5 }]);
    expect(free.goal.target.x).toBe(15);
  });

  it('makes no camera calls when disabled', async () => {
    const { presenter, focus, followEntity, followPoint, focusPoint, onCameraPan, arrive } = setup(false);
    arrive();
    await presenter.present([
      { t: 'turnStarted', actor: 'enemy', seq: 0 },
      move('walk'),
      move('teleport'),
      ...cast('fireball'),
      ...localCast('callLightning'),
      {
        t: 'reactionPrompt',
        seq: 5,
        prompt: { id: 'rp5', who: 'hero', reaction: 'shield', window: 'afterRoll', trigger: { actor: 'enemy' } },
      },
      { t: 'reactionUsed', seq: 6, who: 'hero', reaction: 'shield' },
      { t: 'moved', actor: 'hero', path: [from, to], kind: 'forced', seq: 7, cost: 0 },
      { t: 'life', who: 'hero', state: 'dead', seq: 8 },
      { t: 'spawned', who: 'other', seq: 9 },
    ]);
    for (const method of [focus, followEntity, followPoint, focusPoint, onCameraPan])
      expect(method).not.toHaveBeenCalled();
  });
});
