import {
  type ActionDef,
  abilityMod,
  type ContentBundle,
  DEFAULT_HOUSE_RULES,
  type DialogueDef,
  type Effect,
  type ItemDef,
  isLightExtraAttack,
  toMeters,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  CONDITION_NAMES,
  loadBundle,
  PUBLIC_PACKS,
  SECTIONS,
  STAGE0_PACKS,
  sectionOf,
  trialCourtyard,
  validateBundle,
} from '../src';

const bundle = loadBundle(STAGE0_PACKS);

/** Атакует тот, кто наложил статус (`source` — наложивший, A4). */
const BY_APPLIER = { p: 'relation', a: 'attacker', b: 'source', is: 'self' };
/** Атакует союзник наложившего (Help 2024: «одна из атак ваших союзников»). */
const BY_APPLIER_ALLY = { p: 'relation', a: 'attacker', b: 'source', is: 'ally' };

function allRecords(b: ContentBundle): [string, string, Record<string, unknown>][] {
  return SECTIONS.flatMap((s) =>
    Object.entries(sectionOf(b, s)).map(([id, r]) => [s, id, r] as [string, string, Record<string, unknown>]),
  );
}

function deepFind(v: unknown, pred: (o: Record<string, unknown>) => boolean): boolean {
  if (Array.isArray(v)) return v.some((x) => deepFind(x, pred));
  if (v !== null && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return pred(o) || Object.values(o).some((x) => deepFind(x, pred));
  }
  return false;
}

const action = (id: string): ActionDef => {
  const a = bundle.actions[id];
  if (!a) throw new Error(`no action ${id}`);
  return a;
};
const item = (id: string): ItemDef => {
  const i = bundle.items[id];
  if (!i) throw new Error(`no item ${id}`);
  return i;
};

describe('паки этапа 0: бандл', () => {
  it('validateBundle(loadBundle(STAGE0_PACKS)) — без ошибок и предупреждений', () => {
    const { errors, warnings } = validateBundle(bundle);
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it('у каждого ключа есть ru и en, наборы ключей совпадают, строки не пустые', () => {
    const ru = Object.keys(bundle.loc.ru).sort();
    const en = Object.keys(bundle.loc.en).sort();
    expect(ru).toEqual(en);
    for (const k of ru) {
      expect(bundle.loc.ru[k]?.trim(), k).toBeTruthy();
      expect(bundle.loc.en[k]?.trim(), k).toBeTruthy();
    }
  });

  it('каждый LocKey записи есть в обеих локалях', () => {
    const keys = new Set<string>();
    for (const [, , r] of allRecords(bundle)) {
      for (const f of ['name', 'description'] as const) if (typeof r[f] === 'string') keys.add(r[f] as string);
    }
    for (const a of Object.values(bundle.actions)) for (const v of a.variants ?? []) keys.add(v.name);
    expect(keys.size).toBeGreaterThan(300);
    for (const k of keys) {
      expect(bundle.loc.ru[k], k).toBeDefined();
      expect(bundle.loc.en[k], k).toBeDefined();
    }
  });

  it('ссылки разрешаются, лишних ключей нет', () => {
    const { errors, warnings } = validateBundle(bundle);
    expect(errors.filter((e) => e.code === 'unresolvedRef')).toEqual([]);
    expect(warnings.filter((e) => e.code === 'locUnused')).toEqual([]);
  });

  it('ни одна запись не без source/license; лицензия по паку', () => {
    const records = allRecords(bundle);
    expect(records.length).toBeGreaterThan(240);
    for (const [s, id, r] of records) {
      expect(typeof r.source === 'string' && r.source.length > 0, `${s}/${id}`).toBe(true);
      expect(typeof r.license === 'string' && r.license.length > 0, `${s}/${id}`).toBe(true);
      expect(r.pack, `${s}/${id}`).toBeDefined();
      if (r.pack === 'core-srd521') expect(r.license).toBe('CC-BY-4.0');
      if (r.pack === 'extended-2024') expect(r.license).toBe('proprietary-internal');
      if (r.pack !== 'extended-2024') expect(r.license).not.toBe('proprietary-internal');
    }
  });

  it('{ ft } нет нигде: 30 фт → 9 м, 5 фт → 1,5 м', () => {
    expect(deepFind(bundle, (o) => 'ft' in o)).toBe(false);
    expect(bundle.species.human?.speed).toEqual({ m: 9 });
    expect(bundle.creatures.wolf?.speed).toEqual({ m: 12 });
    expect(toMeters({ ft: 30 })).toBe(9);
    const shove = action('shove');
    expect(shove.variants?.[0]?.patch.outcomes?.onSaveFail?.[0]).toMatchObject({ e: 'move', d: { m: 1.5 } });
    expect(action('fireBolt').targeting).toEqual({ type: 'creature', range: { m: 36 } });
  });

  it('публичные паки собираются без extended-2024 и без ошибок', () => {
    const pub = loadBundle(PUBLIC_PACKS);
    expect(validateBundle(pub)).toEqual({ errors: [], warnings: [] });
    for (const [, , r] of allRecords(pub)) expect(r.license).not.toBe('proprietary-internal');
    expect(validateBundle(loadBundle(['core-srd521'])).errors).toEqual([]);
  });
});

describe('core-srd521', () => {
  it('15 состояний 2024 — статусы группы condition', () => {
    for (const c of CONDITION_NAMES) expect(bundle.statuses[c]?.groups, c).toContain('condition');
    expect(Object.values(bundle.statuses).filter((s) => s.groups?.includes('condition'))).toHaveLength(15);
  });

  it('Exhaustion: уровни 1–6, −2 × уровень к к20 и −1,5 м × уровень скорости', () => {
    const ex = bundle.statuses.exhaustion;
    expect(ex?.levels?.max).toBe(6);
    expect(ex?.modifiers).toContainEqual({ m: 'rollBonus', on: { roll: 'd20Test' }, value: -2, perLevel: true });
    expect(ex?.modifiers).toContainEqual({ m: 'speed', add: { m: 1.5 * -1 }, perLevel: true });
  });

  it('базовые действия 2024; Ready вне этапа 0', () => {
    for (const id of [
      'meleeAttack',
      'rangedAttack',
      'dash',
      'disengage',
      'dodge',
      'help',
      'hide',
      'influence',
      'magic',
      'search',
      'study',
      'utilize',
      'unarmedStrike',
      'grapple',
      'shove',
      'jump',
      'throw',
      'drinkPotion',
    ]) {
      expect(bundle.actions[id], id).toBeDefined();
    }
    expect(bundle.actions.ready).toBeUndefined();
    const variants = action('unarmedStrike').variants?.map((v) => v.id);
    expect(variants).toEqual(['damage', 'grapple', 'shovePush', 'shoveProne']);
    expect(action('shove').extends).toBe('unarmedStrike');
    expect(action('shove').resolution).toEqual({
      kind: 'save',
      ability: 'str',
      orAbility: 'dex',
      dc: { formula: 'weaponMastery' },
    });
    expect(action('drinkPotion').economy).toBe('bonus');
  });

  it('оружие с мастерством 2024 и доспехи', () => {
    const mastery: Record<string, string> = {
      longsword: 'sap',
      shortsword: 'vex',
      mace: 'sap',
      shortbow: 'vex',
      lightCrossbow: 'slow',
      dagger: 'nick',
      quarterstaff: 'topple',
      javelin: 'slow',
      scimitar: 'nick',
    };
    for (const [id, m] of Object.entries(mastery)) expect(item(id).weapon?.mastery, id).toBe(m);
    expect(item('leatherArmor').armor).toMatchObject({ category: 'light', base: 11 });
    expect(item('studdedLeather').armor).toMatchObject({ category: 'light', base: 12 });
    expect(item('chainShirt').armor).toMatchObject({ category: 'medium', base: 13 });
    expect(item('chainMail').armor).toMatchObject({ category: 'heavy', base: 16, strReq: 13 });
    expect(item('shield').shield).toEqual({ bonus: 2 });
  });

  it('заклинания среза; Fire Bolt растёт на 5/11/17', () => {
    for (const id of [
      'fireBolt',
      'rayOfFrost',
      'sacredFlame',
      'tollTheDead',
      'magicMissile',
      'burningHands',
      'grease',
      'healingWord',
      'cureWounds',
      'bless',
      'guidingBolt',
      'scorchingRay',
      'mistyStep',
      'spiritualWeapon',
      'holdPerson',
    ]) {
      expect(action(id).spell, id).toBeDefined();
    }
    expect(bundle.reactions.shield?.cost).toContainEqual({ res: 'spellSlot', amount: 1, level: 'chosenSlot' });
    expect(action('fireBolt').spell?.cantripScaling).toEqual({ at: [5, 11, 17], damageDice: '1d10' });
    expect(action('tollTheDead').pack).toBe('extended-2024');
  });

  it('классы до 20-го уровня и подклассы', () => {
    for (const [cls, sub] of [
      ['fighter', 'battleMaster'],
      ['rogue', 'assassin'],
      ['cleric', 'lifeDomain'],
      ['wizard', 'evoker'],
    ] as const) {
      expect(bundle.classes[cls]?.levels.map((l) => l.level)).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
      ]);
      expect(bundle.subclasses[sub]?.classId).toBe(cls);
    }
  });

  it('Bandit 2024: КД 12, 11 хитов (2d8+2)', () => {
    const bandit = bundle.creatures.bandit;
    expect(bandit?.ac?.value).toBe(12);
    expect(bandit?.hp).toEqual({ max: 11, dice: '2d8+2' });
    const armor = item(bandit?.equipment?.body ?? '');
    expect((armor.armor?.base ?? 0) + abilityMod(bandit?.abilities.dex ?? 10)).toBe(12);
    for (const id of ['banditCaptain', 'scout', 'skeleton', 'wolf']) expect(bundle.creatures[id]?.kind).toBe('monster');
  });

  it('Potion of Healing лечит 2d4 + 2', () => {
    expect(item('potionOfHealing').use?.action).toBe('drinkPotion');
    expect(action('drinkPotion').outcomes.always).toEqual([{ e: 'heal', amount: { sum: [{ dice: '2d4' }, 2] } }]);
  });

  it('Action Surge даёт ещё одно действие в этом ходу (встроенный ресурс action)', () => {
    const surge = action('actionSurge');
    expect(surge.costs).toEqual([{ res: 'actionSurge', amount: 1 }]);
    expect(surge.outcomes.always).toEqual([{ e: 'resource', who: 'self', res: 'action', delta: 1 }]);
  });

  it('из захвата можно вырваться: Атлетика или Акробатика против Сл захвата', () => {
    const esc = action('escapeGrapple');
    expect(esc.economy).toBe('action');
    expect(esc.requires).toEqual({ p: 'hasStatus', who: 'self', status: 'grappled' });
    expect(esc.resolution).toEqual({
      kind: 'abilityCheck',
      ability: 'str',
      skill: 'athletics',
      dc: { formula: 'weaponMastery', of: 'target' },
    });
    expect(esc.variants?.map((v) => v.id)).toEqual(['athletics', 'acrobatics']);
    expect(esc.variants?.[1]?.patch.resolution).toMatchObject({ ability: 'dex', skill: 'acrobatics' });
    expect(esc.outcomes.onCheckSuccess).toEqual([
      { e: 'removeStatus', from: 'self', source: 'target', status: 'grappled' },
    ]);
    for (const [id, c] of Object.entries(bundle.creatures)) {
      if (c.actions && !c.conditionImmunities?.includes('grappled')) expect(c.actions, id).toContain('escapeGrapple');
    }
  });

  it('Метнуть можно только экипированным метательным оружием — и оно экипировано', () => {
    for (const [id, c] of Object.entries(bundle.creatures)) {
      if (!c.actions?.includes('throw')) continue;
      const held = [c.equipment?.mainHand, c.equipment?.offHand, c.equipment?.ranged].filter(
        (x): x is string => x !== undefined,
      );
      expect(
        held.some((h) => item(h).weapon?.properties.includes('thrown')),
        id,
      ).toBe(true);
    }
  });

  it('Плут 2024: простое оружие и воинское со свойством «фехтовальное» или «лёгкое»', () => {
    const rogue = bundle.classes.rogue?.proficiencies.weapons ?? [];
    const martialFL = Object.values(bundle.items)
      .filter(
        (i) =>
          i.weapon?.category === 'martial' &&
          (i.weapon.properties.includes('finesse') || i.weapon.properties.includes('light')),
      )
      .map((i) => i.weapon?.kind);
    expect(martialFL.length).toBeGreaterThan(3);
    expect([...rogue].sort()).toEqual(['simple', ...martialFL].sort());
    expect(rogue).not.toContain('longsword');
    expect(bundle.creatures.ilvera?.proficiencies.weapons).toEqual(rogue);
  });

  it('Последователь жизни: без лимита за ход, но только от заклинаний 1+ круга (не от своего лечения)', () => {
    const t = bundle.features.discipleOfLife?.triggers?.[0];
    expect(t?.limit).toBeUndefined();
    expect(t?.if).toEqual({ p: 'action', isSpell: true, spellLevelMin: 1 });
  });

  it('Сохранение жизни лечит раненых не выше половины максимума хитов', () => {
    const heal = action('preserveLife').outcomes.always?.[0];
    expect(heal).toMatchObject({ e: 'heal', upToPercentOfMax: 50 });
  });

  it('endsOn.as: свой бросок атаки снимает Sapped и Hidden, бросок по носителю — Vexed, Guided, Distracted', () => {
    const attackEnds = (id: string) =>
      bundle.statuses[id]?.endsOn?.filter((e) => 'event' in e && e.event === 'attackRolled');
    for (const id of ['sapped', 'hidden']) expect(attackEnds(id), id).toEqual([{ event: 'attackRolled', as: 'actor' }]);
    expect(attackEnds('guided')).toEqual([{ event: 'attackRolled', as: 'target' }]);
    expect(attackEnds('vexed')).toEqual([{ event: 'attackRolled', as: 'target', if: BY_APPLIER }]);
    expect(attackEnds('distracted')).toEqual([{ event: 'attackRolled', as: 'target', if: BY_APPLIER_ALLY }]);
  });

  it('«только наложивший» через роль source: Vex, Help, Grappled, Frightened', () => {
    const mods = (id: string) => bundle.statuses[id]?.modifiers ?? [];
    expect(mods('vexed')).toEqual([
      { m: 'rollMode', on: { roll: 'attack', side: 'against' }, mode: 'advantage', when: BY_APPLIER },
    ]);
    // Help 2024: преимущество — следующей атаке союзника помогавшего.
    expect(mods('distracted')).toEqual([
      { m: 'rollMode', on: { roll: 'attack', side: 'against' }, mode: 'advantage', when: BY_APPLIER_ALLY },
    ]);
    // Guiding Bolt 2024: следующая атака по цели — любого существа.
    expect(mods('guided')[0]?.when).toBeUndefined();
    expect(mods('grappled')).toContainEqual({
      m: 'rollMode',
      on: { roll: 'attack', side: 'by' },
      mode: 'disadvantage',
      when: { not: { p: 'relation', a: 'target', b: 'source', is: 'self' } },
    });
    const seesSource = { p: 'canSee', who: 'self', target: 'source' };
    expect(mods('frightened').length).toBe(2);
    for (const m of mods('frightened')) expect(m.when).toEqual(seesSource);
  });

  it('Exhaustion 6 — смерть: levels.onMax = kill', () => {
    expect(bundle.statuses.exhaustion?.levels).toEqual({ max: 6, onMax: [{ e: 'kill', who: 'self' }] });
  });

  it('атака второй рукой: бонусом, лёгкое оружие в обеих руках, урон оружия второй руки', () => {
    const off = action('offhandAttack');
    expect(isLightExtraAttack(off)).toBe(true);
    expect(off.economy).toBe('bonus');
    expect(off.tags).toEqual(['attack', 'weapon', 'harmful']);
    expect(off.resolution).toEqual({ kind: 'attack', attack: 'meleeWeapon' });
    expect(off.requires).toEqual({
      all: [
        { p: 'wielding', who: 'self', hand: 'main', weapon: { properties: ['light'] } },
        { p: 'wielding', who: 'self', hand: 'off', weapon: { properties: ['light'] } },
      ],
    });
    // Положительный модификатор к урону конвейер (A4) снимает сам; отрицательный остаётся.
    expect(off.outcomes.onHit).toEqual([
      { e: 'damage', amount: { sum: [{ weaponDamage: 'off' }, { abilityMod: 'attack' }] }, type: 'weapon' },
    ]);
  });
});

describe('extended-2024', () => {
  it('Мастер боевых искусств: d8 × 4, три приёма, Сл приёма', () => {
    const res = bundle.resources.superiorityDice;
    expect(res?.die).toEqual({ table: 'superiorityDie' });
    expect(bundle.scaleTables.superiorityDie?.points[0]).toEqual({ at: 1, value: 'd8' });
    expect(bundle.scaleTables.superiorityDiceCount?.points.find((p) => p.at === 3)?.value).toBe(4);
    expect(bundle.lists.battleMasterManeuvers?.items).toHaveLength(14);
    const trip = action('tripAttack').outcomes.onHit?.find((e) => e.e === 'if');
    expect(trip?.cond).toMatchObject({ p: 'size', cmp: '<=', size: 'large' });
    expect(trip?.then).toContainEqual(
      expect.objectContaining({ e: 'save', ability: 'str', dc: { formula: 'maneuver' } }),
    );
    expect(bundle.reactions.riposte?.do).toEqual([
      { e: 'attack', with: 'main', target: 'attacker', extraDamage: { resourceDie: 'superiorityDice' } },
    ]);
    expect(bundle.reactions.precisionAttack?.do).toEqual([
      { e: 'adjustRoll', add: { resourceDie: 'superiorityDice' } },
    ]);
  });

  it('Убийца: преимущество против ещё не ходивших и + уровень плута к урону', () => {
    const f = bundle.features.assassinate;
    expect(f?.modifiers).toContainEqual(
      expect.objectContaining({
        m: 'rollMode',
        mode: 'advantage',
        when: { p: 'hasStatus', who: 'target', status: 'notYetActed' },
      }),
    );
    expect(f?.triggers?.[0]?.do).toEqual([
      { e: 'damage', to: 'target', amount: { level: { class: 'rogue' } }, type: 'weapon' },
    ]);
    expect(bundle.features.assassinsTools).toBeDefined();
    expect(bundle.statuses.notYetActed?.pack).toBe('original');
  });

  it('полный контент 2024 для 1–5 уровней: 10 видов, 16 предысторий, ≥4 подкласса на каждый класс, черты и заклинания', () => {
    expect(Object.keys(bundle.species)).toHaveLength(10);
    expect(Object.keys(bundle.backgrounds)).toHaveLength(16);
    for (const cls of Object.values(bundle.classes)) {
      const subs = Object.values(bundle.subclasses).filter((s) => s.classId === cls.id);
      expect(subs.length, `${cls.id} subclasses`).toBeGreaterThanOrEqual(4);
    }
    expect(Object.keys(bundle.subclasses).length).toBeGreaterThanOrEqual(49);
    expect(bundle.lists.originFeats?.items.length).toBeGreaterThanOrEqual(10);
    expect(bundle.lists.levelFourFeats?.items.length).toBeGreaterThanOrEqual(30);
    expect(bundle.lists.fightingStyles?.items.length).toBeGreaterThanOrEqual(7);
    expect(bundle.lists.warlockInvocations?.items.length).toBeGreaterThanOrEqual(10);
    expect(bundle.lists.metamagicOptions?.items.length).toBeGreaterThanOrEqual(6);
    expect(bundle.lists.primalOrders?.items).toHaveLength(2);
    expect(Object.values(bundle.actions).filter((a) => a.spell).length).toBeGreaterThanOrEqual(90);
  });
});

describe('homerules-bg3style', () => {
  it('флаги — значения DEFAULT_HOUSE_RULES; толчок и прыжок бонусным действием', () => {
    const defs = bundle.houseRules ?? {};
    expect(Object.keys(defs).sort()).toEqual(Object.keys(DEFAULT_HOUSE_RULES).sort());
    for (const [k, v] of Object.entries(DEFAULT_HOUSE_RULES)) expect(defs[k]?.default).toBe(v);
    expect(defs.shoveAsBonusAction?.swaps).toEqual([{ replace: 'shove', with: 'shoveBonus' }]);
    expect(defs.jumpAsBonusAction?.swaps).toEqual([{ replace: 'jump', with: 'jumpBonus' }]);
    expect(action('shoveBonus')).toMatchObject({
      economy: 'bonus',
      extends: 'shove',
      resolution: action('shove').resolution,
    });
    expect(action('jumpBonus').economy).toBe('bonus');
    expect(action('helpRevive').variants?.map((v) => v.id)).toEqual(['distract', 'assist', 'revive']);
  });

  it('правка пака: жир горит', () => {
    expect(bundle.hazards.grease?.transforms).toEqual({ ignite: 'fire' });
    expect(loadBundle(['core-srd521']).hazards.grease?.transforms).toBeUndefined();
  });
});

describe('campaign-stage0', () => {
  const sc = bundle.scenarios['stage0-trial'];
  const dlg = (id: string): DialogueDef => {
    const d = bundle.dialogues[id];
    if (!d) throw new Error(id);
    return d;
  };

  it('сценарий: карта, отряд, NPC, стычки, диалоги', () => {
    expect(sc?.mapId).toBe('trialCourtyard');
    expect(sc?.party.map((p) => p.templateId)).toEqual(['kairen', 'ilvera', 'tamir', 'pim']);
    expect(sc?.npcs.find((n) => n.spawnId === 'horven')?.faction).toBe('neutral');
    expect(sc?.encounters.full).toEqual({
      spawnIds: ['corvin', 'bandit1', 'bandit2', 'wolf', 'lissa'],
      ambushSpawnIds: ['skeleton1', 'skeleton2'],
    });
    expect(sc?.encounters.light?.spawnIds).toEqual(['corvin', 'wolf', 'lissa']);
    expect(sc?.startDialogue).toBe('proctor_intro');
    expect(sc?.zoneTriggers).toEqual([{ zone: 'leaderConfrontation', dialogue: 'deserter_leader', once: true }]);
  });

  it('стат-блоки из SRD — SRD5.2.1 / CC-BY-4.0, даже в паке кампании и после правок описаний', () => {
    for (const id of ['corvinGast', 'lissaMagpie']) {
      expect(bundle.creatures[id], id).toMatchObject({
        pack: 'campaign-stage0',
        source: 'SRD5.2.1',
        license: 'CC-BY-4.0',
      });
    }
    for (const id of ['bandit', 'wolf', 'skeleton']) {
      expect(bundle.creatures[id], id).toMatchObject({ source: 'SRD5.2.1', license: 'CC-BY-4.0' });
      expect(bundle.creatures[id]?.description, id).toBe(`content.campaign-stage0.creature.${id}.desc`);
    }
    for (const id of ['kairen', 'horvenDol']) expect(bundle.creatures[id]?.license, id).toBe('project');
  });

  it('Ильвера: короткий меч и кинжал — атака второй рукой, кинжал с «Надрезом» в мастерстве', () => {
    const ilvera = bundle.creatures.ilvera;
    const main = item(ilvera?.equipment?.mainHand ?? '');
    const off = item(ilvera?.equipment?.offHand ?? '');
    expect(main.weapon?.properties).toContain('light');
    expect(off.weapon?.properties).toContain('light');
    expect(off.weapon?.mastery).toBe('nick');
    expect(ilvera?.weaponMasteries).toContain(off.weapon?.kind);
    expect(ilvera?.actions).toContain('offhandAttack');
  });

  it('отряд 3-го уровня: стандартный массив + бонусы предыстории', () => {
    const bonus: Record<string, Record<string, number>> = {
      kairen: { str: 2, cha: 1 },
      ilvera: { dex: 2, con: 1 },
      tamir: { wis: 2, str: 1 },
      pim: { int: 2, con: 1 },
    };
    for (const [id, b] of Object.entries(bonus)) {
      const c = bundle.creatures[id];
      expect(c?.classes?.[0]?.level, id).toBe(3);
      const base = Object.entries(c?.abilities ?? {}).map(([k, v]) => v - (b[k] ?? 0));
      expect(
        base.sort((x, y) => y - x),
        id,
      ).toEqual([15, 14, 13, 12, 10, 8]);
      const bg = bundle.backgrounds[c?.background ?? ''];
      for (const k of Object.keys(b)) expect(bg?.abilities, id).toContain(k);
      expect(c?.equipment?.mainHand, id).toBeDefined();
    }
  });

  it('proctor_intro: Проницательность Сл 12 → флаг ambushHint', () => {
    const d = dlg('proctor_intro');
    expect(d.nodes.insight).toMatchObject({
      kind: 'check',
      ability: 'wis',
      skill: 'insight',
      dc: 12,
      onSuccess: 'hint',
    });
    expect(d.nodes.hint).toMatchObject({ effects: [{ e: 'setFlag', flag: 'ambushHint', value: true }] });
  });

  it('deserter_leader: Убеждение 15 / Запугивание 14 / Обман 13, успех — половина банды уходит', () => {
    const d = dlg('deserter_leader');
    expect(d.nodes.chkPersuade).toMatchObject({ skill: 'persuasion', dc: 15, onSuccess: 'win' });
    expect(d.nodes.chkIntimidate).toMatchObject({ skill: 'intimidation', dc: 14, onSuccess: 'win' });
    expect(d.nodes.chkDeceive).toMatchObject({ skill: 'deception', dc: 13, onSuccess: 'win' });
    const win = d.nodes.win;
    const removed = win?.kind === 'effect' ? win.effects.filter((e) => e.e === 'removeEntity') : [];
    expect(removed.map((e) => (e.e === 'removeEntity' ? e.entity : ''))).toEqual(['bandit1', 'bandit2']);
  });

  it('добыча: Щит наставника (+1 КД), кольцо (+1 к спасброскам), 2 зелья, 45 зм', () => {
    expect(item('mentorShield')).toMatchObject({
      rarity: 'uncommon',
      shield: { bonus: 2 },
      modifiers: [{ m: 'ac', add: 1 }],
    });
    expect(item('ringOfResolve').modifiers).toEqual([
      { m: 'rollBonus', on: { roll: 'save', ability: 'all' }, value: 1 },
    ]);
    const loot = bundle.lists.trialChest?.items ?? [];
    expect(loot.filter((i) => i === 'potionOfHealing')).toHaveLength(2);
    expect(loot).toEqual(expect.arrayContaining(['mentorShield', 'ringOfResolve', 'coinPouch']));
    expect(item('coinPouch').costCp).toBe(4500);
    expect(trialCourtyard.props.find((p) => p.id === 'chest_trial')?.lootTable).toBe('trialChest');
  });

  it('карта B0 принята как есть и экспортируется из индекса', () => {
    const { source, license, pack, ...map } = bundle.maps.trialCourtyard as typeof trialCourtyard &
      Record<string, unknown>;
    expect([source, license, pack]).toEqual(['original', 'project', 'campaign-stage0']);
    expect(map).toEqual(trialCourtyard);
    const burst = bundle.props?.barrel_oil?.breakable?.burst ?? '';
    const effects: Effect[] = action(burst).outcomes.onSaveFail ?? [];
    expect(effects).toEqual([{ e: 'damage', amount: { dice: '3d6' }, type: 'fire' }]);
  });
});
