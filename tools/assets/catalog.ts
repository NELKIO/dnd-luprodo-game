// Генерирует apps/web/public/assets/catalog.json и проверяет, что каждый рантайм-файл покрыт строкой в assets/ATTRIBUTION.md.
// Запуск: node --experimental-strip-types tools/assets/catalog.ts [--check]
// --check: только проверки (покрытие ATTRIBUTION.md, лимит размера, согласованность catalog.json), без записи; exit 1 при проблемах.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PUBLIC = join(ROOT, 'apps/web/public/assets');
const ATTRIBUTION = join(ROOT, 'assets/ATTRIBUTION.md');
const CHECK = process.argv.includes('--check');
const MAX_MODEL_BYTES = 2 * 1024 * 1024;

type Kind = 'character' | 'prop' | 'kit' | 'animationLib';
interface ModelEntry {
  file: string;
  kind: Kind;
  animations: string[];
  bbox: [number, number, number];
  pack: string;
  license: string;
  bytes: number;
}

const LICENSE: Record<string, string> = {
  'kaykit-adventurers': 'CC0-1.0',
  'kaykit-skeletons': 'CC0-1.0',
  'kaykit-animations': 'CC0-1.0',
  'kaykit-dungeon': 'CC0-1.0',
  'quaternius-ual': 'CC0-1.0',
  'quaternius-fantasy-props': 'CC0-1.0',
  'quaternius-medieval-village': 'CC0-1.0',
  'kenney-fantasy-ui-borders': 'CC0-1.0',
  'kenney-ui-pack-adventure': 'CC0-1.0',
  polyhaven: 'CC0-1.0',
  'oga-animated-wolf': 'CC-BY-4.0',
};
function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

// ---------- ATTRIBUTION ----------
function globToRe(g: string): RegExp {
  const esc = g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*');
  return new RegExp(`^${esc}$`);
}
function loadAttributionPatterns(): RegExp[] {
  const text = readFileSync(ATTRIBUTION, 'utf8');
  const pats: RegExp[] = [];
  for (const line of text.split('\n')) {
    if (!line.startsWith('|')) continue;
    for (const m of line.matchAll(/`([^`]+)`/g)) pats.push(globToRe(m[1] as string));
  }
  return pats;
}

// ---------- GLB ----------
interface Gltf {
  nodes?: { children?: number[]; mesh?: number; skin?: number; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[];
  scenes?: { nodes?: number[] }[];
  scene?: number;
  meshes?: { primitives: { attributes: Record<string, number> }[] }[];
  accessors?: { min?: number[]; max?: number[]; normalized?: boolean; componentType: number }[];
  animations?: { name?: string }[];
}
function readGlbJson(file: string): Gltf {
  const b = readFileSync(file);
  if (b.readUInt32LE(0) !== 0x46546c67) throw new Error(`${file}: not a GLB`);
  const len = b.readUInt32LE(12);
  return JSON.parse(b.subarray(20, 20 + len).toString('utf8')) as Gltf;
}
type M = number[];
const ident = (): M => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mul(a: M, b: M): M {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r]! += a[k * 4 + r]! * b[c * 4 + k]!;
  return o;
}
function trs(t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]): M {
  const [x, y, z, w] = q as [number, number, number, number];
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  return [
    (1 - 2 * (yy + zz)) * s[0]!, 2 * (xy + wz) * s[0]!, 2 * (xz - wy) * s[0]!, 0,
    2 * (xy - wz) * s[1]!, (1 - 2 * (xx + zz)) * s[1]!, 2 * (yz + wx) * s[1]!, 0,
    2 * (xz + wy) * s[2]!, 2 * (yz - wx) * s[2]!, (1 - 2 * (xx + yy)) * s[2]!, 0,
    t[0]!, t[1]!, t[2]!, 1,
  ];
}
const NORM_DIV: Record<number, number> = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };

function modelInfo(file: string): { animations: string[]; bbox: [number, number, number] } {
  const j = readGlbJson(file);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  // у персонажей в glb лежат спрятанные предметы (оружие, щиты): габарит берём только по скин-мешам (узлы с skin)
  const hasSkinned = (j.nodes ?? []).some((n) => n.mesh !== undefined && n.skin !== undefined);
  const visit = (i: number, parent: M): void => {
    const n = j.nodes![i]!;
    const local = n.matrix ?? trs(n.translation, n.rotation, n.scale);
    const world = mul(parent, local);
    if (n.mesh !== undefined && (!hasSkinned || n.skin !== undefined)) {
      for (const p of j.meshes![n.mesh]!.primitives) {
        const a = j.accessors![p.attributes.POSITION!]!;
        if (!a.min || !a.max) continue;
        const d = a.normalized ? NORM_DIV[a.componentType] ?? 1 : 1;
        for (let c = 0; c < 8; c++) {
          const v = [0, 1, 2].map((k) => ((c >> k) & 1 ? a.max![k]! : a.min![k]!) / d);
          for (let k = 0; k < 3; k++) {
            const w = world[k]! * v[0]! + world[4 + k]! * v[1]! + world[8 + k]! * v[2]! + world[12 + k]!;
            min[k] = Math.min(min[k]!, w);
            max[k] = Math.max(max[k]!, w);
          }
        }
      }
    }
    for (const c of n.children ?? []) visit(c, world);
  };
  const scene = j.scenes?.[j.scene ?? 0];
  for (const r of scene?.nodes ?? []) visit(r, ident());
  const r3 = (x: number): number => Math.round(x * 1000) / 1000;
  const bbox: [number, number, number] = Number.isFinite(min[0]!) ? [r3(max[0]! - min[0]!), r3(max[1]! - min[1]!), r3(max[2]! - min[2]!)] : [0, 0, 0];
  return { animations: (j.animations ?? []).map((a) => a.name ?? ''), bbox };
}

// ---------- классификация ----------
function kindOf(pack: string, rel: string): Kind {
  if (pack === 'kaykit-animations' || pack === 'quaternius-ual') return 'animationLib';
  if (rel.startsWith('characters/')) return 'character';
  if (pack === 'oga-animated-wolf') return 'character';
  if (pack === 'kaykit-dungeon') return /^(wall|floor|stairs|pillar|column|barrier|trunk)/.test(rel) ? 'kit' : 'prop';
  if (pack === 'quaternius-medieval-village') return /^Prop_/.test(rel) ? 'prop' : 'kit';
  return 'prop';
}

function pngSize(file: string): [number, number] {
  const b = readFileSync(file);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

// ---------- main ----------
// габариты скин-моделей считаются по исходникам (build_runtime.sh -> bbox_skinned.json)
const skinnedBbox: Record<string, [number, number, number]> = JSON.parse(readFileSync(join(ROOT, 'tools/assets/bbox_skinned.json'), 'utf8'));
const patterns = loadAttributionPatterns();
const all = walk(PUBLIC).filter((f) => !f.endsWith('catalog.json'));
const runtime = all.filter((f) => {
  const pack = relative(PUBLIC, f).split('/')[0]!;
  return pack in LICENSE; // чужие каталоги (art/ и т.п.) каталог не трогает
});
const missing = runtime.map((f) => relative(PUBLIC, f)).filter((rel) => !patterns.some((re) => re.test(rel)));
if (missing.length) {
  console.error(`ATTRIBUTION.md не покрывает ${missing.length} файл(ов), например:\n  ${missing.slice(0, 10).join('\n  ')}`);
  process.exit(1);
}

const catalog: {
  models: Record<string, ModelEntry>;
  textures: Record<string, { diffuse: string; normal: string; arm: string; size: number; pack: string; license: string }>;
  hdri: Record<string, { file: string; pack: string; license: string }>;
  ui: Record<string, { file: string; width: number; height: number; pack: string; license: string }>;
} = { models: {}, textures: {}, hdri: {}, ui: {} };
const oversize: string[] = [];

for (const f of runtime) {
  const rel = relative(PUBLIC, f);
  const [pack, ...restParts] = rel.split('/') as [string, ...string[]];
  const rest = restParts.join('/');
  if (f.endsWith('.glb')) {
    const bytes = statSync(f).size;
    if (bytes > MAX_MODEL_BYTES) oversize.push(`${rel} (${bytes})`);
    const info = modelInfo(f);
    const sk = skinnedBbox[rel];
    if (sk) info.bbox = sk;
    const name = rest.replace(/\.glb$/, '');
    const key = `${pack}/${name}`;
    catalog.models[key] = { file: `assets/${rel}`, kind: kindOf(pack, rest), animations: info.animations, bbox: info.bbox, pack, license: LICENSE[pack]!, bytes };
  } else if (pack === 'polyhaven' && rest.startsWith('hdri/')) {
    const name = rest.replace(/^hdri\//, '').replace(/\.hdr$/, '');
    catalog.hdri[name] = { file: `assets/${rel}`, pack, license: LICENSE[pack]! };
  } else if (pack === 'polyhaven' && rest.startsWith('textures/') && rest.endsWith('_diff_1k.jpg')) {
    const name = rest.split('/')[1]!;
    const base = `assets/polyhaven/textures/${name}/${name}`;
    catalog.textures[name] = { diffuse: `${base}_diff_1k.jpg`, normal: `${base}_nor_gl_1k.jpg`, arm: `${base}_arm_1k.jpg`, size: 1024, pack, license: LICENSE[pack]! };
  } else if (pack.startsWith('kenney-') && f.endsWith('.png')) {
    const [width, height] = pngSize(f);
    catalog.ui[`${pack}/${rest.replace(/\.png$/, '')}`] = { file: `assets/${rel}`, width, height, pack, license: LICENSE[pack]! };
  }
}
for (const [k, t] of Object.entries(catalog.textures)) {
  for (const p of [t.diffuse, t.normal, t.arm]) if (!existsSync(join(ROOT, 'apps/web/public', p))) throw new Error(`${k}: нет файла ${p}`);
}
if (oversize.length) {
  console.error(`Модели больше 2 МиБ:\n  ${oversize.join('\n  ')}`);
  process.exit(1);
}
const out = `${JSON.stringify(catalog, null, 1)}\n`;
const catalogPath = join(PUBLIC, 'catalog.json');
if (CHECK) {
  if (!existsSync(catalogPath) || readFileSync(catalogPath, 'utf8') !== out) {
    console.error('catalog.json отсутствует или устарел: запустите catalog.ts без --check');
    process.exit(1);
  }
  console.log(`check OK: models=${Object.keys(catalog.models).length} textures=${Object.keys(catalog.textures).length} hdri=${Object.keys(catalog.hdri).length} ui=${Object.keys(catalog.ui).length}`);
  process.exit(0);
}
mkdirSync(PUBLIC, { recursive: true });
writeFileSync(catalogPath, out);
console.log(`catalog.json: models=${Object.keys(catalog.models).length} textures=${Object.keys(catalog.textures).length} hdri=${Object.keys(catalog.hdri).length} ui=${Object.keys(catalog.ui).length}`);
