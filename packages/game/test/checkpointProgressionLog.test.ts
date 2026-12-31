import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import { compileMap, type GameEvent } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { autoLevelUpDraft, createDefaultDraft, createSession, rulesAdapter, validateCharacterDraft } from '../src';
import { createViewModels } from '../src/client/vm';
import { buildCheckpoint } from '../src/scenario/checkpoints';

const content = loadBundle(STAGE0_PACKS);

describe('Story I receipt checkpoint links', () => {
  it.each(['stage0-trial-standard', 'stage0-trial-flourRuse'])('reaches the trial fight from %s', (scenarioId) => {
    const courtyard = content.maps.trialCourtyard;
    if (!courtyard) throw new Error('Missing courtyard');
    const opts = { seed: '42', scenarioId, content, map: compileMap(courtyard) };
    const combat = buildCheckpoint('combat', opts);
    expect(combat.state.mode).toBe('combat');
    expect(combat.state.flags.yasReceiptKept).toBe(true);
    expect(combat.state.combat?.order.map((slot) => slot.entityId)).toContain('bandit1');
    const aoe = buildCheckpoint('aoe', opts);
    expect(aoe.state.mode).toBe('combat');
    expect(aoe.input?.actor).toBe(aoe.state.combat?.turn.actorId);
    expect(aoe.script?.[0]?.cmd).toMatchObject({ t: 'useAction', action: 'burningHands' });
    expect(buildCheckpoint('dialogue', opts).state.dialogue?.dialogueId).toBe('deserter_leader');
    expect(buildCheckpoint('roll', opts).state.dialogue?.lastCheck).toBeDefined();
    const start = buildCheckpoint('start', opts);
    expect(start.state.dialogue?.nodeId).toBe('receipt');
    expect(start.state.flags.yasReceiptKept).toBeUndefined();
  });
});

describe('same-level progression reconciliation', () => {
  it('removes Battle Master grants after switching to Champion without mutating the caller', () => {
    const base = createDefaultDraft('fighter', content, { level: 5, subclassId: 'battleMaster' });
    const { draft: fighter } = autoLevelUpDraft(content, base, 6);
    fighter.subclassId = 'champion';
    const { draft, summary } = autoLevelUpDraft(content, fighter, fighter.level);
    expect(fighter.maneuverIds?.length).toBeGreaterThan(0);
    expect(fighter.studentSkill).toBeDefined();
    expect(draft.maneuverIds).toBeUndefined();
    expect(draft.studentSkill).toBeUndefined();
    expect(summary).toMatchObject({ fromLevel: 6, toLevel: 6, upgradedEquipment: [] });
    expect(validateCharacterDraft(draft, content).errors).toEqual([]);
  });

  it('drops Evocation Savant spells from a same-level Diviner', () => {
    const base = createDefaultDraft('wizard', content, { level: 5, subclassId: 'evoker' });
    const { draft: wizard } = autoLevelUpDraft(content, base, 6);
    wizard.subclassId = 'diviner';
    const { draft } = autoLevelUpDraft(content, wizard, wizard.level);
    expect(wizard.savantSpells).toHaveLength(2);
    expect(draft.savantSpells).toBeUndefined();
    expect(validateCharacterDraft(draft, content).errors).toEqual([]);
  });
});

it('names resolved and cancelled hazards in both languages without exposing warning IDs', () => {
  const session = createSession({ checkpoint: 'start', seed: '42', autoAi: false });
  try {
    const at = { x: 2, y: 0, z: 2 };
    const history: GameEvent[] = [
      { seq: 146, t: 'fieldCancelled', id: '145', reason: 'fled' },
      {
        seq: 147,
        t: 'fieldWarning',
        warning: { id: '147', kind: 'lair', action: 'whiteTemper', anchor: 'a', pattern: 'b', at, dueRound: 2 },
      },
      { seq: 148, t: 'fieldResolved', id: '143', kind: 'storm', action: 'stormBolt', at },
      { seq: 149, t: 'fieldCancelled', id: '147', reason: 'quench' },
    ];
    const vm = createViewModels({
      adapter: rulesAdapter,
      state: () => session.getState(),
      content: session.content,
      map: session.map,
      history: () => history,
      presentation: session.presentation,
      input: () => undefined,
      hover: () => null,
    });
    const labels = vm.combatLog().map((line) => line.text);
    const bolt = session.content.actions.stormBolt?.name;
    const temper = session.content.actions.whiteTemper?.name;
    if (!bolt || !temper) throw new Error('Missing hazard actions');
    expect(labels[0]).toEqual({ key: 'ui.field.cancelled', params: { action: { key: 'ui.field.hazard' } } });
    expect(labels[2]).toEqual({ key: 'ui.field.resolved', params: { action: { key: bolt } } });
    expect(labels[3]).toEqual({ key: 'ui.field.cancelled', params: { action: { key: temper } } });
    for (const language of ['ru', 'en'] as const) {
      const loc = session.content.loc[language];
      for (const key of [bolt, temper, 'ui.field.hazard']) expect(loc[key]).toBeTruthy();
      for (const key of ['ui.field.resolved', 'ui.field.cancelled']) {
        expect(loc[key]).toContain('{action}');
        expect(loc[key]).not.toMatch(/\{id\}|№|#|\bft\b|фут/);
      }
    }
  } finally {
    session.dispose();
  }
});
