import type { ContentBundle } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import {
  type ContentError,
  type ContentPack,
  compileBundle,
  findTrademark,
  loadBundle,
  normalizeDistances,
  PACKS,
  STAGE0_PACKS,
  t,
  validateBundle,
} from '../src';
import { authoring, ORIGINAL, SRD } from '../src/pack';

const codes = (list: ContentError[]) => list.map((e) => e.code);

/** Бандл STAGE0 с правкой: бандл — простой JSON, мета сборки остаётся у того же объекта. */
function mutated(fn: (b: ContentBundle) => void): ContentBundle {
  const b = loadBundle(STAGE0_PACKS);
  fn(b);
  return b;
}

const core = authoring('core-srd521', SRD);
const orig = authoring('original', ORIGINAL);
const emptyLoc = { ru: {}, en: {} };
const loc = (keys: Record<string, string>) => ({ ru: { ...keys }, en: { ...keys } });

describe('loadBundle', () => {
  it('неизвестный пак — исключение', () => {
    expect(() => loadBundle(['core-srd521', 'nope'])).toThrow(/unknownPack/);
  });

  it('повторы в списке паков пропускаются', () => {
    const b = loadBundle(['core-srd521', 'core-srd521']);
    expect(validateBundle(b).errors).toEqual([]);
  });

  it('{ ft } → { m } по всей глубине, ×0,3', () => {
    expect(normalizeDistances({ ft: 30 })).toEqual({ m: 9 });
    expect(normalizeDistances({ range: { ft: 5 }, list: [{ ft: 120 }, { m: 2 }] })).toEqual({
      range: { m: 1.5 },
      list: [{ m: 36 }, { m: 2 }],
    });
    // Объект с `ft` и другими полями — не расстояние.
    expect(normalizeDistances({ ft: 5, x: 1 })).toEqual({ ft: 5, x: 1 });
  });

  it('extends: недостающие поля берутся у базы, своё — остаётся', () => {
    const b = loadBundle(STAGE0_PACKS);
    const shove = b.actions.shove;
    const base = b.actions.unarmedStrike;
    expect(shove?.tags).toEqual(['harmful']);
    expect(shove?.economy).toBe(base?.economy);
    expect(shove?.name).toBe('content.core-srd521.action.shove.name');
    expect(b.actions.shoveBonus?.variants).toEqual(shove?.variants);
    expect(b.actions.shoveBonus?.pack).toBe('homerules-bg3style');
  });

  it('locale: в бандле только выбранный язык; t() берёт его', () => {
    const en = loadBundle(STAGE0_PACKS, { locale: 'en' });
    expect(Object.keys(en.loc.ru)).toHaveLength(0);
    expect(t(en, 'content.core-srd521.action.fireBolt.name')).toBe('Fire Bolt');
    expect(validateBundle(en).errors).toEqual([]);
  });
});

describe('t', () => {
  const b = loadBundle(STAGE0_PACKS);

  it('по умолчанию ru, язык можно указать', () => {
    expect(t(b, 'content.core-srd521.species.human.name')).toBe('Человек');
    expect(t(b, 'content.core-srd521.species.human.name', undefined, 'en')).toBe('Human');
  });

  it('подставляет параметры, неизвестные оставляет', () => {
    expect(t(b, 'ui.duration.minutes', { n: 1 }, 'en')).toBe('1 min');
    expect(t(b, 'ui.log.damage', { target: 'Pim', amount: 4 }, 'en')).toBe('Pim: −4 ({type})');
  });

  it('нет перевода — другой язык; нет ключа — сам ключ', () => {
    const ru = loadBundle(['core-srd521'], { locale: 'ru' });
    expect(t(ru, 'content.core-srd521.species.human.name', undefined, 'en')).toBe('Человек');
    expect(t(b, 'no.such.key')).toBe('no.such.key');
  });
});

describe('validateBundle: ошибки ловятся', () => {
  it('несуществующая ссылка', () => {
    let at = -1;
    const b = mutated((b) => {
      at = (b.creatures.bandit?.actions?.push('nope') ?? 0) - 1;
    });
    const err = validateBundle(b).errors.find((e) => e.code === 'unresolvedRef');
    expect(err?.path).toBe(`core-srd521/creatures/bandit/actions.${at}`);
  });

  it('запись без source/license и нарушение схемы', () => {
    const b = mutated((b) => {
      const s = b.statuses.prone as unknown as Record<string, unknown>;
      delete s.license;
      (b.items.dagger as unknown as Record<string, unknown>).weight = 1;
    });
    const errors = validateBundle(b).errors;
    expect(codes(errors)).toContain('provenance');
    expect(errors.some((e) => e.code === 'schema' && e.path === 'core-srd521/items/dagger')).toBe(true);
  });

  it('нет перевода, рассинхрон ru/en, параметры, битая ссылка в тексте', () => {
    const b = mutated((b) => {
      delete b.loc.en['content.core-srd521.action.dash.name'];
      b.loc.ru['ui.duration.minutes'] = '{count} мин';
      b.loc.en['content.core-srd521.action.dodge.desc'] = 'See [[status:nope|nothing]].';
    });
    const c = codes(validateBundle(b).errors);
    expect(c).toContain('missingLoc');
    expect(c).toContain('locMismatch');
    expect(c).toContain('locParams');
    expect(c).toContain('locRichText');
  });

  it('нет перевода: путь ошибки указывает язык', () => {
    const key = 'content.core-srd521.action.dash.name';
    const b = mutated((b) => {
      delete b.loc.ru[key];
      delete b.loc.en[key];
    });
    const paths = validateBundle(b)
      .errors.filter((e) => e.code === 'missingLoc')
      .map((e) => e.path);
    expect(paths.sort()).toEqual(['core-srd521/actions/dash/name@en', 'core-srd521/actions/dash/name@ru']);
  });

  it('{ ft } после сборки — ошибка unconvertedDistance', () => {
    const b = mutated((b) => {
      if (b.creatures.wolf) b.creatures.wolf.speed = { ft: 40 };
      const fireBolt = b.actions.fireBolt;
      if (fireBolt?.targeting.type === 'creature') fireBolt.targeting.range = { ft: 120 };
    });
    const errs = validateBundle(b).errors.filter((e) => e.code === 'unconvertedDistance');
    expect(errs.map((e) => e.path).sort()).toEqual([
      'core-srd521/actions/fireBolt/targeting.range',
      'core-srd521/creatures/wolf/speed',
    ]);
  });

  it('кости, порядок таблицы, лицензия пака', () => {
    const b = mutated((b) => {
      const w = b.items.mace?.weapon;
      if (w) w.damage = '1dx';
      b.scaleTables.sneakAttackDice?.points.reverse();
      if (b.items.mace) b.items.mace.license = 'proprietary-internal';
    });
    const c = codes(validateBundle(b).errors);
    expect(c).toEqual(expect.arrayContaining(['dice', 'tableOrder', 'license']));
  });

  it('публичный пак не ссылается на extended-2024', () => {
    const b = mutated((b) => {
      const bandit = b.creatures.bandit;
      if (bandit) bandit.features = [...(bandit.features ?? []), 'assassinate'];
    });
    const err = validateBundle(b).errors.find((e) => e.code === 'packDependency');
    expect(err?.path).toMatch(/^core-srd521\/creatures\/bandit\/features/);
  });

  it('КД стат-блока против доспеха, слот снаряжения', () => {
    const b = mutated((b) => {
      if (b.creatures.bandit?.ac) b.creatures.bandit.ac.value = 13;
      if (b.creatures.scout?.equipment) b.creatures.scout.equipment.offHand = 'longbow';
    });
    expect(codes(validateBundle(b).errors)).toEqual(expect.arrayContaining(['acMismatch', 'equipSlot']));
  });

  it('диалог: переход в никуда, навык не той характеристики, говорящий не на карте', () => {
    const b = mutated((b) => {
      const d = b.dialogues.proctor_intro;
      if (!d) return;
      d.nodes.task = { kind: 'line', speaker: 'ghost', text: 'story.proctor_intro.task', next: 'void' };
      d.nodes.insight = { kind: 'check', ability: 'int', skill: 'insight', dc: 12, onSuccess: 'hint', onFail: 'end' };
    });
    const c = codes(validateBundle(b).errors);
    expect(c).toEqual(expect.arrayContaining(['dialogueEdge', 'skillAbility', 'dialogueSpeaker']));
  });

  it('сценарий: шаблон не совпадает со спауном, нет стычки, зона не trigger', () => {
    const b = mutated((b) => {
      const sc = b.scenarios['stage0-trial'];
      if (!sc) return;
      const npc = sc.npcs.find((n) => n.spawnId === 'wolf');
      if (npc) npc.templateId = 'bandit';
      delete sc.encounters.light;
      sc.zoneTriggers = [{ zone: 'gateExit', dialogue: 'deserter_leader' }];
    });
    const c = codes(validateBundle(b).errors);
    expect(c).toEqual(expect.arrayContaining(['spawnMismatch', 'unresolvedRef', 'zoneKind']));
  });

  it('домашнее правило: значение по умолчанию расходится с DEFAULT_HOUSE_RULES', () => {
    const b = mutated((b) => {
      const h = b.houseRules?.karmicDice;
      if (h) h.default = true;
    });
    expect(codes(validateBundle(b).errors)).toContain('houseRuleDefault');
  });
});

describe('паки-фикстуры (compileBundle)', () => {
  const baseLoc = (id: string) => ({
    [`content.core-srd521.action.${id}.name`]: id,
    [`content.core-srd521.action.${id}.desc`]: id,
  });
  const auto: Parameters<typeof core.action>[1] = {
    tags: [],
    economy: 'action',
    targeting: { type: 'self' },
    resolution: { kind: 'auto' },
    outcomes: {},
  };

  it('повтор id и правка несуществующей записи', () => {
    const a: ContentPack = {
      id: 'core-srd521',
      records: { actions: [core.action('x', auto)] },
      loc: loc(baseLoc('x')),
    };
    const b: ContentPack = {
      id: 'original',
      records: { actions: [{ ...core.action('x', auto), source: 'original', license: 'project' }] },
      patches: { actions: { missing: { tags: [] } } },
      loc: emptyLoc,
    };
    const c = codes(validateBundle(compileBundle([a, b])).errors);
    expect(c).toEqual(expect.arrayContaining(['duplicateId', 'patchTarget']));
  });

  it('extends глубже двух уровней и цикл', () => {
    const keys = {
      ...baseLoc('a'),
      ...baseLoc('b'),
      ...baseLoc('c'),
      ...baseLoc('d'),
      ...baseLoc('p'),
      ...baseLoc('q'),
    };
    const pack: ContentPack = {
      id: 'core-srd521',
      records: {
        actions: [
          core.action('a', auto),
          core.extend('b', 'a'),
          core.extend('c', 'b'),
          core.extend('d', 'c'),
          core.extend('p', 'q'),
          core.extend('q', 'p'),
        ],
      },
      loc: loc(keys),
    };
    const errors = validateBundle(compileBundle([pack])).errors;
    expect(errors.filter((e) => e.code === 'extendsDepth').map((e) => e.path)).toEqual([
      'core-srd521/actions/d/extends',
    ]);
    expect(codes(errors)).toContain('extendsCycle');
  });

  it('стоп-лист: латиница и кириллица целыми словами, без ложных срабатываний', () => {
    const pack: ContentPack = {
      id: 'original',
      records: { statuses: [orig.status('omen', {})] },
      loc: {
        ru: {
          'content.original.status.omen.name': 'Взгляд Бехолдера',
          'content.original.status.omen.desc': 'Тень над Фаэруном',
        },
        en: {
          'content.original.status.omen.name': 'Gaze of the Beholder',
          'content.original.status.omen.desc': 'Seen in D&D',
        },
      },
    };
    const errors = validateBundle(compileBundle([pack])).errors.filter((e) => e.code === 'trademark');
    expect(errors.map((e) => e.path).sort()).toEqual([
      'original/loc.en/content.original.status.omen.desc',
      'original/loc.en/content.original.status.omen.name',
      'original/loc.ru/content.original.status.omen.desc',
      'original/loc.ru/content.original.status.omen.name',
    ]);
    // Русские основы ловятся с окончаниями.
    expect(findTrademark('Бехолдер смотрит')).toBe('Бехолдер');
    expect(findTrademark('логово свежевателей разума')).toBe('свежевателей разума');
    expect(findTrademark('Врата Балдура закрыты')).toBe('Врата Балдура');
    expect(findTrademark("The Mind Flayer's lair")).toBe('Mind Flayer');
    expect(findTrademark('Larian-style camp')).toBe('Larian');
    expect(findTrademark('a beholderish eye')).toBeUndefined();
    expect(findTrademark('Tashas')).toBeUndefined();
    expect(findTrademark('Мистраль')).toBeUndefined();
  });

  it('стоп-лист проверяет и строковые поля записей', () => {
    const b = mutated((b) => {
      if (b.creatures.wolf) b.creatures.wolf.modelKey = 'astarion-wolf';
    });
    const err = validateBundle(b).errors.find((e) => e.code === 'trademark');
    expect(err?.path).toBe('core-srd521/creatures/wolf/modelKey');
  });
});

describe('реестр паков', () => {
  it('STAGE0_PACKS совпадает с реестром', () => {
    expect([...STAGE0_PACKS].sort()).toEqual(Object.keys(PACKS).sort());
  });
});
