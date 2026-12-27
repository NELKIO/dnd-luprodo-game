import type { DamageType } from '@luprodo/rules';
import { authoring, ORIGINAL } from '../../src/pack';

const A = authoring('campaign-stage0', ORIGINAL);

// Private environmental bursts, never added to a creature's actions or spell list.
function burst(id: string, radius: number, ability: 'dex' | 'con', dc: number, dice: string, type: DamageType) {
  return A.action(id, {
    icon: 'explosion',
    tags: ['harmful'],
    economy: 'free',
    targeting: { type: 'area', shape: 'sphere', size: { m: radius }, origin: 'point', range: { m: 0 } },
    resolution: { kind: 'save', ability, dc },
    outcomes: { onSaveFail: [{ e: 'damage', amount: { dice }, type }], onSaveSuccess: 'half' },
  });
}

export const FIELD_ACTIONS = [
  burst('stormBolt', 1.5, 'dex', 14, '2d6', 'lightning'),
  burst('boilingLine', 3, 'dex', 14, '3d6', 'fire'),
  burst('tornBinding', 1.5, 'dex', 14, '2d6', 'bludgeoning'),
  burst('meridianStrike', 3, 'con', 16, '4d6', 'thunder'),
  burst('poles', 1.5, 'dex', 15, '3d6', 'force'),
  burst('blackBrand', 3, 'con', 17, '5d6', 'necrotic'),
  burst('whiteTemper', 1.5, 'dex', 17, '4d6', 'fire'),
];
export const FIELD_PROPS = [A.prop('drain'), A.prop('relay'), A.prop('quench')];
