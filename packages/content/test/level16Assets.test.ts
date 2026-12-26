import { existsSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { eighthHazards, eighthSpells, eighthStatuses } from '../packs/core-srd521/eighth';
import { highActions, highFeatures, highReactions, highResources, highStatuses } from '../packs/core-srd521/tier16';
import { apexActions, apexCreatures, apexFeatures, apexStatuses } from '../packs/original/apex';
import { loadBundle, STAGE0_PACKS } from '../src';

const kebab = (id: string) => id.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);

function readWebpSize(buf: Buffer): [number, number] {
  expect(buf.toString('ascii', 0, 4)).toBe('RIFF');
  expect(buf.toString('ascii', 8, 12)).toBe('WEBP');
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X') {
    const w = 1 + buf.readUIntLE(24, 3);
    const h = 1 + buf.readUIntLE(27, 3);
    return [w, h];
  }
  if (chunk === 'VP8 ') {
    return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
  }
  if (chunk === 'VP8L') {
    const bits = buf.readUInt32LE(21);
    return [1 + (bits & 0x3fff), 1 + ((bits >> 14) & 0x3fff)];
  }
  throw new Error(`Unsupported WebP chunk: ${chunk}`);
}

const root = new URL('../../../apps/web/public/assets/art/', import.meta.url);
const art = JSON.parse(readFileSync(new URL('index.json', root), 'utf8')) as Record<string, unknown>;

it.each(['painted', 'manhwa'])('registers a distinct 512×512 %s portrait for each apex boss', (style) => {
  const group = `portraits/${style}`;
  const portraits = apexCreatures.map((boss) => boss.portrait);
  expect(new Set(portraits).size).toBe(apexCreatures.length);
  for (const key of portraits) {
    const file = `${group}/${key}.webp`;
    expect(art[group]).toContainEqual({ key, file });
    expect(readWebpSize(readFileSync(new URL(file, root))), file).toEqual([512, 512]);
  }
});

const NEW_BOSS_IDS = new Set(['solarSeraph', 'dreadLichSovereign', 'abyssalBalorOverlord', 'imperialEclipseEmperor']);
const NEW_APEX_ACTION_IDS = new Set([
  'seraphGreatsword',
  'seraphFlurry',
  'seraphLongbow',
  'searingBurst',
  'epicTeleport',
  'lichTouch',
  'lichBolt',
  'disruptLife',
  'balorLongsword',
  'balorWhip',
  'balorCombo',
  'eclipseGreatsword',
  'eclipseFlurry',
  'eclipseWave',
]);
const NEW_APEX_FEATURE_IDS = new Set(['seraphFlight', 'balorInferno', 'eclipseMantleImperial']);

it('resolves level 15–16 abilities, VIII spells, bosses, actions, statuses and hazards to bilingual text and registered 256×256 WebP artwork with 0 broken links', () => {
  const content = loadBundle(STAGE0_PACKS);

  for (const [group, entries] of Object.entries(art)) {
    if (!Array.isArray(entries)) continue;
    const seen = new Set<string>();
    for (const { key, file } of entries as { key: string; file: string }[]) {
      expect(seen.has(key), `Duplicate key in ${group}: ${key}`).toBe(false);
      seen.add(key);
      expect(existsSync(new URL(file, root)), `Broken art link in ${group}: ${key} -> ${file}`).toBe(true);
    }
  }

  const icons = new Map((art.icons as { key: string; file: string }[]).map(({ key, file }) => [key, file]));
  const verifyIconKey = (id: string, key: string) => {
    const file = icons.get(key);
    if (!file) throw new Error(`Missing icon: ${id} (${key})`);
    const buf = readFileSync(new URL(file, root));
    expect(readWebpSize(buf), `${id} (${file})`).toEqual([256, 256]);
  };
  const verifyLoc = (entry: { id: string; name: string; description?: string }) => {
    for (const locale of [content.loc.ru, content.loc.en]) {
      expect(locale[entry.name], `Missing name loc for ${entry.id}`).toBeTruthy();
      expect(entry.description && locale[entry.description], `Missing desc loc for ${entry.id}`).toBeTruthy();
    }
  };

  const newApexActions = apexActions.filter((a) => NEW_APEX_ACTION_IDS.has(a.id));
  const newApexStatuses = apexStatuses.filter((s) => s.id === 'lichParalysis');
  const newApexFeatures = apexFeatures.filter((f) => NEW_APEX_FEATURE_IDS.has(f.id));
  const newBosses = apexCreatures.filter((c) => NEW_BOSS_IDS.has(c.id));
  const witchSight = content.features.witchSight;
  if (!witchSight) throw new Error('Missing witchSight feature');

  expect(newBosses).toHaveLength(4);
  expect(newApexActions).toHaveLength(14);
  expect(newApexStatuses).toHaveLength(1);
  expect(newApexFeatures).toHaveLength(3);

  for (const entry of [
    ...eighthSpells,
    ...eighthStatuses,
    ...eighthHazards,
    ...highFeatures,
    ...highResources,
    ...highActions,
    ...highReactions,
    ...highStatuses,
    ...newBosses,
    ...newApexActions,
    ...newApexStatuses,
    ...newApexFeatures,
    witchSight,
  ]) {
    verifyIconKey(entry.id, kebab(entry.id));
    if ('icon' in entry && entry.icon) {
      verifyIconKey(entry.id, entry.icon);
    }
    verifyLoc(entry);
  }
});
