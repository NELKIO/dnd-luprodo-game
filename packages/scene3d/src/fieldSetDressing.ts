import type { CompiledMap, GameState } from '@luprodo/rules';
import * as THREE from 'three';
import { Sculpt, TAU } from './sculpt';

export function campHearth() {
  const hearth = new Sculpt();
  for (let i = 0; i < 10; i++) {
    const a = (TAU * i) / 10;
    hearth.gem(i % 2 ? '#736779' : '#534c61', Math.cos(a) * 0.55, 0.09, Math.sin(a) * 0.55, 0.22, 0.21, 0.23, a);
  }
  for (const k of [-1, 1]) {
    hearth.rod('#834930', [-0.39, 0.16, k * 0.23], [0.39, 0.16, -k * 0.23], 0.11);
    hearth.rod('#ff7833', [k * 0.24, 0.16, -0.16], [k * 0.12, 0.34, 0.23], 0.069);
  }
  return hearth;
}

/** No colliders. Moving objects stay outside the play volume; post-battle fire is scenery. */
export function fieldSetDressing(root: THREE.Group, map: CompiledMap) {
  const { id, size, field, props } = map.def;
  const objects: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  function put(shape: Sculpt, name: string, x: number, y: number, z: number) {
    const mesh = new THREE.Mesh(
      shape.geometry(),
      new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    );
    mesh.position.set(x, y, z);
    mesh.name = `field:${name}`;
    root.add(mesh);
    objects.push(mesh);
    return mesh;
  }
  const rings: THREE.Mesh[] = [];
  if (id === 'skyOrrery') {
    for (let n = 0; n < 2; n++) {
      const hoop = new Sculpt();
      const r = 6.8 - n * 1.35;
      for (const tilt of [0, 1.28])
        hoop.add(tilt ? '#bf7731' : '#ffce70', new THREE.TorusGeometry(r, 0.14, 6, 56).rotateX(tilt));
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * TAU;
        hoop.box('#ffe195', r * Math.cos(a), r * Math.sin(a), 0, i % 3 ? 0.44 : 0.97, 0.11, 0.21, 0, a);
      }
      hoop.gem('#fff1ba', 0, r, 0, 0.52, 0.52, 0.52);
      const ring = put(hoop, `ecliptic:${n}`, size.w / 2, -1, size.d + 10);
      ring.rotation.x = n ? 0.56 : -0.69;
      rings.push(ring);
    }
  }
  const hearths = new Map<string, THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>>();
  if (id === 'eclipseForge')
    for (const device of field?.devices ?? []) {
      if (device.kind !== 'quench') continue;
      const p = props.find((p) => p.id === device.prop);
      if (!p) continue;
      const heat = new Sculpt();
      for (let i = -3; i <= 3; i++) {
        heat.box('#ff5616', i * 2.9, -1.2, 0, 2.7, 0.35, 4.4);
        heat.box('#ffcd56', i * 2.9, -0.99, 0, 2.37, 0.1, 3.8);
        heat.gem('#ff7a26', i * 2.9, -0.91, 0, 0.68, 1.55, 0.88);
      }
      hearths.set(
        device.prop,
        put(heat, `kiln:${device.prop}`, size.w / 2, 0, p.pos.z < size.d / 2 ? -2.5 : size.d + 2.5),
      );
    }
  let camp: THREE.Mesh | undefined;
  let time = 0;
  return {
    sync(s: Readonly<GameState>) {
      for (const [prop, mesh] of hearths) mesh.visible = !s.props[prop]?.active;
      const ready = !!s.flags['w3.campReady'] || /^echo(Archive|Forge)Camp$/.test(s.dialogue?.dialogueId ?? '');
      if (ready && !camp && !props.some((p) => p.kind === 'camp')) {
        const shape = campHearth();
        for (let i = -1; i <= 1; i++)
          shape.rod(i ? '#ff7b32' : '#ffed91', [i * 0.21, 0.19, 0], [i * 0.14, i ? 0.75 : 1.04, 0.08], 0.2, 0.01);
        const start = map.def.spawns.find((p) => p.faction === 'party')?.pos;
        camp = put(shape, 'camp', (start?.x ?? size.w / 2) + 1.5, start?.y ?? 0, start?.z ?? size.d / 2);
      }
      if (camp) camp.visible = ready;
    },
    update(dt: number) {
      time += dt;
      for (const [i, ring] of rings.entries()) ring.rotation.y += dt * (i ? -0.091 : 0.058);
      for (const mesh of hearths.values()) mesh.material.color.setScalar(1.7 + 0.17 * Math.sin(time * 3));
      if (camp) camp.scale.y = 1 + 0.06 * Math.sin(time * 7);
    },
    dispose() {
      for (const mesh of objects) {
        root.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}
