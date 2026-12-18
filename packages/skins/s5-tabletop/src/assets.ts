/**
 * Загрузка ассетов S5: каталог `catalog.json` (B3), glTF с meshopt, текстуры (арт стенди, PBR стола).
 * Пути каталога `assets/<pack>/…` отсчитываются от `assetsBase` (как у UI и scene3d). Всё кэшируется;
 * `dispose()` освобождает загруженные текстуры и геометрии.
 */
import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

interface CatalogModel {
  file: string;
  bbox: [number, number, number];
}
interface CatalogTexture {
  diffuse: string;
  normal: string;
  arm: string;
}
export interface Catalog {
  models: Record<string, CatalogModel>;
  textures: Record<string, CatalogTexture>;
}

export interface Assets {
  url(file: string): string;
  /** Сцена модели (не изменять — `clone`). `null`, если ключа нет или загрузка не удалась. */
  model(key: string): Promise<THREE.Group | null>;
  texture(file: string, srgb: boolean): Promise<THREE.Texture | null>;
  pbr(key: string): Promise<{ map: THREE.Texture; normalMap: THREE.Texture; arm: THREE.Texture } | null>;
  dispose(): void;
}

export function resolveAsset(base: string, file: string): string {
  return `${base.replace(/\/+$/, '')}/${file.replace(/^assets\//, '')}`;
}

export async function createAssets(base: string): Promise<Assets> {
  let catalog: Catalog = { models: {}, textures: {} };
  try {
    const res = await fetch(resolveAsset(base, 'catalog.json'));
    if (res.ok) catalog = (await res.json()) as Catalog;
  } catch (err) {
    console.warn('s5.catalog', err);
  }
  const gltf = new GLTFLoader();
  gltf.setMeshoptDecoder(MeshoptDecoder);
  const texLoader = new THREE.TextureLoader();
  const models = new Map<string, Promise<THREE.Group | null>>();
  const textures = new Map<string, Promise<THREE.Texture | null>>();
  const url = (file: string) => resolveAsset(base, file);

  const api: Assets = {
    url,
    model(key) {
      let p = models.get(key);
      if (!p) {
        const m = catalog.models[key];
        p = m
          ? gltf.loadAsync(url(m.file)).then(
              (g) => g.scene,
              (err) => {
                console.warn('s5.model', key, err);
                return null;
              },
            )
          : Promise.resolve(null);
        models.set(key, p);
      }
      return p;
    },
    texture(file, srgb) {
      const key = `${file}|${srgb}`;
      let p = textures.get(key);
      if (!p) {
        p = texLoader.loadAsync(url(file)).then(
          (t) => {
            t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
            t.anisotropy = 8;
            return t;
          },
          (err) => {
            console.warn('s5.texture', file, err);
            return null;
          },
        );
        textures.set(key, p);
      }
      return p;
    },
    async pbr(key) {
      const t = catalog.textures[key];
      if (!t) return null;
      const [map, normalMap, arm] = await Promise.all([
        api.texture(t.diffuse, true),
        api.texture(t.normal, false),
        api.texture(t.arm, false),
      ]);
      return map && normalMap && arm ? { map, normalMap, arm } : null;
    },
    dispose() {
      for (const p of textures.values()) void p.then((t) => t?.dispose());
      for (const p of models.values())
        void p.then((g) =>
          g?.traverse((o) => {
            const mesh = o as THREE.Mesh;
            mesh.geometry?.dispose();
          }),
        );
      textures.clear();
      models.clear();
    },
  };
  return api;
}
