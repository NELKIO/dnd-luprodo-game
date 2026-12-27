export const SPIRE_BIOMES = {
  spireVault: { slug: 'vault', ru: 'Зал Каменных Печатей', en: 'Hall of Stone Seals', stone: 'seal_basalt' },
  spireCatwalks: { slug: 'catwalks', ru: 'Винтовые Галереи Шпиля', en: 'Spiral Galleries', stone: 'gallery_slate' },
  spireCrucible: { slug: 'crucible', ru: 'Алхимический Тигель', en: 'Alchemical Crucible', stone: 'crucible_copper' },
  spirePrism: { slug: 'prism', ru: 'Кристальный Лабиринт', en: 'Crystal Labyrinth', stone: 'prism_glass' },
  spirePinnacle: { slug: 'pinnacle', ru: 'Астральная Вершина Шпиля', en: 'Astral Pinnacle', stone: 'astral_marble' },
} as const;
export type SpireBiome = keyof typeof SPIRE_BIOMES;

// Above the summit the entry trial moves to the last landing before the boss.
export function spireTheme(floor: number) {
  if (!Number.isSafeInteger(floor) || floor < 1) throw new Error('tower.invalidFloor');
  return floor <= 7 ? floor - 1 : floor % 7 === 0 ? 6 : (floor % 7) % 6;
}
export function spireBiome(floor: number): SpireBiome {
  const cycle = [
    'spireVault',
    'spireCatwalks',
    'spireCrucible',
    'spirePrism',
    'spirePrism',
    'spireVault',
    'spirePinnacle',
  ] as const;
  return cycle[spireTheme(floor)] ?? 'spireVault';
}
