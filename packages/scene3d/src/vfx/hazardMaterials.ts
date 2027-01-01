import type { MaterialRequest } from '../materials/palette';

// The warmup rig and live instances must agree on the surface hook (notably
// stone's world-space detail), instancing and alpha pass.
export const hazardMaterials = {
  tentacles: {
    kind: 'prop',
    color: '#341654',
    emissive: '#6c24c4',
    emissiveIntensity: 1.15,
    roughness: 0.24,
    metalness: 0.38,
  },
  force: { kind: 'prop', color: 0x87faff, emissive: 0x338fc4, transparent: true, opacity: 0.31 },
  spikes: { kind: 'stone', color: '#ffffff', roughness: 0.88, metalness: 0.1 },
} satisfies Record<string, MaterialRequest>;
