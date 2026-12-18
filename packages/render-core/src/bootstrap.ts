/**
 * Контекст Three.js: `WebGLRenderer` (этап 0 — без WebGPU), сцена, активная камера, ресайз по `ResizeObserver`,
 * DPR с ограничением и полное освобождение ресурсов.
 */
import * as THREE from 'three';
import type { PixelRatioSource, ThreeCtx, ViewSize } from './types';

export interface ThreeCtxOptions {
  antialias: boolean;
  /** DPR рендера; по умолчанию `min(devicePixelRatio, maxPixelRatio)`. */
  pixelRatio?: number;
  /** Верхний предел DPR по умолчанию (2). */
  maxPixelRatio?: number;
  /** Прозрачный фон холста (скин рисует фон CSS). */
  alpha?: boolean;
  powerPreference?: WebGLPowerPreference;
}

/** Освободить геометрии, материалы и текстуры поддерева (общие ресурсы освобождаются один раз). */
export function disposeObject3D(root: THREE.Object3D): void {
  const seen = new Set<object>();
  const disposeMaterial = (m: THREE.Material) => {
    if (seen.has(m)) return;
    seen.add(m);
    for (const v of Object.values(m)) {
      if (v instanceof THREE.Texture && !seen.has(v)) {
        seen.add(v);
        v.dispose();
      }
    }
    const uniforms = (m as THREE.ShaderMaterial).uniforms;
    if (uniforms) {
      for (const u of Object.values(uniforms)) {
        if (u.value instanceof THREE.Texture && !seen.has(u.value)) {
          seen.add(u.value);
          u.value.dispose();
        }
      }
    }
    m.dispose();
  };
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry && !seen.has(mesh.geometry)) {
      seen.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) for (const m of mat) disposeMaterial(m);
    else if (mat) disposeMaterial(mat);
  });
}

/** Контекст `createThreeContext`: `setPixelRatio` всегда есть. */
export type ThreeContext = ThreeCtx & Required<Pick<ThreeCtx, 'setPixelRatio'>>;

export function createThreeContext(container: HTMLElement, opts: ThreeCtxOptions): ThreeContext {
  const renderer = new THREE.WebGLRenderer({
    antialias: opts.antialias,
    alpha: opts.alpha ?? false,
    powerPreference: opts.powerPreference ?? 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const canvas = renderer.domElement;
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.touchAction = 'none';
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const fallbackCamera = new THREE.PerspectiveCamera(40, 1, 0.1, 600);
  const size: ViewSize = { width: 1, height: 1, pixelRatio: 1 };
  const listeners = new Set<(s: ViewSize) => void>();
  let disposed = false;

  let override: PixelRatioSource | null = null;
  const pickRatio = (width: number, height: number) => {
    const dpr = globalThis.devicePixelRatio || 1;
    if (typeof override === 'number') return override;
    if (override) return override(width, height, dpr);
    return opts.pixelRatio ?? Math.min(dpr, opts.maxPixelRatio ?? 2);
  };

  const ctx: ThreeContext = {
    camera: fallbackCamera,
    renderer,
    scene,
    canvas,
    container,
    size,
    get disposed() {
      return disposed;
    },
    onResize(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    resize(w, h) {
      if (disposed) return;
      const width = Math.max(1, Math.floor(w ?? container.clientWidth));
      const height = Math.max(1, Math.floor(h ?? container.clientHeight));
      const r = pickRatio(width, height);
      const ratio = Number.isFinite(r) && r > 0 ? r : 1;
      if (width === size.width && height === size.height && ratio === size.pixelRatio) return;
      size.width = width;
      size.height = height;
      size.pixelRatio = ratio;
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
      const cam = ctx.camera;
      if ((cam as THREE.PerspectiveCamera).isPerspectiveCamera) {
        (cam as THREE.PerspectiveCamera).aspect = width / height;
        cam.updateProjectionMatrix();
      }
      for (const fn of listeners) fn(size);
    },
    render() {
      if (!disposed) renderer.render(scene, ctx.camera);
    },
    setPixelRatio(ratio) {
      override = ratio;
      if (disposed) return;
      // Размер прежний — сравнение в `resize` пропустит только неизменный DPR.
      ctx.resize(size.width, size.height);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      observer?.disconnect();
      mql?.removeEventListener('change', onDpr);
      listeners.clear();
      disposeObject3D(scene);
      scene.clear();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };

  const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => ctx.resize()) : null;
  observer?.observe(container);
  // Смена DPR (перенос окна на другой монитор) не меняет размер контейнера — слушаем media query текущего DPR.
  let mql: MediaQueryList | null = null;
  const onDpr = () => {
    mql?.removeEventListener('change', onDpr);
    size.pixelRatio = -1;
    ctx.resize();
    watchDpr();
  };
  const watchDpr = () => {
    if (disposed || typeof matchMedia === 'undefined' || opts.pixelRatio !== undefined) return;
    mql = matchMedia(`(resolution: ${globalThis.devicePixelRatio || 1}dppx)`);
    mql.addEventListener('change', onDpr);
  };
  watchDpr();
  ctx.resize();
  return ctx;
}
