import type { SkinId } from '@luprodo/render-core';
import { describe, expect, it, vi } from 'vitest';
import { type AnySkin, createSkinLoader, loadSkin, pickSkinModule, SKINS, type SkinEntry, skinEntry } from './skins';
import { DEFAULT_SKIN, SKIN_IDS } from './url';

const fake = (id: string, layout = 'bg3') => ({
  id,
  title: 'x',
  theme: { cssUrl: '', layout },
  createRenderer: () => ({}),
});

describe('skin registry', () => {
  it('loads only S4 with shared illustrated dialogue on bg3', async () => {
    expect(SKINS.map((s) => s.id)).toEqual(SKIN_IDS);
    expect(await loadSkin(DEFAULT_SKIN)).toMatchObject({
      fallback: null,
      module: { id: 's4-pixel-3d', theme: { layout: 'bg3', portraitStyle: 'manhwa', dialogueMode: 'illustrated' } },
    });
  });

  it('finds the SkinModule under any export name, by id', () => {
    const s4 = fake(DEFAULT_SKIN);
    expect(pickSkinModule({ skin: s4 }, DEFAULT_SKIN)).toBe(s4);
    expect(pickSkinModule({ default: s4 }, DEFAULT_SKIN)).toBe(s4);
    expect(pickSkinModule({ helper: 1, pixelSkin: s4 }, DEFAULT_SKIN)).toBe(s4);
    expect(pickSkinModule({}, DEFAULT_SKIN)).toBeNull();
    expect(pickSkinModule({ skin: fake('unknown') }, DEFAULT_SKIN)).toBeNull();
    expect(pickSkinModule({ skin: { id: DEFAULT_SKIN } }, DEFAULT_SKIN)).toBeNull();
    expect(pickSkinModule(null, DEFAULT_SKIN)).toBeNull();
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
    await expect(load(DEFAULT_SKIN)).rejects.toThrow('fallback chunk 404');
    fallbackWorks = true;
    const ok = await load(DEFAULT_SKIN);
    expect(ok).toMatchObject({ fallback: 'loadError', error: 'chunk 404', entry: { id: DEFAULT_SKIN } });
    expect(await load(DEFAULT_SKIN)).toBe(ok);
    expect(imports).toBe(2);
    vi.restoreAllMocks();
  });
});
