import { ENCOUNTER_PRESETS, loadBundle, PUBLIC_PACKS, STAGE0_PACKS } from '@luprodo/content';
import { footprintRadius } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  buildCreatureTemplate,
  computeCharacterPreview,
  createArchetypeDraft,
  createBattleSession,
  createDefaultDraft,
  createSession,
  getCreatorCatalog,
  listEncounterPresets,
  PRESET_ACADEMY_HEROES,
  PRESET_CLASS_ARCHETYPES,
  validateCharacterDraft,
} from '../src';
import { damageOf } from '../src/client/common';

const stage0 = loadBundle(STAGE0_PACKS);
const pub = loadBundle(PUBLIC_PACKS);

const ALL_12_CLASSES = [
  'fighter',
  'rogue',
  'cleric',
  'wizard',
  'paladin',
  'ranger',
  'barbarian',
  'bard',
  'druid',
  'monk',
  'sorcerer',
  'warlock',
] as const;

const FULL_AND_PACT_CASTERS = ['bard', 'cleric', 'druid', 'sorcerer', 'warlock', 'wizard'] as const;

describe('V5 fixes: 12 классов, заговоры, пресеты, хотбар и Дикий облик в живой сессии', () => {
  it('все 12 классов строятся createDefaultDraft на уровнях 1..5 и проходят validateCharacterDraft без ошибок', () => {
    expect(Object.keys(stage0.classes).sort()).toEqual([...ALL_12_CLASSES].sort());
    const catStage0 = getCreatorCatalog(stage0);
    const catPub = getCreatorCatalog(pub);

    for (const classId of ALL_12_CLASSES) {
      for (const level of [1, 2, 3, 4, 5]) {
        const draft = createDefaultDraft(classId, stage0, { level });
        const check = validateCharacterDraft(draft, stage0);
        expect(check.ok, `${classId} lv${level}: ${JSON.stringify(check.errors)}`).toBe(true);
        expect(check.errors).toEqual([]);
        expect(() => buildCreatureTemplate(draft, stage0)).not.toThrow();

        const opts = catStage0.levelsByClass[classId]?.[level];
        if (opts && opts.cantripLimit > 0) {
          expect(opts.cantrips.length, `${classId} lv${level} cantrip pool`).toBeGreaterThanOrEqual(5);
          expect(draft.cantrips.length, `${classId} lv${level} chosen cantrips`).toBe(opts.cantripLimit);
        }
      }
    }

    // В публичном паке (без extended-2024) у каждого кастера тоже >= 5 реальных заговоров.
    for (const caster of FULL_AND_PACT_CASTERS) {
      const opts = catPub.levelsByClass[caster]?.[4];
      expect(opts?.cantrips.length, `PUBLIC_PACKS ${caster} cantrips`).toBeGreaterThanOrEqual(5);
      expect(opts?.cantrips.length, `PUBLIC_PACKS ${caster} >= limit`).toBeGreaterThanOrEqual(opts?.cantripLimit ?? 0);
    }
  });

  it('все 8 PRESET_ACADEMY_HEROES и все 12 PRESET_CLASS_ARCHETYPES валидны и собираются без исключений', () => {
    expect(PRESET_ACADEMY_HEROES).toHaveLength(8);
    expect(PRESET_CLASS_ARCHETYPES).toHaveLength(12);
    expect(new Set(PRESET_CLASS_ARCHETYPES.map((p) => p.classId)).size).toBe(12);

    for (const preset of [...PRESET_ACADEMY_HEROES, ...PRESET_CLASS_ARCHETYPES]) {
      const draft = createArchetypeDraft(preset.id, stage0);
      const res = validateCharacterDraft(draft, stage0);
      expect(res.ok, `${preset.id}: ${JSON.stringify(res.errors)}`).toBe(true);
      expect(res.errors).toEqual([]);
      const tmpl = buildCreatureTemplate(draft, stage0);
      expect(tmpl.hp.max).toBeGreaterThan(0);
      const preview = computeCharacterPreview(draft, stage0);
      expect(preview.ac).toBeGreaterThanOrEqual(10);
    }
  });

  it('все ENCOUNTER_PRESETS доступны через listEncounterPresets', () => {
    expect(ENCOUNTER_PRESETS.length).toBeGreaterThanOrEqual(10);
    const live = listEncounterPresets(stage0);
    expect(live).toHaveLength(ENCOUNTER_PRESETS.length);
    for (const p of live) {
      expect(p.templateIds.length).toBeGreaterThan(0);
      for (const tid of p.templateIds) {
        expect(stage0.creatures[tid], `${p.id}/${tid}`).toBeDefined();
      }
    }
  });

  it('vm.hotbar скрывает offhandAttack со щитом, показывает с парным оружием, и показывает throwPotion с зельем', () => {
    const s = createSession({ checkpoint: 'combat', seed: '42', autoAi: false });
    try {
      const st = s.getState();
      // Kairen (воин с мечом и щитом): offhandAttack скрыт!
      const kairenBar = s.vm.hotbar('kairen');
      const kairenActionIds = kairenBar.tabs.flatMap((t) => t.slots.map((sl) => sl.choice.action));
      expect(kairenActionIds).not.toContain('offhandAttack');

      // Ilvera (плут с коротким мечом и кинжалом): offhandAttack виден!
      const ilveraBar = s.vm.hotbar('ilvera');
      const ilveraActionIds = ilveraBar.tabs.flatMap((t) => t.slots.map((sl) => sl.choice.action));
      expect(ilveraActionIds).toContain('offhandAttack');

      // Кто-то из отряда с potionOfHealing видит и drinkPotion, и throwPotion во вкладке items!
      const potionCarrier = st.party.members.find((id) =>
        st.entities[id]?.inventory.some((iid) => st.items[iid]?.defId === 'potionOfHealing'),
      );
      expect(potionCarrier).toBeDefined();
      if (!potionCarrier) throw Error('Missing potion carrier');
      const itemSlots = s.vm.hotbar(potionCarrier).tabs.find((t) => t.id === 'items')?.slots ?? [];
      const itemActions = itemSlots.map((sl) => sl.choice.action);
      expect(itemActions).toContain('drinkPotion');
      expect(itemActions).toContain('throwPotion');
    } finally {
      s.dispose();
    }
  });

  it('живая битва 6 новых классов: Дикий облик показывает Когти зверя в vm.hotbar и реально бьёт врага, а Дубинка меняет превью урона на Мудрость', () => {
    const druidDraft = createArchetypeDraft('classDruid', stage0);
    druidDraft.cantrips = ['produceFlame', 'shillelagh', 'thornWhip'];
    const battle = createBattleSession(
      {
        arenaId: 'trialCourtyard',
        mode: 'pve',
        preset: 'sakura',
        seed: 'druid-live',
        alpha: [{ slotId: 'druid', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft: druidDraft } }],
        beta: [
          { slotId: 'foe', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'banditBruiser' } },
        ],
      },
      { autoAi: false },
    );
    try {
      // Advance to druid's turn if foe rolled higher initiative
      let guard = 0;
      while (battle.getState().combat?.turn.actorId !== 'druid' && guard++ < 4) {
        const cur = battle.getState().combat?.turn.actorId;
        if (!cur) break;
        battle.send({ t: 'endTurn', actor: cur });
      }
      expect(battle.getState().combat?.turn.actorId).toBe('druid');

      // Before Wild Shape: beastBite and direBite are NOT in hotbar
      const beforeSlots = battle.vm.hotbar('druid').tabs.flatMap((t) => t.slots.map((sl) => sl.choice.action));
      expect(beforeSlots).not.toContain('beastBite');
      expect(beforeSlots).not.toContain('direBite');

      // Activate Wild Shape (Circle of the Moon direWolf) → direBite and revertWildShape appear in vm.hotbar AND wildShape chip polarity is 'buff'!
      const ws = battle.send({
        t: 'useAction',
        actor: 'druid',
        action: 'wildShape',
        variant: 'direWolf',
        targets: {},
      });
      expect(ws.ok).toBe(true);
      const afterSlots = battle.vm.hotbar('druid').tabs.flatMap((t) => t.slots.map((sl) => sl.choice.action));
      expect(afterSlots).toContain('direBite');
      expect(afterSlots).toContain('revertWildShape');
      const wsChip = battle.vm.portrait('druid')?.statuses.find((st) => st.statusId === 'wildShape');
      expect(wsChip?.polarity).toBe('buff');

      // Walk within reach of foe across turns if needed, then UNCONDITIONALLY strike with direBite via session.send!
      let struck = false;
      for (let round = 0; round < 4 && !struck; round++) {
        while (battle.getState().combat?.turn.actorId !== 'druid') {
          const cur = battle.getState().combat?.turn.actorId;
          if (!cur) break;
          battle.send({ t: 'endTurn', actor: cur });
        }
        const curState = battle.getState();
        const { druid: me, foe } = curState.entities;
        if (!me || !foe || !curState.combat) throw Error('Missing duel');
        const dist = Math.hypot(foe.pos.x - me.pos.x, foe.pos.z - me.pos.z);
        const minGap = footprintRadius(me.size) + footprintRadius(foe.size) + 0.15;
        if (dist > minGap + 0.8) {
          const step = Math.min(curState.combat.turn.movementLeft - 0.5, dist - minGap);
          const dx = (foe.pos.x - me.pos.x) / dist;
          const dz = (foe.pos.z - me.pos.z) / dist;
          battle.send({
            t: 'moveTo',
            actor: 'druid',
            dest: { x: me.pos.x + dx * step, y: me.pos.y, z: me.pos.z + dz * step },
          });
        }
        const strike = battle.send({
          t: 'useAction',
          actor: 'druid',
          action: 'direBite',
          targets: { entities: ['foe'] },
        });
        if (strike.ok) {
          struck = true;
          expect(strike.events.some((e) => e.t === 'roll' && e.roll.kind === 'attack' && e.roll.who === 'druid')).toBe(
            true,
          );
        } else {
          battle.send({ t: 'endTurn', actor: 'druid' });
        }
      }
      expect(struck).toBe(true);

      // Check Shillelagh damage preview on a fresh druid battle (lv 5 → 1d10 + WIS)!
      const shilBattle = createBattleSession(
        {
          arenaId: 'trialCourtyard',
          mode: 'pve',
          preset: 'sakura',
          seed: 'shil-live',
          alpha: [{ slotId: 'druid', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft: druidDraft } }],
          beta: [{ slotId: 'foe', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'wolf' } }],
        },
        { autoAi: false },
      );
      try {
        while (shilBattle.getState().combat?.turn.actorId !== 'druid') {
          const cur = shilBattle.getState().combat?.turn.actorId;
          if (!cur) break;
          shilBattle.send({ t: 'endTurn', actor: cur });
        }
        const cast = shilBattle.send({ t: 'useAction', actor: 'druid', action: 'shillelagh', targets: {} });
        expect(cast.ok).toBe(true);
        const meleeDef = shilBattle.content.actions.meleeAttack;
        if (!meleeDef) throw Error('Missing meleeAttack');
        const previewDmg = damageOf(shilBattle.getState(), shilBattle.content, 'druid', meleeDef, 'foe');
        expect(previewDmg?.dice).toMatch(/^1d10\+\d+$/);
        const shilChip = shilBattle.vm.portrait('druid')?.statuses.find((st) => st.statusId === 'shillelagh');
        expect(shilChip?.polarity).toBe('buff');
      } finally {
        shilBattle.dispose();
      }
    } finally {
      battle.dispose();
    }
  });

  it('все 6 новых архетипов классов запускаются в живой createBattleSession без пропущенных ключей локализации', () => {
    const newIds = ['classBarbarian', 'classBard', 'classDruid', 'classMonk', 'classSorcerer', 'classWarlock'] as const;
    const s = createBattleSession(
      {
        arenaId: 'trialCourtyard',
        mode: 'pve',
        preset: 'sakura',
        seed: 'all6-loc',
        alpha: newIds.slice(0, 4).map((id) => ({
          slotId: id,
          team: 'alpha' as const,
          controller: 'p1' as const,
          source: { kind: 'custom' as const, draft: createArchetypeDraft(id, stage0) },
        })),
        beta: newIds.slice(4).map((id) => ({
          slotId: id,
          team: 'beta' as const,
          controller: 'ai' as const,
          source: { kind: 'custom' as const, draft: createArchetypeDraft(id, stage0) },
        })),
      },
      { autoAi: false },
    );
    try {
      for (const id of newIds) {
        const bar = s.vm.hotbar(id);
        expect(bar.tabs.length).toBeGreaterThan(0);
        const res = s.vm.resources(id);
        expect(res.actorId).toBe(id);
        const sheet = s.vm.characterSheet(id);
        expect(sheet).not.toBeNull();
        for (const slot of bar.tabs.flatMap((t) => t.slots)) {
          const tip = s.vm.tooltip(slot.tooltip);
          expect(tip).not.toBeNull();
          if ('key' in slot.name) {
            expect(s.content.loc.ru[slot.name.key], `ru ${slot.name.key}`).toBeTruthy();
            expect(s.content.loc.en[slot.name.key], `en ${slot.name.key}`).toBeTruthy();
          }
        }
      }
    } finally {
      s.dispose();
    }
  });
});
