import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { capActions, capReactions, capStatuses } from '../packs/core-srd521/capstones14';
import { rogueActions, rogueStatuses } from '../packs/core-srd521/rogue14';
import { seventhActions, seventhSpells, seventhStatuses } from '../packs/core-srd521/seventh';
import { apexActions, apexStatuses } from '../packs/original/apex';
import { loadBundle, STAGE0_PACKS } from '../src';

it('resolves level 13–14 actions, reactions and statuses to bilingual text and registered WebP artwork', () => {
  const content = loadBundle(STAGE0_PACKS);
  const root = new URL('../../../apps/web/public/assets/art/', import.meta.url);
  const art = JSON.parse(readFileSync(new URL('index.json', root), 'utf8')) as {
    icons: { key: string; file: string }[];
  };
  const icons = new Map(art.icons.map(({ key, file }) => [key, file]));
  for (const entry of [
    ...seventhSpells,
    ...seventhActions,
    ...seventhStatuses,
    ...capActions,
    ...capReactions,
    ...capStatuses,
    ...rogueActions,
    ...rogueStatuses,
    ...apexActions,
    ...apexStatuses,
    content.actions.improvedBlessedStrikes,
    content.actions.naturesVeil,
    content.reactions.disciplinedSurvivor,
  ]) {
    if (!entry) throw Error('Missing level 13–14 definition');
    const path = icons.get(entry.icon ?? '');
    if (!path) throw Error(`Missing icon: ${entry.id} (${entry.icon})`);
    expect(readFileSync(new URL(path, root)).toString('ascii', 8, 12), path).toBe('WEBP');
    for (const locale of [content.loc.ru, content.loc.en]) {
      expect(locale[entry.name], entry.id).toBeTruthy();
      expect(entry.description && locale[entry.description], entry.id).toBeTruthy();
    }
  }
});
