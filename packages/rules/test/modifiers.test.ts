import { describe, expect, it } from 'vitest';
import type { ActiveModifier } from '../src';
import { collectModifiers, evaluateCondition } from '../src';
import { addStatus, equip, makeContent, makeCreature, makeState } from './fixtures/basic';

function kinds(mods: ActiveModifier[]): string[] {
  return mods.map((a) => `${a.source.kind}:${a.source.id}:${a.mod.m}`);
}

describe('collectModifiers (ModifierIndex)', () => {
  it('собирает модификаторы со статусов, фич и экипировки', () => {
    const content = makeContent();
    const state = makeState([makeCreature('hero', { features: ['test.defense'] })]);
    addStatus(state, 'hero', 'bless');
    equip(state, 'hero', 'ring1', 'ringOfProtection');

    const mods = collectModifiers(state, 'hero', content);
    const k = kinds(mods);
    expect(k).toContain('status:bless:rollBonus');
    expect(k).toContain('feature:test.defense:ac');
    expect(k).toContain('item:ringOfProtection:ac');
    expect(k).toContain('item:ringOfProtection:rollBonus');
    for (const a of mods) expect(a.owner).toBe('hero');

    const bless = mods.find((a) => a.source.id === 'bless');
    expect(bless?.label).toBe('test.status.bless.name');
    expect(bless?.source.instanceId).toBeDefined();
    const ring = mods.find((a) => a.source.id === 'ringOfProtection');
    expect(ring?.source.itemId).toBe('hero.ring1.ringOfProtection');
    expect(ring?.label).toBe('test.item.ringOfProtection.name');
  });

  it('предмет в инвентаре (не надетый) модификаторов не даёт', () => {
    const content = makeContent();
    const state = makeState([makeCreature('hero')]);
    state.items.ring = { id: 'ring', defId: 'ringOfProtection' };
    const hero = state.entities.hero;
    hero?.inventory.push('ring');
    expect(collectModifiers(state, 'hero', content)).toEqual(
      expect.not.arrayContaining([expect.objectContaining({ source: expect.objectContaining({ kind: 'item' }) })]),
    );
  });

  it('модификаторы класса по уровню: только уровни ≤ текущего', () => {
    const content = makeContent();
    const state = makeState([makeCreature('hero', { classes: [{ classId: 'fighter', level: 3 }] })]);
    const tags = collectModifiers(state, 'hero', content).flatMap((a) => (a.mod.m === 'tag' ? a.mod.tags : []));
    expect(tags).toContain('test.level1');
    expect(tags).not.toContain('test.level5');
  });

  it('implies: Paralyzed тянет модификаторы Incapacitated', () => {
    const content = makeContent();
    const state = makeState([makeCreature('hero')]);
    addStatus(state, 'hero', 'paralyzed');
    const k = kinds(collectModifiers(state, 'hero', content));
    expect(k).toContain('status:paralyzed:autoResult');
    expect(k).toContain('status:incapacitated:rollMode');
    expect(k).toContain('status:incapacitated:block');
  });

  it('один и тот же статус не складывается сам с собой (два Bless = один)', () => {
    const content = makeContent();
    const state = makeState([makeCreature('hero')]);
    addStatus(state, 'hero', 'bless', { sourceId: 'cleric1' });
    addStatus(state, 'hero', 'bless', { sourceId: 'cleric2' });
    const bonuses = collectModifiers(state, 'hero', content).filter((a) => a.source.id === 'bless');
    expect(bonuses).toHaveLength(2); // два модификатора одного экземпляра (атака + спасброски), а не четыре
  });

  it('stacking.policy = stackInstances складывает экземпляры', () => {
    const content = makeContent();
    const state = makeState([makeCreature('hero')]);
    addStatus(state, 'hero', 'test.stacky');
    addStatus(state, 'hero', 'test.stacky');
    expect(collectModifiers(state, 'hero', content).filter((a) => a.source.id === 'test.stacky')).toHaveLength(2);
  });

  it('уровневый статус (Exhaustion) берёт экземпляр с наибольшим уровнем', () => {
    const content = makeContent();
    const state = makeState([makeCreature('hero')]);
    addStatus(state, 'hero', 'exhaustion', { level: 1 });
    addStatus(state, 'hero', 'exhaustion', { level: 3 });
    const ex = collectModifiers(state, 'hero', content).filter((a) => a.source.id === 'exhaustion');
    expect(ex).toHaveLength(2);
    for (const a of ex) expect(a.level).toBe(3);
  });

  it('неизвестное существо — пустой список', () => {
    const content = makeContent();
    const state = makeState([makeCreature('hero')]);
    expect(collectModifiers(state, 'ghost', content)).toEqual([]);
  });
});

describe('evaluateCondition (подробно — conditions.test.ts)', () => {
  it('пустое `all` истинно', () => {
    const content = makeContent();
    const state = makeState([makeCreature('hero')]);
    expect(evaluateCondition({ all: [] }, { state, content, roles: { self: 'hero' } }, 'fast')).toEqual({
      ok: true,
      reasons: [],
    });
  });
});
