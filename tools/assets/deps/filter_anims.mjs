// Оставляет в glb только анимации, чьё имя подходит под regex: node filter_anims.mjs <in.glb> <out.glb> <keepRegex>
// Модули резолвятся из deps/node_modules (npm install в deps/).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
const [inp, out, keep] = process.argv.slice(2);
const re = new RegExp(keep);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(inp);
for (const a of doc.getRoot().listAnimations()) if (!re.test(a.getName())) a.dispose();
await doc.transform(prune());
await io.write(out, doc);
