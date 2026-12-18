// Габариты скинированных моделей по ИСХОДНЫМ (неквантованным) glb: node bbox.mjs <out.json> <runtimeRel>=<src.glb> ...
// В оптимизированных файлах масштаб квантования лежит в inverse bind matrices, поэтому по ним габарит не восстановить.
import { writeFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const [out, ...pairs] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const res = {};
const mulv = (m, v) => [0, 1, 2].map((k) => m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2] + m[12 + k]);
for (const p of pairs) {
  const i = p.indexOf('=');
  const key = p.slice(0, i);
  const doc = await io.read(p.slice(i + 1));
  const nodes = doc.getRoot().listNodes();
  const skinned = nodes.filter((n) => n.getMesh() && n.getSkin());
  const use = skinned.length ? skinned : nodes.filter((n) => n.getMesh());
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const n of use) {
    const w = n.getWorldMatrix();
    for (const prim of n.getMesh().listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      const v = [0, 0, 0];
      for (let k = 0; k < pos.getCount(); k++) {
        pos.getElement(k, v);
        const t = skinned.length ? v : mulv(w, v);
        for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a], t[a]); max[a] = Math.max(max[a], t[a]); }
      }
    }
  }
  res[key] = [0, 1, 2].map((a) => Math.round((max[a] - min[a]) * 1000) / 1000);
}
writeFileSync(out, `${JSON.stringify(res, null, 1)}\n`);
