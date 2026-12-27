import type { GameSession } from '@luprodo/game';
import { type CompiledMap, type FieldPatch, FOG_RANGE, type GameState, patchActive } from '@luprodo/rules';
import * as THREE from 'three';
import { fieldAir } from './atmosphere';
import { rngFrom } from './kitMapping';
import { fieldSurface } from './surfaces';

export function fieldWeather(root: THREE.Group, map: CompiledMap, session: GameSession, high: boolean) {
  const clock = { value: 0 };
  const patches = map.def.field?.patches ?? [];
  const clearingCount = patches.filter((p) => p.kind === 'petals').length;
  const meshes: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] = [];
  let key = '';
  let sight: THREE.Mesh | undefined;
  let state: Readonly<GameState>;
  function clear() {
    for (const mesh of meshes) {
      root.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    meshes.length = 0;
    sight = undefined;
  }
  function sync(s: Readonly<GameState>) {
    state = s;
    const weather = s.mode === 'combat' ? s.combat?.field?.weather : undefined;
    const round = s.combat?.round ?? 1;
    const index = weather === 'sakura' && clearingCount ? (round - 1) % clearingCount : 0;
    const mask = patches.map((p) => (p.disabledBy && s.props[p.disabledBy]?.active ? '0' : '1')).join('');
    const nextKey = `${weather}:${index}:${mask}`;
    if (key === nextKey) return;
    key = nextKey;
    clear();
    if (!weather) return;
    const rain = weather === 'rain' || weather === 'storm';
    const next =
      clearingCount > 1 && weather === 'sakura'
        ? patches.find((p) => p.kind === 'petals' && patchActive(s, session.content, p, round + 1))
        : undefined;
    const active = patches.filter((p) => p === next || patchActive(s, session.content, p));
    // Roof holes inside a pool control precipitation, not a second water surface.
    const floors = active.filter(
      (p) =>
        p.kind !== 'exposed' ||
        !active.some(
          (q) =>
            q.kind === 'water' && q.floorY === p.floorY && q.x0 <= p.x0 && q.x1 >= p.x1 && q.z0 <= p.z0 && q.z1 >= p.z1,
        ),
    );
    if (floors.length) meshes.push(fieldSurface(floors, next, clock));
    const seeds: number[] = [];
    const scatter = (p: Pick<FieldPatch, 'x0' | 'x1' | 'z0' | 'z1' | 'floorY' | 'id'>, density: number) => {
      const rand = rngFrom(`${map.def.id}:${p.id}`);
      const w = p.x1 - p.x0,
        d = p.z1 - p.z0;
      const count = Math.ceil(Math.min(320, w * d * density) * (high ? 1 : 0.5));
      for (let i = 0; i < count; i++) seeds.push(p.x0 + w * rand(), p.floorY, p.z0 + d * rand(), rand());
    };
    for (const p of active) {
      if (p.kind === 'exposed') scatter(p, 5);
      if (p.kind === 'petals' && p !== next) scatter(p, 6);
      if (p.kind === 'light') scatter(p, 0.55);
    }
    if (weather === 'fog') {
      scatter({ id: 'mist', floorY: 0, x0: 0, x1: map.def.size.w, z0: 0, z1: map.def.size.d }, 0.065);
      const geo = new THREE.RingGeometry(FOG_RANGE - 0.1, FOG_RANGE, 128).rotateX(-Math.PI / 2);
      const ring = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({ color: '#e4ffff', transparent: true, opacity: 0.91, depthWrite: false }),
      );
      ring.renderOrder = 900;
      ring.name = 'field:fog-range';
      ring.visible = false;
      sight = ring;
      meshes.push(ring);
    }
    if (seeds.length)
      meshes.push(
        fieldAir(rain ? 'rain' : weather === 'sakura' ? 'petals' : weather === 'fog' ? 'fog' : 'light', seeds, clock),
      );
    for (const mesh of meshes) root.add(mesh);
  }
  return {
    sync,
    update(dt: number) {
      clock.value += dt;
      if (!sight) return;
      const mode = session.input.mode;
      sight.visible = false;
      if (mode.kind !== 'targeting') return;
      const def = session.content.actions[mode.choice.action];
      const patch = def?.variants?.find((v) => v.id === mode.choice.variant)?.patch;
      const strike = (patch?.outcomes ?? def?.outcomes)?.always?.find((effect) => effect.e === 'attack');
      const resolution =
        (strike && session.content.actions[strike.with]?.resolution) ?? patch?.resolution ?? def?.resolution;
      if (resolution?.kind !== 'attack' || !resolution.attack.startsWith('ranged')) return;
      const pos = mode.castFrom ?? session.live.get(mode.actor)?.pos ?? state.entities[mode.actor]?.pos;
      if (!pos) return;
      sight.visible = true;
      sight.position.set(pos.x, pos.y + 0.07, pos.z);
    },
    dispose: clear,
  };
}
