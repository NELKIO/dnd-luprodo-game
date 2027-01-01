import { createMockSession, createSession, type GameSession } from '@luprodo/game';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { GameUI } from '../src/App';

it('keeps both legendary counters inside each mobile initiative tile and Chalk outside the list', () => {
  const base = createMockSession('combat');
  const real = createSession({ checkpoint: 'combat', autoAi: false });
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  try {
    const init = base.vm.initiative();
    const hero = init.entries.find((e) => e.life === 'alive');
    expect.assert(hero);
    const actor = base.getState().entities[hero.entityId];
    expect.assert(actor);
    actor.resources.legendaryResistance = { current: 2, max: 3 };
    actor.resources.legendaryActions = { current: 1, max: 3 };
    const entries = Array.from({ length: 12 }, (_, i) => ({ ...hero, slotKey: `slot:${i}`, current: i === 0 }));
    const session = { ...base, content: real.content, vm: { ...base.vm, initiative: () => ({ ...init, entries }) } };
    const html = renderToString(createElement(GameUI, { session, layout: 'bg3', hub: { onChalkMark() {} } }));
    const tiles = html.match(/<li class="lp-init [^>]+>[\s\S]*?<\/li>/g) ?? [];
    expect(tiles).toHaveLength(12);
    for (const tile of tiles) {
      expect(tile).toContain('data-legendary-resource="legendaryResistance"');
      expect(tile).toContain('data-legendary-resource="legendaryActions"');
    }
    expect(html).toMatch(/<\/ol><\/div><\/div><div class="lp-battle-tools"><button[^>]+aria-label="Мел"[^>]*><svg/);
  } finally {
    vi.unstubAllGlobals();
    real.dispose();
  }
});

it('keeps the normal and Reflexes slots distinct while both target hero_0', () => {
  const base = createMockSession('combat');
  const initial = base.vm.initiative();
  const hero = initial.entries.find((entry) => entry.faction === 'party');
  if (!hero) throw Error('Missing party entry');
  const errors = vi.spyOn(console, 'error');
  try {
    for (const [round, currentIndex] of [
      [1, 0],
      [1, 1],
      [2, 0],
    ] as const) {
      const entries = (round === 1 ? [29, 19] : [29]).map((initiative, i) => ({
        ...hero,
        entityId: 'hero_0',
        slotKey: i ? 'hero_0:reflexes' : 'hero_0:normal',
        name: { text: 'Rook' },
        initiative,
        current: i === currentIndex,
        acted: i < currentIndex,
      }));
      const session: GameSession = {
        ...base,
        vm: { ...base.vm, initiative: () => ({ ...initial, entries, round, currentIndex }) },
      };
      const html = renderToString(createElement(GameUI, { session, layout: 'pixel', settings: { lang: 'en' } }));
      const portraits = html.match(/<li class="lp-init [^>]+data-init-entity="hero_0"[^>]*>[\s\S]*?<\/li>/g) ?? [];
      expect(portraits).toHaveLength(entries.length);
      entries.forEach(({ slotKey, initiative, current }, i) => {
        const portrait = portraits[i] ?? '';
        expect(portrait).toContain(`data-init-slot="${slotKey}"`);
        expect(portrait).toContain(`aria-label="Rook · Initiative ${initiative}"`);
        expect(portrait.includes('is-current')).toBe(current);
        expect(portrait.includes('aria-current="true"')).toBe(current);
      });
    }
    expect(errors.mock.calls.flat().join(' ')).not.toMatch(/same key|unique .*key/i);
  } finally {
    errors.mockRestore();
  }
});
