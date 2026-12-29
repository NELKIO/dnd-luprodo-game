import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import { applyCommand, collectModifiers, queries } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  autoLevelUpDraft,
  buildBattleScenario,
  buildCreatureTemplate,
  type CharacterDraft,
  computeCharacterPreview,
  createArchetypeDraft,
  createBattleSession,
  createDefaultDraft,
  decodeCharacterCode,
  encodeCharacterCode,
  MAGIC_ITEM_OPTIONS,
  MAGIC_ITEMS,
  relicKey,
  validateCharacterDraft,
} from '../src';
import { inspectTemplate } from '../src/creator/catalog';

const bundle = loadBundle(STAGE0_PACKS);
const base = createDefaultDraft('fighter', bundle, { level: 5 });
const wiz = createDefaultDraft('wizard', bundle, { level: 12 });
const preview = (draft: CharacterDraft, ...magicItems: string[]) =>
  computeCharacterPreview({ ...draft, magicItems }, bundle);

describe('Academy forge', () => {
  it('counts only distinct attuned items and rejects duplicates, competing tiers and malformed arrays', () => {
    expect(MAGIC_ITEMS.length).toBeLessThanOrEqual(25);
    expect(new Set(MAGIC_ITEM_OPTIONS.map((i) => i.id)).size).toBe(MAGIC_ITEM_OPTIONS.length);
    const three = [
      'ringOfProtection',
      'cloakOfProtection',
      'amuletOfHealth',
      'weaponPlus3',
      'shieldPlus1',
      'wandOfMagicMissiles',
    ];
    const check = (magicItems: unknown) => validateCharacterDraft({ ...base, magicItems } as CharacterDraft, bundle);
    expect(check(three).ok).toBe(true);
    expect(check([...three, 'bootsOfSpeed']).errors).toContainEqual({ field: 'magicItems', code: 'attunementLimit' });
    for (const bad of [
      null,
      1,
      'ringOfProtection',
      ['unknown'],
      ['__proto__'],
      ['weaponPlus1', 'weaponPlus3'],
      ['bootsOfSpeed', 'bootsOfSpeed'],
    ])
      expect(check(bad).ok).toBe(false);
    expect(computeCharacterPreview(base, bundle)).toEqual(preview(base));
  });
  it('applies AC, all saves, speed, ability floors and HP, without changing base scores or prerequisites', () => {
    const a = preview(base);
    const b = preview(base, 'armorPlus1', 'shieldPlus2', 'cloakOfProtection', 'ringOfProtection', 'bootsOfSpeed');
    expect(b.ac).toBe(a.ac + 5);
    expect(b.speed).toBe(a.speed * 2);
    for (const k of Object.keys(a.saves) as (keyof typeof a.saves)[]) expect(b.saves[k]).toBe(a.saves[k] + 2);
    expect(preview(base, 'bracersOfDefense').ac).toBe(a.ac);
    expect(preview(wiz, 'bracersOfDefense', 'shieldPlus2', 'armorPlus2').ac).toBe(preview(wiz).ac + 2);
    const c = preview(base, 'amuletOfHealth', 'beltOfHillGiantStrength');
    expect(c.abilities).toMatchObject({ str: 21, con: 19 });
    expect(c.maxHp).toBe(a.maxHp + (4 - a.mods.con) * base.level);
    expect(base.baseAbilities.str).toBeLessThan(21);
    const upgraded = autoLevelUpDraft(bundle, { ...base, magicItems: ['amuletOfHealth'] }, 8).draft;
    expect(upgraded.magicItems).toEqual(['amuletOfHealth']);
    expect(validateCharacterDraft(upgraded, bundle).ok).toBe(true);
  });
  it('scopes weapon attack and damage to their attack kind in real rules queries', () => {
    const ctx = (magicItems: string[]) =>
      inspectTemplate(buildCreatureTemplate({ ...base, magicItems }, bundle), bundle);
    const plain = ctx([]);
    const forged = ctx(['weaponPlus3', 'starArcBow']);
    for (const [kind, bonus] of [
      ['meleeWeapon', 3],
      ['rangedWeapon', 2],
      ['unarmed', 0],
    ] as const) {
      const hit = ({ state, content }: typeof plain) => queries.attackBonus(state, 'hero', content, { kind });
      expect(hit(forged)).toBe(hit(plain) + bonus);
    }
    const damage = (c: typeof plain) =>
      collectModifiers(c.state, 'hero', c.content, { event: { attack: { range: 'melee', via: 'weapon' } } })
        .filter((a) => a.mod.m === 'damageBonus' && a.source.id.startsWith('relic:'))
        .map((a) => a.mod);
    expect(damage(forged)).toMatchObject([{ value: 3 }]);
    expect(damage(ctx(['flameTongue']))).toMatchObject([{ type: 'fire', value: { dice: '2d6' } }]);
    expect(damage(ctx([]))).toEqual([]);
  });
  it('distinguishes all three charged relics in both hotbar locales', () => {
    const magicItems = ['pearlOfPower', 'wandOfMagicMissiles', 'ringOfSpellStoring'];
    const s = createBattleSession(
      {
        arenaId: 'trialCourtyard',
        mode: 'pve',
        seed: 'relic',
        preset: 'sakura',
        alpha: [
          { slotId: 'a', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft: { ...wiz, magicItems } } },
        ],
        beta: [{ slotId: 'b', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'wolf' } }],
      },
      { autoAi: false },
    );
    const slots = s.vm.hotbar('a').tabs.flatMap((t) => t.slots);
    for (const [i, id] of magicItems.entries()) {
      const slot = slots.find((x) => x.choice.action.startsWith(relicKey(id)));
      if (!slot || !('key' in slot.name)) throw Error(`missing ${id}`);
      const max = [1, 7, 5][i];
      expect(slot).toMatchObject({
        uses: { current: max, max },
        usesDisplay: 'ratio',
        recharge: i === 2 ? 'never' : 'longRest',
      });
      expect(s.content.loc.en[slot.name.key]).toBe(
        ['Pearl of Power', 'Wand of Magic Missiles', 'Ring of Spell Storing'][i],
      );
      expect(s.content.loc.ru[slot.name.key]).toBe(
        ['Жемчужина силы', 'Жезл волшебных стрел', 'Кольцо хранения заклинаний'][i],
      );
    }
    s.dispose();
  });
  it('applies the spell DC separately from attack, and actually spends wand charges in battle', () => {
    const p = preview(wiz);
    const draft = { ...wiz, magicItems: ['academyGrimoire', 'wandOfTheWarMagePlus2', 'wandOfMagicMissiles'] };
    const { state, content, map } = buildBattleScenario({
      arenaId: 'trialCourtyard',
      mode: 'pve',
      seed: 'relic',
      preset: 'sakura',
      alpha: [{ slotId: 'a', team: 'alpha', controller: 'p1', source: { kind: 'custom', draft } }],
      beta: [{ slotId: 'b', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'wolf' } }],
    });
    expect(queries.spellSaveDc(state, 'a', content)).toBe((p.spellDc ?? 0) + 1);
    expect(queries.attackBonus(state, 'a', content, { kind: 'rangedSpell' })).toBe((p.spellAttack ?? 0) + 3);
    const a = state.entities.a,
      b = state.entities.b;
    const action = relicKey('wandOfMagicMissiles');
    const itemId = a?.inventory.find((id) => state.items[id]?.defId === action);
    if (!a || !b || !itemId || !state.combat) throw Error('missing wand');
    expect(state.items[itemId]?.charges).toBe(7);
    state.combat.turn.actorId = 'a';
    b.pos = { ...a.pos, x: a.pos.x + 1.5 };
    const result = applyCommand(
      state,
      { t: 'useAction', actor: 'a', action, itemId, targets: { entities: ['b', 'b', 'b'] } },
      content,
      map,
    );
    if (!result.ok) throw Error(JSON.stringify(result.reasons));
    expect(result.state.items[itemId]?.charges).toBe(6);
    expect(result.state.entities.a?.resources.spellSlot).toEqual(a.resources.spellSlot);
    expect(result.state.entities.b?.hp.current).toBeLessThan(b.hp.current);
  });
});

describe('LUPRODO1', () => {
  it.each([1, 5, 16, 17, 18, 19, 20])('round trips complete Unicode builds and fragment URLs at level %i', (level) => {
    const draft = {
      ...createArchetypeDraft('classWizard', bundle, { level }),
      name: 'Селена 🌙',
      notes: 'Город: Илья\nЗнак ~a · 龍',
      magicItems: ['academyGrimoire', 'ringOfProtection', 'potionOfHealing'],
    };
    const code = encodeCharacterCode(draft);
    expect(code).toMatch(/^LUPRODO1:[\w.-]+$/);
    expect(decodeCharacterCode(code)).toEqual(draft);
    expect(decodeCharacterCode(`https://example.org/?page=creator#${code}`, bundle)).toEqual(draft);
  });
  it('rejects invalid snapshots, even with a valid checksum', () => {
    const code = encodeCharacterCode(base);
    for (const bad of [
      '',
      'LUPRODO1:',
      'LUPRODO1:!!',
      code.slice(0, -1),
      `${code}1`,
      code.replace('LUPRODO1:', 'LUPRODO1:A'),
      `LUPRODO1:${'a'.repeat(200000)}`,
      encodeCharacterCode({ ...base, level: 21 }),
      encodeCharacterCode({ ...base, magicItems: ['oops'] }),
    ])
      expect(() => decodeCharacterCode(bad, bundle)).toThrow('creator.invalidCode');
    expect(() => decodeCharacterCode('LUPRODO2:xyz', bundle)).toThrow('creator.unsupportedVersion');
  });
});
