import type { SkinId } from '@luprodo/render-core';
import { describe, expect, it, vi } from 'vitest';
import { type AnySkin, createSkinLoader, nextSkinId, pickSkinModule, SKINS, type SkinEntry, skinEntry } from './skins';

const fake = (id: string, layout = 'bg3') => ({
  id,
  title: 'x',
  theme: { cssUrl: '', layout },
  createRenderer: () => ({}),
});

describe('skin registry', () => {
  it('maps the three finalists to readable bg3 UI layouts', () => {
    expect(SKINS.map((s) => [s.short, s.id, s.layout])).toEqual([
      ['s2', 's2-stylized-3d', 'bg3'],
      ['s3', 's3-manhwa', 'bg3'],
      ['s4', 's4-pixel-3d', 'bg3'],
    ]);
  });

  it('cycles F9 through all three styles', () => {
    const seen = [SKINS[0]?.id];
    for (let i = 0; i < SKINS.length; i++) seen.push(nextSkinId(seen[seen.length - 1] as never));
    expect(seen).toEqual([...SKINS.map((s) => s.id), SKINS[0]?.id]);
  });

  it('finds the SkinModule under any export name, by id', () => {
    const s2 = fake('s2-stylized-3d');
    expect(pickSkinModule({ skin: s2 }, 's2-stylized-3d')).toBe(s2);
    expect(pickSkinModule({ default: s2 }, 's2-stylized-3d')).toBe(s2);
    expect(pickSkinModule({ helper: 1, stylizedSkin: s2 }, 's2-stylized-3d')).toBe(s2);
    expect(pickSkinModule({}, 's2-stylized-3d')).toBeNull();
    expect(pickSkinModule({ skin: fake('s3-manhwa') }, 's2-stylized-3d')).toBeNull();
    expect(pickSkinModule({ skin: { id: 's2-stylized-3d' } }, 's2-stylized-3d')).toBeNull();
    expect(pickSkinModule(null, 's2-stylized-3d')).toBeNull();
  });

  it('caches successful loads only: a rejected load is retried by the next call', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let imports = 0;
    let fallbackWorks = false;
    const entryOf = (id: SkinId): SkinEntry => ({
      ...skinEntry(id),
      load: async () => {
        imports++;
        throw new Error('chunk 404');
      },
    });
    const load = createSkinLoader(entryOf, async (e) => {
      if (!fallbackWorks) throw new Error('fallback chunk 404');
      return fake(e.id, e.layout) as unknown as AnySkin;
    });
    await expect(load('s2-stylized-3d')).rejects.toThrow('fallback chunk 404');
    fallbackWorks = true;
    const ok = await load('s2-stylized-3d');
    expect(ok).toMatchObject({ fallback: 'loadError', error: 'chunk 404', entry: { id: 's2-stylized-3d' } });
    expect(await load('s2-stylized-3d')).toBe(ok);
    expect(imports).toBe(2);
    vi.restoreAllMocks();
  });
});
