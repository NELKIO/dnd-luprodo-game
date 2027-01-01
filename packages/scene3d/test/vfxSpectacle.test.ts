import { createSession } from '@luprodo/game';
import type { GameEvent } from '@luprodo/rules';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { gradientSky } from '../src/lighting';
import { createLightPool } from '../src/lightPool';
import { createPresenter, type PresentApi } from '../src/present';
import { createAuras } from '../src/vfx/buff';
import { createParticleSystem } from '../src/vfx/particles';
import { createProjectiles } from '../src/vfx/projectile';

const at = new THREE.Vector3(4, 0, 3);
const centers = [at, new THREE.Vector3(-4, 0, 2), new THREE.Vector3(6, 1, -6), new THREE.Vector3(-5, 0, -4)];
const camera = new THREE.PerspectiveCamera();
const noop = () => {};

function arena(reduced = false, speed: 1 | 1.5 | 2 = 1) {
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  scene.add(root);
  scene.fog = new THREE.FogExp2('#8398bd', 0.02);
  const sky = gradientSky();
  const shader = sky.material as THREE.ShaderMaterial;
  const lights = new THREE.Group();
  lights.name = 'lights';
  const sun = new THREE.DirectionalLight('#ffddaa', 2);
  const hemi = new THREE.HemisphereLight('#aaccff', '#635555');
  lights.add(sun, hemi);
  const colors = [
    sun.color,
    hemi.color,
    hemi.groundColor,
    scene.fog.color,
    ...['top', 'mid', 'horizon'].map((k) => shader.uniforms[k]?.value as THREE.Color),
  ];
  const base = colors.map((c) => c.clone());
  const particles = createParticleSystem(() => reduced);
  const fx = particles.combat;
  expect.assert(fx);
  const pool = createLightPool(root);
  const projectiles = createProjectiles(particles, pool);
  root.add(particles.group, projectiles.group, lights, sky);
  const resources = new Map<THREE.BufferGeometry | THREE.Material, number>();
  const seen = new Set<string>();
  function inspect() {
    for (const group of [particles.group, projectiles.group])
      group.traverse((o) => {
        if (!(o instanceof THREE.Mesh || o instanceof THREE.Points)) return;
        seen.add(o.name);
        for (const r of [o.geometry, ...[o.material].flat()]) {
          if (resources.has(r)) continue;
          resources.set(r, 0);
          r.addEventListener('dispose', () => resources.set(r, (resources.get(r) ?? 0) + 1));
        }
      });
  }
  const step = (dt: number) => {
    inspect();
    particles.update(dt, camera, 720);
    pool.update(dt);
    projectiles.update(dt);
  };
  const session = createSession({ autoAi: false });
  const shake = vi.fn<(strength: number, duration: number) => void>();
  const hitStop = vi.fn<(seconds: number) => void>();
  const api: PresentApi = {
    session,
    particles,
    projectiles,
    auras: createAuras(particles),
    character: () => undefined,
    prop: () => undefined,
    point: (id, where) => (id === 'target' ? at.clone() : new THREE.Vector3()).setY(where === 'feet' ? 0 : 1.05),
    surfaces: { create: noop, change: noop, remove: async () => {} },
    faceToward: noop,
    setVisible: noop,
    refreshEquipment: noop,
    focus: noop,
    camera: { shake },
    shake: vi.fn(),
    hitStop,
    reducedMotion: () => reduced,
    flash: (p, c, i = 10, d = 0.4) => pool.flash(p, c, i, d),
    wait: async (ms) => step(ms / 1000),
  };
  const presenter = createPresenter(api, {}, { followTurns: false, speed: 1, getNpcSpeed: () => speed });
  let seq = 0;
  function cast(action: string, slotLevel?: number) {
    const targets =
      action === 'meteorSwarm'
        ? { point: at, points: centers.slice(1) }
        : action === 'fireball'
          ? { point: at }
          : ['wish', 'timeStop', 'greaterDivineIntervention', 'holyNimbus'].includes(action)
            ? {}
            : { entities: ['target'] };
    const decl: GameEvent = { t: 'actionDeclared', seq: ++seq, actor: 'kairen', action, targets, slotLevel };
    return presenter.present([decl]);
  }
  const marks = () => fx.spectacle.scarsGroup.children.filter((o) => o.name.startsWith('vfx:scar:'));
  function dispose(cancel = true) {
    inspect();
    if (cancel) presenter.cancel();
    api.auras.clear();
    projectiles.dispose();
    particles.dispose();
    sky.geometry.dispose();
    shader.dispose();
    session.dispose();
    expect(colors).toEqual(base);
    expect(pool.busy).toBe(0);
    expect(marks()).toHaveLength(0);
    expect(fx?.vfxGroup.children).toHaveLength(0);
    for (const [resource, count] of resources) expect(count, resource.type).toBe(1);
  }
  return { api, fx, pool, colors, base, step, cast, shake, hitStop, presenter, marks, dispose, seen };
}

describe('Stage 1B combat spectacle', () => {
  it('counter-rotates the seal, borrows a single key light and restores overlapping sky, fog and light pulses', () => {
    const a = arena();
    const s = a.fx.spectacle;
    try {
      s.anticipate(at, '#ff3344', 2, false);
      s.pulse('#ff4015', 1);
      expect(s.flash(at, '#ff4015', 32, 0.4)).toBe(true);
      a.step(0.2);
      expect(a.fx.vfxGroup.getObjectByName('vfx:anticipation:seal:1')?.rotation.z).toBeGreaterThan(0);
      expect(a.fx.vfxGroup.getObjectByName('vfx:anticipation:seal:-1')?.rotation.z).toBeLessThan(0);
      expect(a.colors.every((c, i) => !c.equals(a.base[i] as THREE.Color))).toBe(true);
      expect(a.pool.lights.find((l) => l.intensity > 0)?.intensity).toBeCloseTo(8);
      s.pulse('#1199ff', 2);
      s.flash(centers[1] as THREE.Vector3, '#1199ff', 24, 0.3);
      expect(a.pool.busy).toBe(1);
      a.step(0.32);
      expect(a.pool.busy).toBe(0);
      expect(a.fx.vfxGroup.children).toHaveLength(0);
      expect(a.colors).not.toEqual(a.base);
      a.step(0.4);
      expect(a.colors).toEqual(a.base);
    } finally {
      a.dispose();
    }
  });
  it('releases the key light and restores the arena on direct particle teardown mid-cast', async () => {
    const a = arena();
    try {
      await a.cast('wish', 9);
      expect(a.pool.busy).toBe(1);
      expect(a.colors).not.toEqual(a.base);
      expect(a.marks()).toHaveLength(1);
    } finally {
      a.dispose(false);
    }
  });
  it('selects all twelve Epic Boons at level 19 and the class capstone at 20', async () => {
    const a = arena();
    try {
      const hero = Object.values(a.api.session.getState().entities)[0];
      expect.assert(hero);
      const boons = Object.keys(a.api.session.content.features).filter((id) => id.startsWith('boonOf'));
      expect(boons).toHaveLength(12);
      let seq = 0;
      for (const id of boons) {
        hero.epicBoonIds = [id];
        await a.presenter.present([{ t: 'levelUp', who: hero.id, level: 19, hp: 10, seq: ++seq }]);
        expect(a.fx.vfxGroup.getObjectByName(`vfx:${id}:ascension`), id).toBeDefined();
        a.step(2);
      }
      hero.features.push('threeExtraAttacks');
      await a.presenter.present([{ t: 'levelUp', who: hero.id, level: 20, hp: 10, seq: ++seq }]);
      expect(a.fx.vfxGroup.getObjectByName('vfx:threeExtraAttacks:slash:2')).toBeDefined();
      expect(a.hitStop).toHaveBeenCalledOnce();
    } finally {
      a.dispose();
    }
  });
  it('bounds scar history, fades on the arena clock and disposes both evicted and expired meshes', () => {
    const a = arena();
    try {
      for (let i = 0; i < 9; i++) {
        a.fx.spectacle.scar(i === 8 ? 'molten' : i % 2 ? 'rift' : 'frost', new THREE.Vector3(i, 0, 0), 3);
        a.step(0);
      }
      expect(a.marks()).toHaveLength(9);
      expect(a.marks().some((m) => m.position.x === 0)).toBe(false);
      const lava = a.marks().find((m) => m.name.endsWith('molten')) as THREE.Mesh<
        THREE.BufferGeometry,
        THREE.MeshBasicMaterial
      >;
      const peak = lava.material.opacity;
      a.step(8);
      expect(lava.material.opacity).toBeGreaterThan(0);
      expect(lava.material.opacity).toBeLessThan(peak);
      a.step(4);
      expect(a.marks()).toHaveLength(2);
      a.step(5);
      expect(a.marks()).toHaveLength(0);
    } finally {
      a.dispose();
    }
  });
  it.each([1, 1.5, 2] as const)('overlaps recovery with a single contact hold at %fx', async (speed) => {
    const a = arena(false, speed);
    try {
      const wait = vi.spyOn(a.api, 'wait');
      await a.cast('chainLightning', 6);
      expect(wait.mock.calls.map(([ms]) => ms * speed)).toEqual([160, 280]);
    } finally {
      a.dispose();
    }
  });
  it.each([1, 1.5, 2] as const)(
    'runs full spells at %fx, including staggered contacts, with no orphan resources',
    async (speed) => {
      const a = arena(false, speed);
      try {
        await a.cast('meteorSwarm', 9);
        expect(a.shake).toHaveBeenCalledTimes(4);
        expect(a.shake).toHaveBeenLastCalledWith(0.72, 0.53 / speed);
        expect(a.hitStop).toHaveBeenCalledTimes(2);
        expect(a.hitStop.mock.calls.every(([t]) => t >= 0.035 && t <= 0.075)).toBe(true);
        expect(
          a
            .marks()
            .filter((m) => m.name.endsWith('molten'))
            .map((m) => m.position.x),
        ).toEqual(centers.map((p) => p.x));
        expect(a.pool.busy).toBe(1);
        expect(a.colors).not.toEqual(a.base);
        for (const action of [
          'timeStop',
          'powerWordKill',
          'wish',
          'greaterDivineIntervention',
          'holyNimbus',
          'chainLightning',
          'disintegrate',
          'sunburst',
        ]) {
          a.step(2);
          expect(a.colors).toEqual(a.base);
          expect(a.fx.vfxGroup.children).toHaveLength(0);
          await a.cast(action);
        }
        for (const name of [
          'anticipation:spires',
          'meteorSwarm:preview',
          'blast:pressure',
          'blast:fireCap',
          'timeStop:hours',
          'powerWordKill:implosion',
          'wish:zenith',
          'greaterDivineIntervention:orison:2',
          'holyNimbus:ascension',
          'scar:sigil',
          'scar:rift',
        ])
          expect(a.seen.has(`vfx:${name}`), name).toBe(true);
        a.step(18);
        expect(a.fx.vfxGroup.children).toHaveLength(0);
        expect(a.marks()).toHaveLength(0);
        expect(a.pool.busy).toBe(0);
      } finally {
        a.dispose();
      }
    },
  );
  it.each([false, true])('keeps the Fireball blast at projectile contact (cancel in flight: %s)', async (cancel) => {
    const a = arena();
    try {
      const flight = a.cast('fireball', 3);
      for (let i = 0; i < 24 && !a.api.projectiles.group.children.length; i++) await Promise.resolve();
      expect(a.api.projectiles.group.children).toHaveLength(1);
      a.step(0.06);
      expect(a.pool.busy).toBe(1);
      expect(a.marks()).toHaveLength(0);
      expect(a.shake).not.toHaveBeenCalled();
      if (cancel) a.presenter.cancel();
      else a.step(0.32);
      await flight;
      expect(a.api.projectiles.group.children).toHaveLength(0);
      expect(a.seen.has('vfx:blast:pressure')).toBe(!cancel);
      expect(a.marks()).toHaveLength(cancel ? 0 : 2);
      expect(a.shake).toHaveBeenCalledTimes(cancel ? 0 : 1);
      expect(a.pool.busy).toBe(cancel ? 0 : 1);
      a.step(18);
      expect(a.api.particles.live).toBe(0);
    } finally {
      a.dispose();
    }
  });
  it('distinguishes weapon crits, Divine Smite, a rolled Blade of Disaster and a boss nova', async () => {
    const a = arena();
    try {
      const attack = (action: string, seq: number) =>
        a.presenter.present([
          { t: 'actionDeclared', actor: 'kairen', action, seq, targets: { entities: ['target'] } },
          {
            t: 'roll',
            seq: seq + 1,
            roll: {
              id: `r${seq}`,
              kind: 'attack',
              who: 'kairen',
              against: 'target',
              mode: 'normal',
              mods: [],
              d20: [20],
              kept: 20,
              total: 25,
              outcome: 'critSuccess',
            },
          },
          {
            t: 'damage',
            seq: seq + 2,
            source: 'kairen',
            target: 'target',
            type: 'slashing',
            crit: true,
            amount: 22,
            parts: [],
          },
        ]);
      await a.cast('divineSmite', 2);
      expect(a.seen.has('vfx:divineSmite:judgement')).toBe(true);
      await a.cast('constellationNova');
      expect(a.shake).toHaveBeenCalledWith(0.56, 0.45);
      a.step(2);
      await attack('meleeAttack', 3);
      expect(a.seen.has('vfx:strike:ribbon')).toBe(true);
      expect(a.seen.has('vfx:crit:doubleCross')).toBe(true);
      expect(a.hitStop).toHaveBeenCalledWith(0.055);
      await attack('bladeOfDisaster', 6);
      expect(a.seen.has('vfx:bladeOfDisaster:sever')).toBe(true);
      a.step(3);
    } finally {
      a.dispose();
    }
  });
  it('cancels between meteor contacts without leaving delayed strikes, pooled lights, decals or color changes', async () => {
    const a = arena();
    try {
      a.api.wait = async (ms) => {
        a.step(ms / 1000);
        if (a.shake.mock.calls.length === 1) {
          expect(a.colors).not.toEqual(a.base);
          expect(a.pool.busy).toBe(1);
          a.presenter.cancel();
        }
      };
      await a.cast('meteorSwarm', 9);
      expect(a.shake).toHaveBeenCalledTimes(1);
      expect(a.fx.vfxGroup.children).toHaveLength(0);
      expect(a.marks()).toHaveLength(0);
      expect(a.pool.busy).toBe(0);
      expect(a.colors).toEqual(a.base);
    } finally {
      a.dispose();
    }
  });
  it('holds a fading contact pose for reduced-motion sunburst even without a per-cast flag', () => {
    const a = arena(true);
    try {
      a.fx.highSpell({ action: 'sunburst', from: new THREE.Vector3(), at, speed: 1.5 });
      a.step(0.04);
      const layers = a.fx.vfxGroup.children.filter(
        (m): m is THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> =>
          m instanceof THREE.Mesh && m.name === 'vfx:sunburst',
      );
      expect(layers.length).toBeGreaterThan(0);
      const pose = () => layers.map((m) => [m.position.toArray(), m.scale.toArray(), m.quaternion.toArray()]);
      const before = pose();
      const opacity = layers.map((m) => m.material.opacity);
      a.step(0.08);
      expect(pose()).toEqual(before);
      expect(layers.some((m, i) => m.material.opacity < (opacity[i] ?? 0))).toBe(true);
    } finally {
      a.dispose();
    }
  });
  it('keeps target cues but suppresses arena pulses, spires, shock fronts, shake and hit-stop in reduced motion', async () => {
    const a = arena(true);
    try {
      await a.cast('meteorSwarm', 9);
      await a.cast('powerWordKill', 9);
      expect(a.seen.has('vfx:anticipation:seal:1')).toBe(true);
      expect(a.seen.has('vfx:anticipation:spires')).toBe(false);
      expect(a.seen.has('vfx:blast:pressure')).toBe(false);
      expect(a.seen.has('vfx:meteorSwarm:meteor:0')).toBe(false);
      expect(a.seen.has('vfx:scar:smoke')).toBe(false);
      expect(a.shake).not.toHaveBeenCalled();
      expect(a.api.shake).not.toHaveBeenCalled();
      expect(a.hitStop).not.toHaveBeenCalled();
      expect(a.colors).toEqual(a.base);
    } finally {
      a.dispose();
    }
  });
});
