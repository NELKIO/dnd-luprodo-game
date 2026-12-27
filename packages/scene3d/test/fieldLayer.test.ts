import { createSession, type GameSession, type InputMode } from '@luprodo/game';
import { compileMap, type GameState, type Warning, type WeatherId } from '@luprodo/rules';
import * as THREE from 'three';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { buildArena } from '../src/arena';
import { buildBackdrop } from '../src/backdrop';
import type { KitContext } from '../src/buildMap';
import { createFieldLayer } from '../src/fieldLayer';
import { mapKit } from '../src/kitMapping';
import { createMaterialFactory } from '../src/materials/palette';
import { createProp } from '../src/props';
import { presentField } from '../src/scene3d';

const base = createSession({ checkpoint: 'combat', autoAi: false });
afterAll(() => base.dispose?.());
const arenas = ['floodedArchive', 'skyOrrery', 'eclipseForge'] as const;
function setup(id: string, weather: WeatherId) {
  const def = base.content.maps[id];
  if (!def) throw new Error(id);
  const map = compileMap(def);
  const state: GameState = structuredClone(base.getState());
  state.mapId = id;
  if (!state.combat) throw new Error('expected combat');
  state.combat.field = { weather, warnings: [], usedRound: {}, last20: 0 };
  state.combat.round = 1;
  const root = new THREE.Group();
  let input: InputMode = { kind: 'select' };
  const session: GameSession = {
    ...base,
    map,
    getState: () => state,
    input: {
      ...base.input,
      get mode() {
        return input;
      },
    },
  };
  const layer = createFieldLayer({ map, root, session, quality: 'low' });
  layer.sync(state);
  const mesh = (name: string) => root.getObjectByName(`field:${name}`) as THREE.Mesh;
  return {
    map,
    root,
    state,
    session,
    layer,
    mesh,
    aim(mode: InputMode) {
      input = mode;
    },
  };
}
const bolt: Warning = {
  id: '27',
  kind: 'storm',
  action: 'stormBolt',
  pattern: 'stormBolt',
  at: { x: 14.25, y: 0, z: 17.25 },
  anchor: 'rod1',
  dueRound: 2,
};
const lair: Warning = {
  ...bolt,
  kind: 'lair',
  id: '31',
  action: 'meridianStrike',
  anchor: 'rod2',
  at: { x: 22.25, y: 0, z: 17.25 },
};

describe('stage sets and field projection', () => {
  it.each(arenas)('%s uses real brushes, devices and two backdrop batches', (id) => {
    const { map, layer } = setup(id, 'clear');
    const before = JSON.stringify(map.def);
    const kit = mapKit(map);
    for (const hole of map.def.brushes.filter((b) => b.material === 'void')) {
      expect(kit.some((p) => p.brush === hole.id)).toBe(false);
      expect(
        kit
          .filter((p) => p.kind === 'ground')
          .some(
            ({ box: b }) =>
              b.min.x < hole.max.x - 1e-5 &&
              b.max.x > hole.min.x + 1e-5 &&
              b.min.z < hole.max.z - 1e-5 &&
              b.max.z > hole.min.z + 1e-5,
          ),
      ).toBe(false);
    }
    expect(kit.some((p) => /weeds|dirt/.test(p.piece))).toBe(false);
    const mats = createMaterialFactory('flat');
    const kc = { mats } as KitContext;
    const backdrop = buildBackdrop(map, mats);
    expect(backdrop.group.children).toHaveLength(2);
    expect(backdrop.windows.geometry.boundingSphere?.radius).toBeGreaterThan(0);
    const arena = buildArena(map, kc);
    expect(arena.children).toHaveLength(1);
    for (const prop of map.def.props) {
      const view = createProp(kc, map, prop, {});
      expect(view.meshes.length).toBeGreaterThan(0);
      if (prop.kind === 'bookshelf') {
        expect(new THREE.Box3().setFromObject(view.collider).getSize(new THREE.Vector3()).y).toBeCloseTo(2.2);
        view.setState({ destroyed: true });
        expect(view.collider.visible).toBe(false);
      } else if (prop.interact?.includes('use')) {
        view.setState({ active: true });
        expect(view.root.getObjectByName(`device:${prop.id}`)?.visible).toBe(false);
      }
      for (const m of view.meshes) m.geometry.dispose();
      view.dispose();
    }
    expect(JSON.stringify(map.def)).toBe(before);
    arena.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    backdrop.dispose();
    mats.dispose();
    layer.dispose();
  });
  it('only rains through the roof; drained ground and air disappear together', () => {
    const { state, mesh, layer } = setup('floodedArchive', 'rain');
    expect(mesh('surface').userData.patches).toEqual(['N', 'S']);
    const seed = mesh('rain').geometry.getAttribute('seed');
    for (let i = 0; i < seed.count; i++) {
      const x = seed.getX(i),
        z = seed.getZ(i);
      expect((x >= 11 && x < 15 && z >= 6 && z < 11) || (x >= 20 && x < 24 && z >= 17 && z < 22)).toBe(true);
    }
    state.props.drainN = { active: true };
    layer.onImpact([{ t: 'prop', seq: 45, prop: 'drainN', change: { active: true } }]);
    expect(mesh('surface').userData.patches).toEqual(['S']);
    expect(mesh('rain').geometry.getAttribute('seed').count).toBe(seed.count / 2);
    state.props.drainS = { active: true };
    layer.sync(state);
    expect(mesh('surface')).toBeUndefined();
    expect(mesh('rain')).toBeUndefined();
    layer.dispose();
  });
  it('fog: shooter ring on ranged targeting only', () => {
    const { state, mesh, layer, aim } = setup('skyOrrery', 'fog');
    expect(mesh('fog')).toBeDefined();
    expect(mesh('fog-range').visible).toBe(false);
    const action = Object.values(base.content.actions).find(
      (a) => a.resolution.kind === 'attack' && a.resolution.attack === 'rangedWeapon',
    );
    if (!action) throw new Error('ranged attack');
    aim({
      kind: 'targeting',
      choice: { action: action.id },
      actor: state.party.leader,
      needed: 1,
      picked: [],
      targeting: 'creature',
    });
    layer.update(0.01);
    expect(mesh('fog-range').visible).toBe(true);
    expect((mesh('fog-range').geometry as THREE.RingGeometry).parameters.outerRadius).toBe(9);
    aim({ kind: 'select' });
    layer.update(0.01);
    expect(mesh('fog-range').visible).toBe(false);
    layer.dispose();
  });
  it('petals alternate, light survives quench, camp only outside the fight', () => {
    const { state, mesh, layer } = setup('eclipseForge', 'sakura');
    expect(mesh('petals')).toBeDefined();
    expect(mesh('surface').userData.next).toBe('petalsS');
    if (!state.combat?.field) throw new Error('missing field');
    state.combat.round++;
    layer.sync(state);
    expect(mesh('surface').userData.next).toBe('petalsN');
    state.combat.field.weather = 'eclipse';
    state.props.quenchN = { active: true };
    layer.sync(state);
    expect(mesh('petals')).toBeUndefined();
    expect(mesh('light')).toBeDefined();
    expect(mesh('kiln:quenchN').visible).toBe(false);
    expect(mesh('kiln:quenchS').visible).toBe(true);
    state.mode = 'exploration';
    state.flags['w3.campReady'] = 'forge';
    layer.sync(state);
    expect(mesh('camp').visible).toBe(true);
    expect(mesh('light')).toBeUndefined();
    layer.dispose();
  });
  it('storm and lair are distinct even without colour; cancellation, 120 ms contraction and seek', () => {
    const { state, mesh, layer } = setup('skyOrrery', 'storm');
    layer.onImpact([
      { t: 'fieldWarning', warning: bolt, seq: 27 },
      { t: 'fieldWarning', warning: lair, seq: 31 },
    ]);
    expect(mesh('round').userData.names).toEqual(['Р2 · 20', 'Р2 · 20']);
    const geo = mesh('teeth').geometry;
    expect([...geo.getAttribute('storm').array].slice(0, 2)).toEqual([1, 0]);
    expect(geo.getAttribute('zone').getW(1)).toBeCloseTo(3);
    layer.onImpact([
      { t: 'fieldCancelled', id: lair.id, reason: 'quench', seq: 32 },
      { t: 'fieldResolved', id: bolt.id, kind: 'storm', action: bolt.action, at: bolt.at, seq: 33 },
    ]);
    expect(mesh('teeth').userData.ids).toEqual([bolt.id]);
    const angle = mesh('ecliptic:0').rotation.y;
    layer.update(0.06);
    expect(mesh('ecliptic:0').rotation.y).not.toBe(angle);
    expect(geo.getAttribute('zone').getW(0)).toBeCloseTo(0.75);
    layer.update(0.06);
    expect(mesh('teeth').visible).toBe(false);
    state.combat?.field?.warnings.push(lair);
    layer.sync(state);
    layer.update(1);
    expect(mesh('teeth').userData.ids).toEqual([lair.id]);
    expect(mesh('teeth').visible).toBe(true);
    layer.dispose();
  });
  it('skipped presentation snaps to the authoritative live zones, not the skipped packet', () => {
    const { state, mesh, layer, session } = setup('skyOrrery', 'storm');
    const queue = session.presentation;
    const off = queue.subscribe((p) => presentField(layer, session, p));
    queue.attach({ present: () => new Promise<void>(() => {}) });
    try {
      state.combat?.field?.warnings.push(lair);
      const event = { seq: state.seq + 1, t: 'fieldWarning', warning: bolt } as const;
      queue.enqueue([event]);
      queue.notifyImpact([event]);
      expect(mesh('teeth').userData.ids).toEqual([bolt.id]);
      queue.flush();
      expect(mesh('teeth').userData.ids).toEqual([lair.id]);
      state.mode = 'ended';
      layer.sync(state);
      expect(mesh('round').visible).toBe(false);
      expect(mesh('rain')).toBeUndefined();
    } finally {
      queue.attach(null);
      off();
      layer.dispose();
    }
  });
  it('no field: no scene nodes or subscriptions', () => {
    const { layer, root } = setup('trialCourtyard', 'clear');
    layer.update(2);
    expect(root.children).toHaveLength(0);
    layer.dispose();
  });
  it('ten lifecycles release owned meshes and labels without duplicating scene subscriptions or touching RNG', () => {
    const spy = vi.spyOn(base.presentation, 'subscribe');
    try {
      for (let i = 0; i < 10; i++) {
        const { layer, root, state } = setup('skyOrrery', 'storm');
        const rng = structuredClone(state.rng);
        layer.onImpact([{ t: 'fieldWarning', warning: bolt, seq: 27 }]);
        layer.update(0.1);
        const owned = new Set<THREE.BufferGeometry | THREE.Material | THREE.Texture>();
        let draws = 0;
        root.traverseVisible((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          draws++;
          owned.add(o.geometry);
          owned.add(o.material);
          if (o.material.uniforms?.atlas) owned.add(o.material.uniforms.atlas.value);
        });
        expect(draws).toBeLessThanOrEqual(8);
        expect(draws).toBeGreaterThanOrEqual(4);
        const disposed = vi.fn();
        for (const obj of owned) obj.addEventListener('dispose', disposed);
        layer.dispose();
        layer.dispose();
        layer.update(0.05);
        expect(disposed).toHaveBeenCalledTimes(owned.size);
        expect(root.children).toHaveLength(0);
        expect(state.rng).toEqual(rng);
      }
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});
