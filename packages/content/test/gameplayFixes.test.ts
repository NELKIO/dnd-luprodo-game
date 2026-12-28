import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ninthActions, ninthReactions, ninthSpells, ninthStatuses } from '../packs/core-srd521/ninth';
import { level18Actions, level18Reactions, level18Statuses } from '../packs/core-srd521/tier18';
import { capActions, capReactions, capStatuses } from '../packs/extended-2024/capstones18';
import { polyActions } from '../packs/extended-2024/polymorph18';
import { mythicActions } from '../packs/original/mythic18';
import { loadBundle, MYTHIC_BOSSES, STAGE0_PACKS, validateBundle } from '../src';

const bundle = loadBundle(STAGE0_PACKS);
const here = dirname(fileURLToPath(import.meta.url));
const assets = resolve(here, '../../../apps/web/public/assets');

async function loadPaintedArt() {
  // Exercise the UI's resolver without a content -> UI build dependency.
  const modulePath = new URL('../../ui/src/art.tsx', import.meta.url).href;
  const { createArt, parseArtIndex, summonIconFor } = await import(modulePath);
  const index = parseArtIndex(JSON.parse(readFileSync(resolve(assets, 'art/index.json'), 'utf8')));
  return { art: createArt(index, '/subpath/assets', 'painted'), summonIconFor };
}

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

  it('resolves every Wave 4A action, reaction and status icon from a nested base URL', async () => {
    const { art, summonIconFor } = await loadPaintedArt();
    const actions = [
      ...ninthSpells,
      ...ninthActions,
      ...level18Actions,
      ...capActions,
      ...polyActions,
      ...mythicActions,
    ];
    const reactions = [...ninthReactions, ...level18Reactions, ...capReactions];
    const statuses = [...ninthStatuses, ...level18Statuses, ...capStatuses];
    for (const [entries, catalog] of [
      [actions, bundle.actions],
      [reactions, bundle.reactions],
      [statuses, bundle.statuses],
    ] as const) {
      for (const { id } of entries) {
        const url = art.icon(catalog[id]?.icon);
        expect(url, id).toMatch(/^\/subpath\/assets\/(art\/)?icons\/[\w-]+\.webp$/);
        const bytes = readFileSync(resolve(assets, url.slice('/subpath/assets/'.length)));
        expect(bytes.toString('ascii', 8, 12), id).toBe('WEBP');
      }
    }
    expect(art.icon(summonIconFor('bladeOfDisasterToken'))).toBe('/subpath/assets/icons/bladeOfDisaster.webp');
  });

  it('maps every creature portrait key (including scout) to an existing painted webp asset', async () => {
    const { art } = await loadPaintedArt();
    expect(existsSync(resolve(assets, 'art/portraits/painted'))).toBe(true);
    for (const [id, tpl] of Object.entries(bundle.creatures)) {
      if (!tpl.portrait) continue;
      const dir = MYTHIC_BOSSES.some((boss) => boss.templateId === id) ? 'portraits' : 'art/portraits/painted';
      const path = `${dir}/${tpl.portrait}.webp`;
      expect(art.portrait(tpl.portrait)?.split('?')[0], id).toBe(`/subpath/assets/${path}`);
      const file = resolve(assets, path);
      expect(existsSync(file), `${id} -> ${tpl.portrait}.webp`).toBe(true);
    }
    expect(bundle.creatures.scout?.portrait).toBe('lissa-magpie');
  });
});
