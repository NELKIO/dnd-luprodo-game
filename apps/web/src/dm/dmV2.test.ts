import { BATTLE_ENEMIES } from '@luprodo/content';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { appContent, appT } from '../content';
import { CONDITIONS } from '../creator/sheetSession';
import { dmLoc, typeName } from '../i18n/dmLoc';
import { Projection } from './DmProjector';
import { recordRoll, rollFormula, sanitizeDice, sides } from './dice';
import {
  buildPublicFrame,
  type DeskState,
  MAX_PARTICIPANTS,
  newDesk,
  participant,
  revealRoll,
  sortInitiative,
  stepTurn,
  withParticipants,
} from './dmTypes';
import { EncounterPanel } from './EncounterPanel';
import { autoWave, difficulty, encounterCatalog, tiers, waveParticipants, waveXp, xpBudget } from './encounterBuilder';
import { ReferencePanel } from './QuickPanels';
import { publicHandout } from './spotlight';
import { canConcentrate, changeHp, concentrationDC, rollMonsterInitiative, toggleCondition } from './tabletopTracker';

const catalog = encounterCatalog(appContent());
const live = { ...newDesk(), curtain: false };
const project = (desk: DeskState) =>
  renderToStaticMarkup(createElement(Projection, { frame: buildPublicFrame(desk), t: appT('ru') }));

it('localizes every compiled creature type and the full 2024 taxonomy without identifier fallbacks', () => {
  const types = new Set(
    'aberration beast celestial construct dragon elemental fey fiend giant humanoid monstrosity ooze plant undead'.split(
      ' ',
    ),
  );
  for (const creature of Object.values(appContent().creatures)) types.add(creature.creatureType);
  for (const type of types) {
    expect(typeName('ru', type), type).toMatch(/^[А-ЯЁ][а-яё]+$/);
    expect(typeName('en', type), type).toBe(type.charAt(0).toUpperCase() + type.slice(1));
  }
});

describe('SRD 5.2.1 encounter budgets', () => {
  it.each([
    [1, 50, 75, 100],
    [2, 100, 150, 200],
    [3, 150, 225, 400],
    [4, 250, 375, 500],
    [5, 500, 750, 1100],
    [6, 600, 1000, 1400],
    [7, 750, 1300, 1700],
    [8, 1000, 1700, 2100],
    [9, 1300, 2000, 2600],
    [10, 1600, 2300, 3100],
    [11, 1900, 2900, 4100],
    [12, 2200, 3700, 4700],
    [13, 2600, 4200, 5400],
    [14, 2900, 4900, 6200],
    [15, 3300, 5400, 7800],
    [16, 3800, 6100, 9800],
    [17, 4500, 7200, 11700],
    [18, 5000, 8700, 14200],
    [19, 5500, 10900, 17200],
    [20, 6400, 13200, 22000],
  ])('level %i scales each budget linearly for 1–8 characters', (level, low, moderate, high) => {
    for (let n = 1; n <= 8; n++)
      expect(xpBudget(n, level)).toEqual({ low: low * n, moderate: moderate * n, high: high * n });
  });
  it('uses inclusive ceilings; only excess above High is Deadly', () => {
    const budget = xpBudget(4, 1);
    expect([0, 200, 201, 300, 301, 400, 401].map((n) => difficulty(n, budget))).toEqual([
      'low',
      'low',
      'moderate',
      'moderate',
      'high',
      'high',
      'deadly',
    ]);
    for (const n of [0, -1, 1.5, 9]) expect(() => xpBudget(n, 1)).toThrow(RangeError);
    for (const n of [0, 1.5, 21]) expect(() => xpBudget(1, n)).toThrow(RangeError);
  });
  it('covers the live battle registry, including boss roles, ability modifiers and unadjusted XP', () => {
    for (const { templateId, cr, role } of BATTLE_ENEMIES) {
      const tpl = appContent().creatures[templateId];
      if (!tpl) throw Error(templateId);
      expect(catalog.find((e) => e.id === templateId)).toMatchObject({
        cr,
        role,
        hp: tpl.hp.max,
        xp: tpl.xp,
        type: tpl.creatureType,
        dexMod: Math.floor((tpl.abilities.dex - 10) / 2),
      });
    }
    const wolf = catalog.find((e) => e.id === 'wolf');
    if (!wolf) throw Error('wolf');
    expect(waveXp([wolf, wolf, wolf, wolf])).toBe(200);
    const rows = waveParticipants([wolf, wolf], appT('en'), true);
    expect(rows.map((p) => p.name)).toEqual(['Wolf 1', 'Wolf 2']);
    expect(rows[0]?.publicId).not.toBe(rows[1]?.publicId);
    expect(rows[0]).toMatchObject({
      hidden: true,
      monster: true,
      dexMod: wolf.dexMod,
      hp: wolf.hp,
      ac: wolf.ac,
      portrait: wolf.portrait,
    });
  });
  it('balances all three targets without using too many seats or repeating a boss', () => {
    for (const level of [1, 3, 7, 10, 13, 16, 17, 18]) {
      for (const target of tiers) {
        const wave = autoWave(catalog, 4, level, target);
        const xp = waveXp(wave);
        expect(difficulty(xp, xpBudget(4, level))).toBe(target);
        expect(xp).toBeGreaterThanOrEqual(xpBudget(4, level)[target] * 0.9);
        expect(wave.length + 4).toBeLessThanOrEqual(MAX_PARTICIPANTS);
        expect(new Set(wave).size).toBeLessThanOrEqual(3);
        expect(wave.every((e) => e.cr <= level)).toBe(true);
        const bosses = wave.filter((e) => e.role === 'boss');
        expect(new Set(bosses).size).toBe(bosses.length);
      }
    }
  });
  it('only crosses High on explicit Deadly selection and does so by the smallest available increment', () => {
    const wave = autoWave(catalog, 4, 1, 'deadly');
    expect(waveXp(wave)).toBe(425);
    expect(difficulty(waveXp(wave), xpBudget(4, 1))).toBe('deadly');
    expect(autoWave(catalog, 4, 1, 'deadly', 1)).toEqual([]);
    const legendary = catalog.filter((e) => e.id === 'solarSeraph');
    expect(autoWave(legendary, 4, 16, 'high')).toHaveLength(1);
  });
  it('respects theme, unavailable themes and seats at a busy table', () => {
    const beasts = catalog.filter((e) => e.type === 'beast');
    const wave = autoWave(beasts, 4, 1, 'moderate');
    expect(waveXp(wave)).toBe(300);
    expect(wave.every((e) => e.type === 'beast')).toBe(true);
    expect(
      autoWave(
        catalog.filter((e) => e.type === 'dragon'),
        4,
        1,
        'high',
      ),
    ).toEqual([]);
    expect(autoWave(catalog, 4, 10, 'high', 0)).toEqual([]);
    expect(autoWave(catalog, 4, 10, 'high', 1)).toHaveLength(1);
    expect(autoWave(catalog, 8, 16, 'high').length).toBeLessThanOrEqual(4);
  });
});

describe('tabletop combat', () => {
  it('rolls each monster, even reserves, but preserves manual initiative and skips hidden turns', () => {
    const player = { ...participant('Scout'), initiative: 17 };
    const boss = { ...participant('Dragon'), monster: true, dexMod: -2 };
    const hidden = { ...boss, publicId: 'secret', hidden: true, dexMod: 4 };
    const die = vi.fn(() => 20);
    const rows = rollMonsterInitiative([player, boss, hidden], die);
    expect(die).toHaveBeenCalledTimes(2);
    expect(rows.map((p) => p.initiative)).toEqual([17, 18, 24]);
    expect(rows[0]).toBe(player);
    const sorted = sortInitiative(withParticipants(live, rows));
    expect(sorted.active).toBe(boss.publicId);
    expect(stepTurn(sorted, 1).active).toBe(player.publicId);
    expect(stepTurn(stepTurn(sorted, 1), 1)).toMatchObject({ round: 2, active: boss.publicId });
  });
  it('absorbs hits with temp HP, queues a check per damage source and bounds healing and damage', () => {
    const caster = { ...participant('Mage', 60), tempHp: 12, concentrating: true };
    const hit = changeHp(caster, -5);
    expect(hit).toMatchObject({ hp: 60, tempHp: 7, saves: [10] });
    const again = changeHp(hit, -31);
    expect(again).toMatchObject({ hp: 36, tempHp: 0, saves: [10, 15] });
    expect(changeHp(again, 5)).toMatchObject({ hp: 41, saves: [10, 15] });
    expect(changeHp(again, 90).hp).toBe(60);
    expect(changeHp(again, -500)).toMatchObject({ hp: 0, concentrating: false, saves: [] });
    expect(changeHp(caster, Number.NaN)).toBe(caster);
    expect([1, 19, 20, 21, 22, 45, 59, 60, 61, 80].map(concentrationDC)).toEqual([
      10, 10, 10, 10, 11, 22, 29, 30, 30, 30,
    ]);
  });
  it('breaks concentration on incapacitation and never restores it just by removing the condition', () => {
    const p = toggleCondition({ ...participant('Bard'), concentrating: true }, 'stunned', 0);
    expect(p.concentrating).toBe(false);
    expect(canConcentrate(p)).toBe(false);
    const cleared = toggleCondition(p, 'stunned', 1);
    expect(canConcentrate(cleared)).toBe(true);
    expect(cleared.concentrating).toBe(false);
  });
  it.each(['stunned', 'incapacitated'] as const)('breaks new concentration when Previous restores %s', (badge) => {
    const caster = toggleCondition(participant('Mage'), badge, 1);
    const expired = stepTurn(withParticipants(live, [caster]), 1);
    const [current] = expired.participants;
    if (!current) throw new Error('Missing caster');
    expect(canConcentrate(current)).toBe(true);
    const concentrating = changeHp({ ...current, concentrating: true }, -1);
    expect(concentrating.saves).toEqual([10]);
    const previous = stepTurn(withParticipants(expired, [concentrating]), -1);
    expect(previous.participants[0]).toMatchObject({ visibleBadges: [badge], concentrating: false, saves: [] });
    const [row] = buildPublicFrame(previous).rows;
    expect(row?.visibleBadges).toEqual([badge]);
    for (const key of ['concentrating', 'saves', 'expires', 'turns']) expect(row).not.toHaveProperty(key);
    expect(stepTurn(previous, 1).participants[0]).toMatchObject({ visibleBadges: [], concentrating: false, saves: [] });
  });
  it('expires only on the affected turn, reverses a mistaken Next and leaves permanent badges alone', () => {
    const player = participant('First');
    const monster = toggleCondition(toggleCondition(participant('Second'), 'prone', 0), 'poisoned', 2);
    const start = withParticipants(live, [player, monster]);
    const next = stepTurn(start, 1);
    expect(next.participants[1]).toBe(monster);
    const round2 = stepTurn(next, 1);
    expect(round2.participants[1]).toMatchObject({ turns: 1, visibleBadges: ['prone', 'poisoned'] });
    const round3 = stepTurn(stepTurn(round2, 1), 1);
    expect(round3.participants[1]).toMatchObject({ turns: 2, visibleBadges: ['prone'] });
    const previous = stepTurn(round3, -1);
    expect(previous.participants[1]?.visibleBadges).toEqual(['prone', 'poisoned']);
    expect(stepTurn(previous, 1)).toEqual(round3);
  });
});

describe('secret dice and public projection', () => {
  it('supports all shortcuts, sums, signed modifiers, best and worst with stable face order', () => {
    for (const size of sides) expect(rollFormula(`d${size}`, (n) => n)?.total).toBe(size);
    expect(rollFormula('6d6 + 4', () => 3)).toEqual({
      formula: '6d6+4',
      dice: [3, 3, 3, 3, 3, 3],
      kept: 18,
      total: 22,
    });
    for (const [mode, kept] of [
      ['kh1', 19],
      ['kl1', 2],
    ] as const) {
      const die = vi.fn().mockReturnValueOnce(2).mockReturnValueOnce(19);
      expect(rollFormula(`2D20${mode}−3`, die)).toMatchObject({ dice: [2, 19], kept, total: kept - 3 });
    }
  });
  it('rejects invalid formulas before rolling, and rejects forged or sparse faces', () => {
    const die = vi.fn();
    for (const input of ['', '0d6', '-2d6', 'd3', '500000d6', '51d6', '2d20kh2', 'd20+Infinity', 'd20;alert(1)'])
      expect(rollFormula(input, die)).toBeNull();
    expect(die).not.toHaveBeenCalled();
    for (const dice of [[1], [1, 0], [1, 21], [1, '2'], [1, 2.1], new Array(2)])
      expect(sanitizeDice('2d20', dice)).toBeNull();
  });
  it('keeps only the 20 most recent private rolls; only the selected roll is serialized and totals are recomputed', () => {
    let log: number[] = [];
    for (let n = 1; n <= 30; n++) log = recordRoll(log, n);
    expect(log).toHaveLength(20);
    expect([log[0], log.at(-1)]).toEqual([30, 11]);
    const selected = {
      caption: 'check' as const,
      formula: '2d20kh1+4',
      dice: [7, 19],
      kept: 2,
      total: 99,
      note: 'SECRET',
      log,
    };
    const desk = withParticipants({ ...live, revealedDice: selected }, [participant('Monster')]);
    const frame = buildPublicFrame(desk);
    expect(frame.revealedDice).toEqual({ caption: 'check', formula: '2d20kh1+4', dice: [7, 19], kept: 19, total: 23 });
    expect(project(desk)).toContain('2d20kh1+4');
    expect(buildPublicFrame(stepTurn(desk, 1))).not.toHaveProperty('revealedDice');
    expect(buildPublicFrame(revealRoll(desk, { caption: 'save', kept: 15, total: 18 }))).not.toHaveProperty(
      'revealedDice',
    );
    selected.dice.length = 0;
    expect(frame.revealedDice?.dice).toEqual([7, 19]);
    expect(buildPublicFrame(desk)).not.toHaveProperty('revealedDice');
  });
  it('redacts private combat fields and hidden monsters on both wire and DOM at every vitality threshold', () => {
    const reserve = { ...participant('SECRET', 100, 20, 'wolf'), hidden: true, revealed: true, monster: true };
    const monster = toggleCondition(
      { ...participant('SECRET', 100), monster: true, tempHp: 98, concentrating: true, saves: [41], note: 'SECRET' },
      'invisible',
      7,
    );
    for (const [hp, status] of [
      [100, 'Невредим'],
      [95, 'Ранен'],
      [50, 'Изранен'],
      [25, 'При смерти'],
      [0, 'Повержен'],
    ] as const) {
      const desk = withParticipants(live, [reserve, { ...monster, hp }]);
      const frame = buildPublicFrame(desk);
      expect(frame.rows).toHaveLength(1);
      expect(Object.keys(frame.rows[0] ?? {}).sort()).toEqual(['alias', 'publicId', 'visibleBadges', 'vitality']);
      expect(project(desk)).toContain(status);
      expect(`${JSON.stringify(frame)}${project(desk)}`).not.toMatch(/SECRET|tempHp|concentrating|expires|saves|wolf/);
    }
  });
  it('shows only allowlisted art and escaped titles; curtain suppresses handouts entirely', () => {
    const handout = { title: ' <script>Scene</script> ', portrait: 'dread-lich', note: 'SECRET' };
    const desk = withParticipants({ ...live, handout }, [participant('SECRET')]);
    expect(buildPublicFrame(desk)).toEqual({
      round: 1,
      curtain: false,
      revision: 0,
      rows: [],
      handout: { title: '<script>Scene</script>', portrait: 'dread-lich' },
    });
    expect(project(desk)).toContain('&lt;script&gt;');
    expect(project({ ...desk, handout: { title: '', panel: '02' } })).toContain('panel-prologue-02.webp');
    expect(publicHandout({ title: ' ', portrait: '../../private', panel: 'https://example.com' })).toBeNull();
    expect(buildPublicFrame({ ...desk, curtain: true })).toEqual({ round: 1, curtain: true, revision: 0, rows: [] });
  });
  it.each(['ru', 'en'] as const)('renders the complete localized reference and catalog (%s)', (lang) => {
    const t = appT(lang);
    const reference = renderToStaticMarkup(createElement(ReferencePanel, { t }));
    const builder = renderToStaticMarkup(createElement(EncounterPanel, { t, participants: [], load: vi.fn() }));
    for (const id of CONDITIONS) expect(reference).toContain(t(appContent().statuses[id]?.name ?? id));
    expect(reference).toContain('20d6');
    const cr = lang === 'ru' ? 'ПО' : 'CR';
    const xp = lang === 'ru' ? 'ОО' : 'XP';
    expect(builder).toContain(`${cr} 16`);
    expect(builder).toContain(`${cr} 20`);
    expect(builder).toContain(`${cr} 1/4 · 50 ${xp}`);
    expect(builder).toContain(`0 / 300 ${xp}`);
    expect(dmLoc(lang, 'warning')).toContain(cr);
    if (lang === 'ru') expect(builder).not.toMatch(/\b(?:CR|XP)\b/);
    expect(reference).toContain(lang === 'ru' ? '3 м' : '3 m');
    expect(reference + builder).not.toMatch(/\[\[|ui\.lobby\.|content\.core-/i);
  });
});
