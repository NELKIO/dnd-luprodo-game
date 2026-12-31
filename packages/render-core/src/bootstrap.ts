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
  /** Physical backbuffer area, independent of CSS dimensions and DPR. */
  maxRenderPixels?: number;
  /** Прозрачный фон холста (скин рисует фон CSS). */
  alpha?: boolean;
  /** Release stale renderer caches on loss and rebuild on the same canvas. Consumers must rebind postprocessing. */
  rebuildOnRestore?: boolean;
  powerPreference?: WebGLPowerPreference;
}

/** Освободить геометрии, материалы и текстуры поддерева (общие ресурсы освобождаются один раз). */
export function disposeObject3D(
  root: THREE.Object3D,
  seen = new Set<object>(),
  skipSkeleton?: (s: THREE.Skeleton) => boolean,
): void {
  const texture = (value: unknown) => {
    if (!(value instanceof THREE.Texture) || seen.has(value) || value.userData.shared || value.isRenderTargetTexture)
      return;
    seen.add(value);
    value.dispose();
  };
  const disposeMaterial = (m: THREE.Material) => {
    if (seen.has(m)) return;
    seen.add(m);
    for (const v of Object.values(m)) texture(v);
    const uniforms = (m as THREE.ShaderMaterial).uniforms;
    if (uniforms)
      for (const u of Object.values(uniforms)) {
        if (Array.isArray(u.value)) for (const value of u.value) texture(value);
        else texture(u.value);
      }
    m.dispose();
  };
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (o instanceof THREE.Light && !seen.has(o)) {
      seen.add(o);
      o.dispose(); // Shadow-casting lights own render targets outside the scene graph.
    }
    if (o instanceof THREE.InstancedMesh && !seen.has(o)) {
      seen.add(o);
      o.dispose(); // instanceMatrix, instanceColor and morphTexture are not geometry attributes.
    }
    if (o instanceof THREE.SkinnedMesh && o.skeleton && !seen.has(o.skeleton) && !skipSkeleton?.(o.skeleton)) {
      seen.add(o.skeleton);
      o.skeleton.dispose();
    }
    if (mesh.geometry && !seen.has(mesh.geometry)) {
      seen.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) for (const m of mat) disposeMaterial(m);
    else if (mat) disposeMaterial(mat);
  });
}

/** Use the actual drawing context, not a second probe canvas or a browser/OS heuristic. */
export function isSoftwareWebGL(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = (info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER);
  return /swiftshader|llvmpipe|softpipe|mesa offscreen|microsoft basic render/i.test(renderer);
}

export type ThreeContext = ThreeCtx &
  Required<Pick<ThreeCtx, 'setPixelRatio'>> & { readonly softwareRenderer: boolean };

export function createThreeContext(container: HTMLElement, opts: ThreeCtxOptions): ThreeContext {
  const parameters = {
    antialias: opts.antialias,
    alpha: opts.alpha ?? false,
    powerPreference: opts.powerPreference ?? 'default',
  };
  let renderer = new THREE.WebGLRenderer(parameters);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const softwareRenderer = isSoftwareWebGL(renderer.getContext());
  const canvas = renderer.domElement;
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.touchAction = 'none';
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const fallbackCamera = new THREE.PerspectiveCamera(40, 1, 0.1, 600);
  const size: ViewSize = { width: 1, height: 1, pixelRatio: -1 };
  const dimension = (n: number) => (Number.isFinite(n) ? Math.max(1, Math.floor(n)) : 1);
  const listeners = new Set<(s: ViewSize) => void>();
  let disposed = false;

  let override: PixelRatioSource | null = null;
  const pickRatio = (width: number, height: number) => {
    const dpr = globalThis.devicePixelRatio || 1;
    if (typeof override === 'number') return override;
    if (override) return override(width, height, dpr);
    const ratio = opts.pixelRatio ?? Math.min(dpr, opts.maxPixelRatio ?? 2);
    return softwareRenderer ? Math.min(1, ratio) : ratio;
  };

  // Three recreates its caches on restore but leaves old geometry/texture
  // dispose listeners referring to invalid GL handles. Drain them while lost.
  let lost = false;
  const onLost = (event: Event) => {
    event.preventDefault();
    if (disposed || lost) return;
    lost = true;
    scene.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) o.dispatchEvent({ type: 'dispose' });
    });
    renderer.dispose();
  };
  const onRestored = () => {
    if (disposed || !lost) return;
    const old = renderer;
    renderer = new THREE.WebGLRenderer({ ...parameters, canvas });
    renderer.outputColorSpace = old.outputColorSpace;
    renderer.toneMapping = old.toneMapping;
    renderer.toneMappingExposure = old.toneMappingExposure;
    renderer.shadowMap.enabled = old.shadowMap.enabled;
    renderer.shadowMap.type = old.shadowMap.type;
    renderer.info.autoReset = old.info.autoReset;
    renderer.setDrawingBufferSize(size.width, size.height, size.pixelRatio);
    lost = false;
  };
  if (opts.rebuildOnRestore) {
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
  }
  const ctx: ThreeContext = {
    softwareRenderer,
    camera: fallbackCamera,
    get renderer() {
      return renderer;
    },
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
      const width = dimension(w ?? container.clientWidth);
      const height = dimension(h ?? container.clientHeight);
      const r = Math.min(pickRatio(width, height), Math.sqrt((opts.maxRenderPixels ?? Infinity) / (width * height)));
      const ratio = Number.isFinite(r) && r > 0 ? Math.max(r, 1 / Math.min(width, height)) : 1;
      if (width === size.width && height === size.height && ratio === size.pixelRatio) return;
      size.width = width;
      size.height = height;
      size.pixelRatio = ratio;
      // setPixelRatio also resizes the old buffer. Commit CSS size and DPR together.
      if (!lost) renderer.setDrawingBufferSize(width, height, ratio);
      const cam = ctx.camera;
      if ((cam as THREE.PerspectiveCamera).isPerspectiveCamera) {
        (cam as THREE.PerspectiveCamera).aspect = width / height;
        cam.updateProjectionMatrix();
      }
      for (const fn of listeners) fn(size);
    },
    render() {
      if (!disposed && !lost) renderer.render(scene, ctx.camera);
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
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      if (!lost) {
        renderer.dispose();
        renderer.forceContextLoss();
      }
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
