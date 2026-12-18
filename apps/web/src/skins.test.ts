import { describe, expect, it } from 'vitest';
import { nextSkinId, pickSkinModule, SKINS } from './skins';

const fake = (id: string, layout = 'bg3') => ({
  id,
  title: 'x',
  theme: { cssUrl: '', layout },
  createRenderer: () => ({}),
});

describe('skin registry', () => {
  it('maps the five styles to their UI layouts', () => {
    expect(SKINS.map((s) => [s.short, s.id, s.layout])).toEqual([
      ['s1', 's1-painted-iso', 'diablo'],
      ['s2', 's2-stylized-3d', 'bg3'],
      ['s3', 's3-manhwa', 'webtoon'],
      ['s4', 's4-pixel-3d', 'pixel'],
      ['s5', 's5-tabletop', 'tabletop'],
    ]);
  });

  it('cycles F9 through all styles', () => {
    const seen = [SKINS[0]?.id];
    for (let i = 0; i < 5; i++) seen.push(nextSkinId(seen[seen.length - 1] as never));
    expect(seen).toEqual([...SKINS.map((s) => s.id), SKINS[0]?.id]);
  });

  it('finds the SkinModule under any export name, by id', () => {
    const s2 = fake('s2-stylized-3d');
    expect(pickSkinModule({ skin: s2 }, 's2-stylized-3d')).toBe(s2);
    expect(pickSkinModule({ default: s2 }, 's2-stylized-3d')).toBe(s2);
    expect(pickSkinModule({ helper: 1, stylizedSkin: s2 }, 's2-stylized-3d')).toBe(s2);
    // Пустой пакет (`export {}`), чужой id, не модуль — заглушка.
    expect(pickSkinModule({}, 's2-stylized-3d')).toBeNull();
    expect(pickSkinModule({ skin: fake('s3-manhwa') }, 's2-stylized-3d')).toBeNull();
    expect(pickSkinModule({ skin: { id: 's2-stylized-3d' } }, 's2-stylized-3d')).toBeNull();
    expect(pickSkinModule(null, 's2-stylized-3d')).toBeNull();
  });
});
