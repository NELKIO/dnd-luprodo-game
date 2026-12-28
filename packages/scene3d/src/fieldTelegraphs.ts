import type { GameSession } from '@luprodo/game';
import { type GameEvent, toMeters, type Warning } from '@luprodo/rules';
import * as THREE from 'three';

// A tiny pixel alphabet keeps the sign sharp at 450p, without DOM, fonts or a shared texture.
const glyphs: Record<string, number[]> = {
  Р: [14, 9, 9, 14, 8, 8, 8],
  R: [14, 9, 9, 14, 12, 10, 9],
  '·': [0, 0, 0, 6, 6, 0, 0],
  0: [6, 9, 9, 9, 9, 9, 6],
  1: [2, 6, 2, 2, 2, 2, 7],
  2: [6, 9, 1, 2, 4, 8, 15],
  3: [14, 1, 1, 6, 1, 1, 14],
  4: [2, 6, 10, 10, 15, 2, 2],
  5: [15, 8, 8, 14, 1, 1, 14],
  6: [6, 8, 8, 14, 9, 9, 6],
  7: [15, 1, 1, 2, 4, 4, 4],
  8: [6, 9, 9, 6, 9, 9, 6],
  9: [6, 9, 9, 7, 1, 1, 6],
};

function signs(names: string[]) {
  const width = Math.max(...names.map((s) => s.length)) * 5 + 3;
  const pixels = new Uint8Array(width * 11 * names.length);
  names.forEach((text, i) => {
    const offset = Math.floor((width - text.length * 5 + 1) / 2);
    [...text].forEach((char, j) => {
      glyphs[char]?.forEach((line, y) => {
        for (let x = 0; x < 4; x++) if (line & (8 >> x)) pixels[(11 * i + 8 - y) * width + offset + j * 5 + x] = 255;
      });
    });
  });
  const texture = new THREE.DataTexture(pixels, width, 11 * names.length, THREE.RedFormat);
  texture.needsUpdate = true;
  return texture;
}

interface Zone {
  warning: Warning;
  radius: number;
  remaining?: number;
}

/** Two draws regardless of pattern size. Each quad has its own metre radius and impact timer. */
export function fieldTelegraphs(root: THREE.Group, session: GameSession) {
  const zones = new Map<string, Zone>();
  const ringMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `attribute vec4 zone; attribute float storm; varying vec2 p; varying float sky;
      void main(){p=position.xy;sky=storm;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(zone.xyz+vec3(p.x*zone.w,.065,p.y*zone.w),1.);
      }`,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    fragmentShader: `varying vec2 p; varying float sky;
      void main(){
        float r=length(p);
        if(r>1.) discard;
        float tooth=abs(fract(atan(p.y,p.x)*2.54648)-.5);
        float edge=min(.91,.70+tooth*1.25);
        bool hatch=sky>.5 ? fract((p.x+p.y)*5.)<.22 : length(fract(p*5.)-.5)<.2;
        vec3 ink=vec3(.025,.013,.046);
        vec3 tint=sky>.5 ? vec3(1.,.83,.24) : vec3(1.,.21,.13);
        if(r>edge-.045) gl_FragColor=vec4((r<edge || r>.966)?ink:mix(tint,vec3(1.),.43),.99);
        else gl_FragColor=vec4(hatch?tint:ink,hatch?.70:.19);
        #include <colorspace_fragment>
      }`,
  });
  const labelMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    uniforms: { atlas: { value: null }, rows: { value: 1 }, aspect: { value: 3 } },
    vertexShader: `attribute vec4 zone; attribute float row; varying vec2 v; uniform float rows,aspect;
      void main(){
        v=vec2(uv.x,(uv.y+row)/rows);
        vec4 mv=modelViewMatrix*vec4(zone.xyz,1.);
        mv.xy+=vec2(position.x*aspect,position.y)*.4+vec2(0.,zone.w*.78);
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader: `uniform sampler2D atlas; varying vec2 v;
      void main(){ gl_FragColor=vec4(mix(vec3(.015,.01,.04),vec3(1.,.95,.76),texture2D(atlas,v).r),.96);
        #include <colorspace_fragment>
      }`,
  });
  const quad = new THREE.PlaneGeometry(2, 2);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setIndex(quad.index);
  geo.setAttribute('position', quad.attributes.position as THREE.BufferAttribute);
  geo.setAttribute('uv', quad.attributes.uv as THREE.BufferAttribute);
  quad.dispose();
  const ring = new THREE.Mesh(geo, ringMat),
    label = new THREE.Mesh(geo, labelMat);
  ring.name = 'field:teeth';
  label.name = 'field:round';
  // Below selection icons, above the path and hand-drawn strokes.
  ring.renderOrder = 905;
  label.renderOrder = 919;
  ring.frustumCulled = label.frustumCulled = false;
  ring.visible = label.visible = false;
  root.add(ring, label);
  let atlas: THREE.DataTexture | undefined;
  const roundGlyph = () =>
    typeof document !== 'undefined' && /^en(?:-|$)/i.test(document.documentElement?.lang ?? '') ? 'R' : 'Р';
  let prefix = roundGlyph();
  // Reuse buffers across seeks and impacts; grow only for unusually large custom patterns.
  let buffer: THREE.InstancedBufferAttribute;
  let kinds: THREE.InstancedBufferAttribute;
  function reserve(capacity: number) {
    buffer = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    kinds = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    geo.setAttribute('zone', buffer);
    geo.setAttribute('storm', kinds);
    geo.setAttribute(
      'row',
      new THREE.InstancedBufferAttribute(
        Float32Array.from({ length: capacity }, (_, i) => i),
        1,
      ),
    );
  }
  reserve(8);
  function place() {
    let i = 0;
    for (const {
      warning: { at },
      radius,
      remaining,
    } of zones.values()) {
      buffer.setXYZW(i++, at.x, at.y, at.z, radius * (remaining === undefined ? 1 : remaining / 0.12));
    }
    buffer.needsUpdate = true;
  }
  function rebuild() {
    atlas?.dispose();
    atlas = undefined;
    ring.visible = label.visible = zones.size > 0;
    const list = [...zones.values()];
    prefix = roundGlyph();
    const names = list.map(({ warning: w }) => `${prefix}${w.dueRound} · 20`);
    label.userData.names = names;
    ring.userData.ids = [...zones.keys()];
    labelMat.uniforms.atlas = { value: null };
    geo.instanceCount = list.length;
    if (!list.length) return;
    if (list.length > buffer.count) {
      geo.dispose();
      reserve(list.length);
    }
    list.forEach((zone, i) => {
      kinds.setX(i, Number(zone.warning.kind === 'storm'));
    });
    kinds.needsUpdate = true;
    place();
    atlas = signs(names);
    labelMat.uniforms.atlas = { value: atlas };
    labelMat.uniforms.rows = { value: list.length };
    labelMat.uniforms.aspect = { value: atlas.image.width / 11 };
  }
  function add(w: Warning) {
    const target = session.content.actions[w.action]?.targeting;
    if (target?.type === 'area') zones.set(w.id, { warning: w, radius: toMeters(target.size) });
  }
  return {
    sync(warnings: readonly Warning[]) {
      zones.clear();
      for (const w of warnings) add(w);
      rebuild();
    },
    onImpact(events: readonly GameEvent[], reduce: boolean) {
      let changed = false;
      for (const e of events) {
        if (e.t === 'fieldWarning' && !zones.has(e.warning.id)) {
          add(e.warning);
          changed = true;
        }
        if (e.t === 'fieldResolved') {
          const zone = zones.get(e.id);
          if (zone && zone.remaining === undefined) zone.remaining = reduce ? 0 : 0.12;
        }
        if (e.t === 'fieldCancelled' || (reduce && e.t === 'fieldResolved')) changed = zones.delete(e.id) || changed;
        if (e.t === 'combatEnded') {
          zones.clear();
          changed = true;
        }
      }
      if (changed) rebuild();
    },
    update(dt: number) {
      let changed = false,
        animate = false;
      for (const [id, z] of zones) {
        if (z.remaining === undefined) continue;
        z.remaining -= dt;
        animate = true;
        if (z.remaining <= 1e-6) {
          zones.delete(id);
          changed = true;
        }
      }
      if (changed || (atlas && prefix !== roundGlyph())) rebuild();
      else if (animate) place();
    },
    dispose() {
      root.remove(ring, label);
      zones.clear();
      atlas?.dispose();
      geo.dispose();
      ringMat.dispose();
      labelMat.dispose();
    },
  };
}
