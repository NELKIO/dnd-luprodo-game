/**
 * Загрузка ассетов среза: каталог `catalog.json` (B3), glTF с meshopt-сжатием, текстуры Poly Haven, HDRI.
 * Всё кэшируется по ключу; `dispose()` освобождает загруженное. Пути каталога (`assets/<pack>/…`) отсчитываются
 * от `assetsBase` (по умолчанию `/assets`, как у UI).
 */
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

export interface CatalogModel {
  file: string;
  kind: 'character' | 'prop' | 'kit' | 'animationLib';
  animations?: string[];
  bbox: [number, number, number];
  pack: string;
  license: string;
  bytes: number;
}
export interface CatalogTexture {
  diffuse: string;
  normal: string;
  arm: string;
  size: number;
}
export interface Catalog {
  models: Record<string, CatalogModel>;
  textures: Record<string, CatalogTexture>;
  hdri: Record<string, { file: string }>;
}

/** Готовая модель: сцена glTF (не изменять — клонировать) и клипы. */
export interface LoadedModel {
  key: string;
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

export interface PbrSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  /** AO (R), roughness (G), metalness (B). */
  arm: THREE.Texture;
}

export interface AssetLoader {
  readonly catalog: Catalog;
  url(file: string): string;
  model(key: string): Promise<LoadedModel>;
  /** Уже загруженная модель (после `model`), иначе исключение. */
  get(key: string): LoadedModel;
  has(key: string): boolean;
  pbr(key: string, repeat?: number): Promise<PbrSet>;
  hdri(key: string): Promise<THREE.DataTexture>;
  texture(file: string, srgb?: boolean): Promise<THREE.Texture>;
  dispose(): void;
}

/** `assets/kaykit-dungeon/wall.glb` → `<base>/kaykit-dungeon/wall.glb`. */
export function resolveAsset(base: string, file: string): string {
  const b = base.replace(/\/+$/, '');
  return `${b}/${file.replace(/^assets\//, '')}`;
}

export async function createAssetLoader(assetsBase: string, fetchImpl: typeof fetch = fetch): Promise<AssetLoader> {
  const res = await fetchImpl(resolveAsset(assetsBase, 'catalog.json'));
  if (!res.ok) throw new Error(`scene3d.catalog: ${res.status}`);
  const catalog = (await res.json()) as Catalog;
  const gltf = new GLTFLoader();
  gltf.setMeshoptDecoder(MeshoptDecoder);
  const texLoader = new THREE.TextureLoader();
  const models = new Map<string, Promise<LoadedModel>>();
  const ready = new Map<string, LoadedModel>();
  const textures = new Map<string, Promise<THREE.Texture>>();
  const owned = new Set<THREE.Texture>();
  const hdris = new Map<string, Promise<THREE.DataTexture>>();
  const url = (file: string) => resolveAsset(assetsBase, file);
  let disposed = false;
  const gone = () => new Error('scene3d.assetsDisposed');
  /** Загрузка, завершившаяся после `dispose`, освобождается сразу (быстрый F9 посреди `init`). */
  const own = <T extends THREE.Texture>(t: T): T => {
    if (disposed) {
      t.dispose();
      throw gone();
    }
    owned.add(t);
    return t;
  };
  const disposeModel = (m: LoadedModel) => {
    m.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
        mat.dispose();
      }
    });
  };

  const loader: AssetLoader = {
    catalog,
    url,
    model(key) {
      if (disposed) return Promise.reject(gone());
      let p = models.get(key);
      if (!p) {
        const entry = catalog.models[key];
        if (!entry) return Promise.reject(new Error(`scene3d.unknownModel: ${key}`));
        p = gltf.loadAsync(url(entry.file)).then((g: GLTF) => {
          const m: LoadedModel = { key, scene: g.scene, animations: g.animations };
          if (disposed) {
            disposeModel(m);
            throw gone();
          }
          ready.set(key, m);
          return m;
        });
        models.set(key, p);
      }
      return p;
    },
    get(key) {
      const m = ready.get(key);
      if (!m) throw new Error(`scene3d.modelNotLoaded: ${key}`);
      return m;
    },
    has: (key) => ready.has(key),
    texture(file, srgb = true) {
      if (disposed) return Promise.reject(gone());
      const k = `${file}|${srgb}`;
      let p = textures.get(k);
      if (!p) {
        p = texLoader.loadAsync(url(file)).then((t) => {
          t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          t.wrapS = THREE.RepeatWrapping;
          t.wrapT = THREE.RepeatWrapping;
          t.anisotropy = 4;
          return own(t);
        });
        textures.set(k, p);
      }
      return p;
    },
    async pbr(key) {
      const e = catalog.textures[key];
      if (!e) throw new Error(`scene3d.unknownTexture: ${key}`);
      const [map, normalMap, arm] = await Promise.all([
        loader.texture(e.diffuse, true),
        loader.texture(e.normal, false),
        loader.texture(e.arm, false),
      ]);
      return { map, normalMap, arm };
    },
    hdri(key) {
      if (disposed) return Promise.reject(gone());
      let p = hdris.get(key);
      if (!p) {
        const e = catalog.hdri[key];
        if (!e) return Promise.reject(new Error(`scene3d.unknownHdri: ${key}`));
        p = new HDRLoader().loadAsync(url(e.file)).then((t) => {
          t.mapping = THREE.EquirectangularReflectionMapping;
          return own(t);
        });
        hdris.set(key, p);
      }
      return p;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const t of owned) t.dispose();
      owned.clear();
      for (const m of ready.values()) disposeModel(m);
      ready.clear();
      models.clear();
      textures.clear();
      hdris.clear();
    },
  };
  return loader;
}
