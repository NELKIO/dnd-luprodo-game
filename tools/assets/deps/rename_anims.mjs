// Убирает префикс "Armature|" и суффикс "|Baked frames" из имён клипов: node rename_anims.mjs <in.glb> <out.glb>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const [inp, out] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(inp);
for (const a of doc.getRoot().listAnimations()) a.setName(a.getName().replace(/^Armature\|/, '').replace(/\|Baked frames$/, ''));
await io.write(out, doc);
