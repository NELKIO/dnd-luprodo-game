import { canLand, compileMap, findPath, footprintRadius, type MapDef, mapView } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import en from '../packs/campaign-stage0/field.en.json';
import ru from '../packs/campaign-stage0/field.ru.json';
import { eclipseForge, floodedArchive, loadBundle, STAGE0_PACKS, skyOrrery } from '../src';

const bundle = loadBundle(STAGE0_PACKS);
const arenas = [floodedArchive, skyOrrery, eclipseForge];
function spawn(map: MapDef, id: string) {
  const s = map.spawns.find((p) => p.id === id);
  expect.assert(s);
  return s;
}

describe('Three heights', () => {
  it.each(arenas)('$id: original host, traversable axis and reachable controls from either side', (def) => {
    const map = compileMap(def);
    expect(def.cell).toBe(0.5);
    expect(def.spawns.map((s) => s.id)).toEqual([
      'teamA_1',
      'teamA_2',
      'teamA_3',
      'teamA_4',
      'teamB_1',
      'teamB_2',
      'teamB_3',
      'teamB_4',
      'teamB_5',
      'teamB_6',
    ]);
    const a = spawn(def, 'teamA_1'),
      b = spawn(def, 'teamB_1');
    const host = bundle.creatures[b.entityTemplate];
    expect.assert(host);
    expect(def.field?.lair?.ownerTemplate).toBe(host.id);
    expect(def.field?.lair?.patterns).toHaveLength(2);
    for (const s of def.spawns) {
      expect(s.pos.x % 0.5).toBe(0.25);
      expect(s.pos.z % 0.5).toBe(0.25);
      expect(Math.sign(s.facing)).toBe(s.faction === 'party' ? 1 : -1);
    }
    for (const radius of [footprintRadius(host.size), 1.5]) {
      expect(canLand(map, b.pos, radius)).toBe(true);
      expect(findPath(map, b.pos, a.pos, { radius })).not.toBeNull();
    }
    for (const d of def.field?.devices ?? []) {
      const p = def.props.find((p) => p.id === d.prop);
      expect.assert(p);
      expect(p.interact).toContain('use');
      for (const start of [a, b]) expect(findPath(map, start.pos, p.pos, { radius: 0.5 })).not.toBeNull();
      if (d.kind === 'relay') {
        expect(canLand(map, d.exit, 0.5)).toBe(true);
        const other = def.props.find((exit) => exit.pos.x === d.exit.x && exit.pos.z === d.exit.z);
        expect(def.field?.devices).toContainEqual({ kind: 'relay', prop: other?.id, exit: p.pos });
      }
    }
  });
  it('removes shelf cover and obstruction without mutating the compiled archive', () => {
    const map = compileMap(floodedArchive);
    const shelf = floodedArchive.props.find((p) => p.kind === 'bookshelf');
    expect.assert(shelf);
    expect(bundle.props?.bookshelf).toMatchObject({ cover: 'threeQuarters', breakable: { ac: 12, hp: 14 } });
    const open = mapView(map, { props: { [shelf.id]: { destroyed: true } } });
    expect(canLand(open, shelf.pos, 0.5)).toBe(true);
    expect(canLand(map, shelf.pos, 0.5)).toBe(false);
    expect(open.blockers.some((b) => b.propId === shelf.id)).toBe(false);
    for (const patch of floodedArchive.field?.patches ?? [])
      expect(patch.disabledBy).toBe(patch.z0 < 14 ? 'drainN' : 'drainS');
  });
  it('leaves no invisible ground, overlapping cuts or blocked bridge across the orrery', () => {
    const map = compileMap(skyOrrery);
    const cuts = skyOrrery.brushes.filter((b) => b.material === 'void');
    expect(cuts.length).toBeGreaterThan(0);
    for (const cut of cuts) {
      expect(cut.kind).toBe('wall');
      expect(cut.max.y).toBe(0.01);
      expect(canLand(map, { x: cut.min.x + 0.25, y: 0, z: cut.min.z + 0.25 }, 0)).toBe(false);
      for (const other of skyOrrery.brushes)
        if (cut !== other) {
          expect(
            cut.min.x < other.max.x && cut.max.x > other.min.x && cut.min.z < other.max.z && cut.max.z > other.min.z,
          ).toBe(false);
        }
    }
    for (let x = 6.25; x <= 37.25; x += 0.5) expect(canLand(map, { x, y: 0, z: 17.25 }, 1.5)).toBe(true);
  });
  it('binds only the two furnace seals to cooling manifolds', () => {
    const seals = eclipseForge.field?.devices.flatMap((d) => (d.kind === 'quench' ? [d.anchor] : []));
    expect(seals).toEqual(['forgeN', 'forgeS']);
    expect(eclipseForge.field?.lair?.patterns.find((p) => p.action === 'whiteTemper')?.anchors).toEqual(seals);
    expect(eclipseForge.field?.patches.filter((p) => p.kind === 'light')).toHaveLength(2);
  });
  it('has seven bilingual environmental saves, no learned field abilities or overwritten strings', () => {
    expect(Object.keys(ru).sort()).toEqual(Object.keys(en).sort());
    for (const [locale, table] of [
      ['ru', ru],
      ['en', en],
    ] as const)
      for (const [key, value] of Object.entries(table)) {
        expect(bundle.loc[locale][key]).toBe(value);
        expect(value).not.toMatch(/\b(?:ft|feet|foot)\b|(?:фт|фут)/iu);
      }
    const ids = new Set(arenas.flatMap((a) => a.field?.lair?.patterns.map((p) => p.action) ?? []));
    ids.add('stormBolt');
    expect(ids.size).toBe(7);
    for (const id of ids) {
      expect(bundle.actions[id]).toMatchObject({
        economy: 'free',
        targeting: { type: 'area', shape: 'sphere', origin: 'point' },
        resolution: { kind: 'save' },
        outcomes: { onSaveSuccess: 'half' },
      });
      expect(Object.values(bundle.creatures).some((c) => c.actions?.includes(id))).toBe(false);
    }
  });
});
