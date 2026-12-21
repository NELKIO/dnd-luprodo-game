import * as THREE from 'three';
import { Sculpt } from '../sculpt';

export type ForgedWeapon =
  'greatsword' | 'rapier' | 'scimitar' | 'whip' | 'spear' | 'javelin' | 'druidStaff' | 'warhammer';

/** Shared creator/battle silhouettes. Local +Y along the blade, origin at the palm. */
export function forge(kind: ForgedWeapon) {
  const s = new Sculpt();
  const gilt = '#efb958',
    silver = '#e4f6ff',
    steel = '#8193ba',
    leather = '#462140';
  if (kind === 'spear' || kind === 'javelin') {
    const heavy = kind === 'spear';
    const head = heavy ? 0.96 : 0.78;
    s.drum('#985735', 0, (head - 0.56) / 2, 0, 0.022, 0.031, head + 0.56);
    s.drum(leather, 0, 0, 0, 0.036, 0.036, 0.31);
    for (const y of [-0.55, -0.15, 0.15, head - 0.09]) s.drum(gilt, 0, y, 0, 0.04, 0.04, 0.04);
    s.gem(steel, 0, head + 0.08, 0, heavy ? 0.105 : 0.065, 0.21, 0.028);
    s.gem(silver, 0, head + 0.09, 0, 0.035, 0.2, 0.04);
    s.drum(gilt, 0, head - 0.04, 0, 0.046, 0.06, 0.05);
  } else if (kind === 'warhammer') {
    s.rod(leather, [0, -0.23, 0], [0, 0.86, 0], 0.042, 0.048, 8);
    for (const y of [-0.22, 0.51, 0.67, 0.95]) s.drum(gilt, 0, y, 0, 0.067, 0.067, 0.052);
    s.box(steel, 0, 0.82, 0, 0.46, 0.215, 0.19);
    for (const k of [-1, 1]) s.box(silver, k * 0.246, 0.82, 0, 0.078, 0.27, 0.232);
    s.box(gilt, 0, 0.82, 0, 0.175, 0.246, 0.214);
    for (const k of [-1, 1]) s.gem('#7f2840', 0, 0.82, k * 0.108, 0.062, 0.087, 0.026);
  } else if (kind === 'druidStaff') {
    s.rod('#74412b', [0, -0.6, 0], [0, 0.77, 0], 0.033, 0.053);
    for (const k of [-1, 1]) {
      s.rod('#996041', [0, 0.73, 0], [k * 0.15, 0.92, 0], 0.05, 0.042);
      s.rod('#996041', [k * 0.15, 0.92, 0], [k * 0.11, 1.15, 0], 0.042, 0.016);
      s.add(
        k < 0 ? '#3dba7a' : '#96da56',
        new THREE.OctahedronGeometry().scale(0.073, 0.156, 0.042).rotateZ(-k * 0.91),
        k * 0.226,
        0.983,
        0,
      );
      s.rod(gilt, [k * 0.14, 0.91, 0.02], [k * 0.29, 1.04, 0.02], 0.013, 0.005);
    }
    s.gem('#6fffe0', 0, 1.01, 0, 0.105, 0.19, 0.105);
    s.drum(gilt, 0, 0.72, 0, 0.066, 0.078, 0.09);
    s.drum(gilt, 0, -0.58, 0, 0.037, 0.042, 0.075);
  } else {
    const big = kind === 'greatsword';
    const heel = big ? -0.32 : -0.15;
    s.rod(leather, [0, heel, 0], [0, 0.16, 0], 0.034, 0.032, 8);
    s.gem(gilt, 0, heel, 0, 0.064, 0.071, 0.061);
    if (kind === 'whip') {
      s.drum(gilt, 0, 0.16, 0, 0.043, 0.033, 0.068);
      const curve = new THREE.CatmullRomCurve3(
        [
          [0, 0.18],
          [0.12, 0.42],
          [0.32, 0.36],
          [0.37, 0.1],
          [0.25, -0.46],
          [0.37, -0.51],
        ].map(([x, y]) => new THREE.Vector3(x, y, 0)),
      );
      s.add('#8e5335', new THREE.TubeGeometry(curve, 22, 0.022, 6));
      s.gem(gilt, 0.37, -0.51, 0, 0.035, 0.035, 0.035);
    } else {
      const guard = big ? 0.24 : 0.136;
      s.box(gilt, 0, 0.15, 0, guard * 2, big ? 0.069 : 0.037, 0.06);
      if (kind === 'rapier') {
        s.drum(gilt, 0, 0.145, 0, 0.1, 0.036, 0.104, 10);
        s.add(gilt, new THREE.TorusGeometry(0.13, 0.016, 5, 16, Math.PI).rotateZ(-Math.PI / 2), 0, 0.014, 0);
        s.rod(silver, [0, 0.19, 0], [0, 1.21, 0], 0.032, 0.004, 5);
      } else if (kind === 'scimitar') {
        s.relief(
          silver,
          [
            [-0.032, 0.17],
            [0.036, 0.17],
            [0.066, 0.58],
            [0.222, 0.95],
            [0.046, 0.82],
            [-0.038, 0.56],
          ],
          0,
          0.034,
          0.008,
        );
        s.rod(gilt, [0, 0.16, 0], [0.01, 0.54, 0], 0.017, 0.009);
      } else {
        s.relief(
          silver,
          [
            [-0.09, 0.16],
            [0.09, 0.16],
            [0.079, 1.08],
            [0, 1.32],
            [-0.079, 1.08],
          ],
          0,
          0.038,
          0.008,
        );
        s.gem(steel, 0, 0.64, 0, 0.065, 0.58, 0.051);
        s.gem(gilt, 0, 0.22, 0, 0.108, 0.139, 0.056);
        s.gem('#c3324c', 0, 0.22, 0, 0.046, 0.075, 0.075);
      }
    }
  }
  const geo = s.geometry();
  // The support hand on the 2H clips sits ~0.4 units above the right-hand anchor.
  return kind === 'greatsword' ? geo.translate(0, 0.34, 0) : geo;
}
