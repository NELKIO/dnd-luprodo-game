import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadBundle, STAGE0_PACKS, validateBundle } from '../src';

const bundle = loadBundle(STAGE0_PACKS);
const here = dirname(fileURLToPath(import.meta.url));
const portraitsDir = resolve(here, '../../../apps/web/public/assets/art/portraits/painted');

describe('arena weapon ranges', () => {
  it.each([
    ['handCrossbow', 12, 19.5],
    ['shortbow', 16.5, 25.5],
    ['lightCrossbow', 16.5, 25.5],
    ['heavyCrossbow', 18, 30],
    ['longbow', 19.5, 33],
  ] as const)('%s compiles to %s m normal and %s m maximum', (id, normal, maximum) => {
    expect(bundle.items[id]?.weapon).toMatchObject({ rangeNormal: { m: normal }, rangeLong: { m: maximum } });
  });
});

describe('species roster, action icons & portrait integrity', () => {
  it('provides all 5 core D&D 2024 playable species (plus gnome) with authentic traits and RU/EN loc', () => {
    for (const id of ['human', 'elf', 'dwarf', 'halfling', 'tiefling', 'gnome'] as const) {
      const sp = bundle.species[id];
      expect(sp, id).toBeDefined();
      expect(bundle.loc.ru[sp?.name ?? '']?.trim(), `${id}@ru`).toBeTruthy();
      expect(bundle.loc.en[sp?.name ?? '']?.trim(), `${id}@en`).toBeTruthy();
      expect(sp?.speed).toEqual({ m: 9 });
      expect(sp?.traits.length ?? 0).toBeGreaterThan(0);
      for (const traitId of sp?.traits ?? []) {
        const feat = bundle.features[traitId];
        expect(feat, `${id}:${traitId}`).toBeDefined();
        expect(bundle.loc.ru[feat?.name ?? '']?.trim(), `${traitId}@ru`).toBeTruthy();
        expect(bundle.loc.en[feat?.name ?? '']?.trim(), `${traitId}@en`).toBeTruthy();
      }
    }
    expect(bundle.species.halfling?.size).toEqual(['small']);
    expect(bundle.species.elf?.size).toEqual(['medium']);
    expect(bundle.species.dwarf?.size).toEqual(['medium']);
    expect(bundle.features.dwarvenToughness?.modifiers).toContainEqual({ m: 'hpMax', add: { level: 'character' } });
    expect(bundle.features.dwarvenResilience?.modifiers).toContainEqual({
      m: 'resistance',
      types: ['poison'],
      level: 'resist',
    });
    expect(bundle.features.keenSenses?.modifiers).toContainEqual({ m: 'proficiency', in: ['perception'] });
    expect(validateBundle(bundle)).toEqual({ errors: [], warnings: [] });
  });

  it('assigns distinct icon keys to Rogue cunning actions', () => {
    const dash = bundle.actions.cunningDash?.icon;
    const disengage = bundle.actions.cunningDisengage?.icon;
    const hide = bundle.actions.cunningHide?.icon;
    expect(dash).toBe('cunning-dash');
    expect(disengage).toBe('cunning-disengage');
    expect(hide).toBe('cunning-hide');
    expect(new Set([dash, disengage, hide]).size).toBe(3);
  });

  it('maps every creature portrait key (including scout) to an existing painted webp asset', () => {
    expect(existsSync(portraitsDir)).toBe(true);
    for (const [id, tpl] of Object.entries(bundle.creatures)) {
      if (!tpl.portrait) continue;
      const file = resolve(portraitsDir, `${tpl.portrait}.webp`);
      expect(existsSync(file), `${id} -> ${tpl.portrait}.webp`).toBe(true);
    }
    expect(bundle.creatures.scout?.portrait).toBe('lissa-magpie');
  });
});
