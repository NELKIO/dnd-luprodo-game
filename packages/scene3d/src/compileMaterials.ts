import type { Camera, Object3D, Scene, WebGLRenderer } from 'three';

/** Three's compileAsync requests KHR_parallel_shader_compile even when unavailable.
 * Still prewarm every variant on those drivers, using the synchronous path instead. */
export async function compileMaterials(renderer: WebGLRenderer, batch: Object3D, camera: Camera, scene?: Scene) {
  if (renderer.extensions?.has('KHR_parallel_shader_compile') === false) renderer.compile(batch, camera, scene);
  else await renderer.compileAsync(batch, camera, scene);
}
