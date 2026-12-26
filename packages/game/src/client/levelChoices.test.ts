import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import {
  applyCommand,
  type CreatureTemplate,
  compileMap,
  createInitialState,
  mysticArcanumOptions,
  XP_FOR_LEVEL,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { buildCreatureTemplate, createArchetypeDraft, createDefaultDraft } from '../creator/builder';
import { upcastLevels } from './common';
import { levelChoices } from './levelChoices';

const testMap = compileMap({
  id: 'levelup-test',
  name: 'levelup-test',
  size: { w: 4, d: 4 },
  cell: 0.5,
  brushes: [],
  props: [],
  zones: [],
  lighting: { timeOfDay: 'day', sunDir: { x: 0, y: 1, z: 0 } },
  spawns: [{ id: 'hero', entityTemplate: 'hero', faction: 'party', pos: { x: 1, y: 0, z: 1 }, facing: 0 }],
});

function stateFor(template: CreatureTemplate, xp: number) {
  const base = loadBundle(STAGE0_PACKS);
  const content = { ...base, creatures: { ...base.creatures, [template.id]: template } };
  const state = createInitialState({
    seed: 'wave2b',
    map: testMap,
    content,
    scenario: {
      id: 'levelup-test',
      mapId: 'levelup-test',
      party: [{ templateId: template.id, spawnId: 'hero', controller: 'p1' }],
      npcs: [],
      encounters: {},
      dialogues: [],
    },
  });
  state.xp = xp;
  return { state, content };
}

describe('levelChoices and progression for Wave 2B L11–12', () => {
  it('forwards mysticArcanum from CreatureTemplate to Creature and skips upcasting', () => {
    const base = loadBundle(STAGE0_PACKS);
    const draft = createArchetypeDraft('classWarlock', base, { level: 11 });
    const template = buildCreatureTemplate(draft, base);
    const { state, content } = stateFor(template, XP_FOR_LEVEL[11] ?? 85000);
    const hero = state.entities.hero;
    const arcanumId = template.mysticArcanum?.[6];
    expect(arcanumId).toBeDefined();
    expect(hero?.mysticArcanum?.[6]).toBe(arcanumId);
    expect(hero?.actions).toContain(arcanumId);
    if (hero && arcanumId) {
      const def = content.actions[arcanumId];
      expect(def).toBeDefined();
      if (def) expect(upcastLevels(hero, def)).toBeUndefined();
    }
  });

  it('offers and validates Mystic Arcanum VI when leveling Warlock L10 → L11', () => {
    const base = loadBundle(STAGE0_PACKS);
    const draft = createArchetypeDraft('classWarlock', base, { level: 10 });
    const { state, content } = stateFor(buildCreatureTemplate(draft, base), XP_FOR_LEVEL[11] ?? 85000);
    const choices = levelChoices(state, content, 'hero');
    expect(choices?.canConfirm).toBe(true);
    expect(choices?.mysticArcanum?.circle).toBe(6);
    const options = mysticArcanumOptions(content, 6);
    expect(options.length).toBeGreaterThan(0);
    expect(choices?.mysticArcanum?.spells.map((sp) => sp.id)).toEqual(options);

    const bad = applyCommand(
      state,
      { t: 'levelUp', actor: 'hero', choice: { mysticArcanum: { 6: 'fireball' } } },
      content,
      testMap,
    );
    expect(bad.ok).toBe(false);

    const chosen = options[options.length - 1] ?? options[0];
    const ok = applyCommand(
      state,
      { t: 'levelUp', actor: 'hero', choice: chosen ? { mysticArcanum: { 6: chosen } } : {} },
      content,
      testMap,
    );
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    const hero = ok.state.entities.hero;
    expect(hero?.mysticArcanum?.[6]).toBe(chosen);
    expect(hero?.actions).toContain(chosen);
    expect(hero?.features).toContain('mysticArcanum6');
    expect(hero?.resources.mysticArcanum6).toEqual({ current: 1, max: 1 });
  });

  it('offers Devouring Blade first at Warlock L12 only when Thirsting Blade is held', () => {
    const base = loadBundle(STAGE0_PACKS);
    const arch11 = createArchetypeDraft('classWarlock', base, { level: 11 });
    const ready = stateFor(buildCreatureTemplate(arch11, base), XP_FOR_LEVEL[12] ?? 100000);
    const readyChoices = levelChoices(ready.state, ready.content, 'hero');
    expect(readyChoices?.invocations[0]?.id).toBe('devouringBlade');

    const picked = applyCommand(
      ready.state,
      {
        t: 'levelUp',
        actor: 'hero',
        choice: { featId: 'resilient', featAbility: 'con', invocationIds: ['devouringBlade'] },
      },
      ready.content,
      testMap,
    );
    expect(picked.ok).toBe(true);
    if (picked.ok) expect(picked.state.entities.hero?.features).toContain('devouringBlade');

    const plain11 = createDefaultDraft('warlock', base, { level: 11 });
    const missing = stateFor(buildCreatureTemplate(plain11, base), XP_FOR_LEVEL[12] ?? 100000);
    const missingChoices = levelChoices(missing.state, missing.content, 'hero');
    expect(missingChoices?.invocations.some((inv) => inv.id === 'devouringBlade')).toBe(false);

    const rejected = applyCommand(
      missing.state,
      {
        t: 'levelUp',
        actor: 'hero',
        choice: { featId: 'asi', asiBonuses: { con: 2 }, invocationIds: ['devouringBlade'] },
      },
      missing.content,
      testMap,
    );
    expect(rejected.ok).toBe(false);
  });
});
