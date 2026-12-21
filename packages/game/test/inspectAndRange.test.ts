import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import { describe, expect, it } from 'vitest';
import { buildBattleScenario, createBattleSession, createDefaultDraft, createSession, type UiIntent } from '../src';

const bundle = loadBundle(STAGE0_PACKS);

describe('enemy profile inspection & bow range rings/tooltips', () => {
  it('vm.characterSheet exposes enemy CR, creatureType, faction, actions, and equipment (and party metadata)', () => {
    const s = createBattleSession({
      arenaId: 'trialCourtyard',
      mode: 'pve',
      preset: 'sakura',
      seed: 'inspect-profile',
      alpha: [
        {
          slotId: 'hero',
          team: 'alpha',
          controller: 'p1',
          source: { kind: 'custom', draft: createDefaultDraft('fighter', bundle, { level: 3 }) },
        },
      ],
      beta: [
        { slotId: 'scout', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'scout' } },
        {
          slotId: 'pal',
          team: 'beta',
          controller: 'ai',
          source: { kind: 'custom', draft: createDefaultDraft('paladin', bundle, { level: 3 }) },
        },
      ],
    });
    try {
      const heroSheet = s.vm.characterSheet('hero');
      expect(heroSheet?.isPartyMember).toBe(true);
      expect(heroSheet?.faction).toBe('party');
      expect(heroSheet?.actions?.length).toBeGreaterThan(0);
      expect(heroSheet?.equipment?.length).toBeGreaterThan(0);

      const scoutSheet = s.vm.characterSheet('scout');
      expect(scoutSheet).not.toBeNull();
      expect(scoutSheet?.isPartyMember).toBe(false);
      expect(scoutSheet?.faction).toBe('hostile');
      expect(scoutSheet?.cr).toBe(0.5);
      expect(scoutSheet?.creatureType).toBe('humanoid');
      expect(scoutSheet?.actions?.some((a) => a.id === 'rangedAttack' || a.id === 'meleeAttack')).toBe(true);
      expect(scoutSheet?.equipment?.length).toBeGreaterThan(0);

      const palSheet = s.vm.characterSheet('pal');
      expect(palSheet?.isPartyMember).toBe(false);
      expect(palSheet?.faction).toBe('hostile');
      expect(palSheet?.classes.length).toBeGreaterThan(0);
    } finally {
      s.dispose();
    }
  });

  it('right-click in select mode opens sheet for enemy, while cancelling targeting does not; KeyV opens hovered/inspected sheet', () => {
    const s = createSession({ checkpoint: 'combat', seed: '42', autoAi: false });
    const intents: UiIntent[] = [];
    s.input.onIntent((i) => intents.push(i));
    try {
      const st = s.getState();
      const hostile = Object.values(st.entities).find((e) => e.faction === 'hostile' && e.life.state === 'alive');
      if (!hostile) throw new Error('expected hostile');

      // Right-click while targeting cancels targeting without opening profile.
      s.input.beginAction({ action: 'dash' });
      expect(s.input.mode.kind).toBe('targeting');
      s.input.pointerDown({ entity: hostile.id }, 'right');
      expect(s.input.mode.kind).toBe('select');
      expect(intents.filter((i) => i.t === 'toggleCharacterSheet')).toHaveLength(0);

      // Right-click in select mode inspects & opens sheet.
      s.input.pointerDown({ entity: hostile.id }, 'right');
      expect(s.input.snapshot().inspected).toBe(hostile.id);
      expect(intents).toContainEqual({ t: 'toggleCharacterSheet', actor: hostile.id, open: true });

      // KeyV opens sheet for hovered entity.
      intents.length = 0;
      s.input.inspect?.(null);
      s.input.pointerMove({ entity: hostile.id });
      s.input.key('KeyV');
      expect(s.input.snapshot().inspected).toBe(hostile.id);
      expect(intents).toContainEqual({ t: 'toggleCharacterSheet', actor: hostile.id });

      // KeyV with no hover falls back to inspected entity.
      intents.length = 0;
      s.input.clearHover?.();
      s.input.key('KeyV');
      expect(intents).toContainEqual({ t: 'toggleCharacterSheet', actor: hostile.id });
    } finally {
      s.dispose();
    }
  });

  it('rangedAttack tooltip shows normal / long range pair and intent adds both action range rings', () => {
    const rangerDraft = createDefaultDraft('ranger', bundle, { level: 3 });
    const built = buildBattleScenario({
      arenaId: 'trialCourtyard',
      mode: 'pve',
      preset: 'sakura',
      seed: 'bow-range',
      alpha: [
        {
          slotId: 'archer',
          team: 'alpha',
          controller: 'p1',
          source: {
            kind: 'custom',
            draft: { ...rangerDraft, equipment: { ...rangerDraft.equipment, ranged: 'longbow' } },
          },
        },
      ],
      beta: [{ slotId: 'b1', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'bandit' } }],
    });
    const s = createBattleSession({
      arenaId: 'trialCourtyard',
      mode: 'pve',
      preset: 'sakura',
      seed: 'bow-range',
      alpha: [
        {
          slotId: 'archer',
          team: 'alpha',
          controller: 'p1',
          source: {
            kind: 'custom',
            draft: { ...rangerDraft, equipment: { ...rangerDraft.equipment, ranged: 'longbow' } },
          },
        },
      ],
      beta: [{ slotId: 'b1', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'bandit' } }],
    });
    expect(built.state.entities.archer).toBeDefined();
    try {
      const tip = s.vm.tooltip({ kind: 'action', id: 'rangedAttack', actor: 'archer' });
      const rangeFact = tip?.facts.find((f) => 'key' in f.label && f.label.key === 'ui.fact.range');
      const node = rangeFact?.value[0];
      expect(node?.t).toBe('text');
      if (node?.t === 'text' && 'key' in node.text) {
        expect(node.text.key).toBe('ui.fact.rangePair');
        expect(Number(node.text.params?.normal)).toBeGreaterThan(0);
        expect(Number(node.text.params?.long)).toBeGreaterThan(Number(node.text.params?.normal));
      }

      const st = structuredClone(s.getState());
      if (!st.combat) throw new Error('expected combat');
      st.combat.index = st.combat.order.findIndex((o) => o.entityId === 'archer');
      st.combat.turn.actorId = 'archer';
      s.debug.load(st);
      s.input.beginAction({ action: 'rangedAttack' }, 'archer');
      const actionRings = s.input.overlay.rangeRings.filter((r) => r.kind === 'action');
      expect(actionRings.length).toBe(2);
      expect(actionRings[0]?.radius).toBeLessThan(actionRings[1]?.radius ?? 0);
    } finally {
      s.dispose();
    }
  });
});
