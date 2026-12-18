import { describe, expect, it } from 'vitest';
import type { MapProp } from '../../src';
import { compileMap, coverBetween, hasLineOfSight } from '../../src';
import { makeMapDef, miniMapDef, v } from '../fixtures/miniMap';

const map = compileMap(miniMapDef);

describe('hasLineOfSight (глаза y + 1,5 м → центр цели y + 0,9 м)', () => {
  it('открытое поле — видно', () => {
    expect(hasLineOfSight(map, v(2.25, 0, 4.25), v(4.75, 0, 4.25))).toBe(true);
  });

  it('стена между точками — не видно', () => {
    expect(hasLineOfSight(map, v(6, 0, 8.25), v(6, 0, 11.5))).toBe(false);
    expect(hasLineOfSight(map, v(6, 0, 11.5), v(6, 0, 8.25))).toBe(false);
  });

  it('глубоко на платформе из-под её края не видно, издалека — видно (лучи в 3D)', () => {
    expect(hasLineOfSight(map, v(7.25, 0, 4.25), v(11, 3, 4.25))).toBe(false);
    expect(hasLineOfSight(map, v(0.25, 0, 4.25), v(11, 3, 4.25))).toBe(true);
  });

  it('с платформы на землю видно поверх края', () => {
    expect(hasLineOfSight(map, v(9, 3, 4.25), v(4, 0, 4.25))).toBe(true);
  });

  it('частичный блокер (бочка, потолок half) сам по себе не закрывает обзор', () => {
    const barrel: MapProp = {
      id: 'barrel',
      kind: 'barrel',
      pos: v(4.25, 0, 4.25),
      rotY: 0,
      blocks: { min: v(-0.4, 0, -0.4), max: v(0.4, 2, 0.4) },
    };
    const m = compileMap(makeMapDef({ props: [barrel] }));
    expect(hasLineOfSight(m, v(2.25, 0, 4.25), v(6.25, 0, 4.25))).toBe(true);
    expect(coverBetween(m, v(2.25, 0, 4.25), v(6.25, 0, 4.25))).toBe('half');
  });

  it('высоты глаз и цели настраиваются (для точки происхождения AoE)', () => {
    // от точки на земле (без «глаз») к центру цели за колонной A
    expect(hasLineOfSight(map, v(2.5, 0, 5.5), v(2.5, 0, 7.75), { fromHeight: 0.9 })).toBe(false);
    expect(hasLineOfSight(map, v(2.5, 3.2, 5.5), v(2.5, 0, 7.75), { fromHeight: 0, toHeight: 3.2 })).toBe(true);
  });
});

describe('coverBetween (5 лучей: центр + 4 угла силуэта цели)', () => {
  it('ничего между — none', () => {
    expect(coverBetween(map, v(2.25, 0, 4.25), v(4.75, 0, 4.25))).toBe('none');
  });

  it('колонна 3 м закрывает один бок цели (2 луча из 5) — half', () => {
    expect(coverBetween(map, v(7.25, 0, 3.75), v(7.25, 0, 7.75))).toBe('half');
  });

  it('колонна закрывает центр и бок (3 луча) — threeQuarters', () => {
    expect(coverBetween(map, v(6.9, 0, 3.75), v(6.9, 0, 7.75))).toBe('threeQuarters');
  });

  it('цель целиком за колонной — full, и LOS нет', () => {
    expect(coverBetween(map, v(6.5, 0, 3.75), v(6.5, 0, 7.5))).toBe('full');
    expect(hasLineOfSight(map, v(6.5, 0, 3.75), v(6.5, 0, 7.5))).toBe(false);
  });

  it('стена между — full', () => {
    expect(coverBetween(map, v(6, 0, 8.25), v(6, 0, 11.5))).toBe('full');
  });

  it('укрытие работает только с противоположной стороны: цель перед колонной — none', () => {
    expect(coverBetween(map, v(7.25, 0, 9.75), v(7.25, 0, 7.75))).toBe('none');
  });

  it('стена сбоку, вдоль линии огня (цель прижата к ней) — укрытия нет', () => {
    // угол силуэта «утонул» бы в стене — он подтягивается к центру, а не считается перекрытым
    expect(coverBetween(map, v(1.25, 0, 9.75), v(6, 0, 9.75))).toBe('none');
    expect(coverBetween(map, v(6, 0, 9.75), v(3.25, 0, 9.75))).toBe('none');
  });

  it('LOS ⇔ укрытие не полное (2024: цель нельзя выбрать только за полным укрытием) — в обе стороны', () => {
    // Фиксированный набор с заранее известным укрытием: и закрытые, и открытые случаи.
    const cases = [
      [v(6.5, 0, 3.75), v(6.5, 0, 7.5), 'full'], // целиком за колонной B
      [v(6, 0, 8.25), v(6, 0, 11.5), 'full'], // стена
      [v(7.25, 0, 4.25), v(11, 3, 4.25), 'full'], // глубоко на платформе, из-под края
      [v(6.9, 0, 3.75), v(6.9, 0, 7.75), 'threeQuarters'], // центр закрыт, но край виден
      [v(7.25, 0, 3.75), v(7.25, 0, 7.75), 'half'],
      [v(2.25, 0, 4.25), v(4.75, 0, 4.25), 'none'],
      [v(0.25, 0, 4.25), v(11, 3, 4.25), 'half'], // издалека край платформы прячет только ноги
    ] as const;
    for (const [a, b, expected] of cases) {
      expect(coverBetween(map, a, b), `${JSON.stringify(a)} → ${JSON.stringify(b)}`).toBe(expected);
      expect(hasLineOfSight(map, a, b)).toBe(expected !== 'full');
      // и обратное направление (укрытие может отличаться, равносильность — нет)
      expect(hasLineOfSight(map, b, a)).toBe(coverBetween(map, b, a) !== 'full');
    }
    expect(cases.some(([, , c]) => c === 'full')).toBe(true);
    expect(cases.some(([, , c]) => c !== 'full' && c !== 'none')).toBe(true);
  });

  it('центр цели закрыт, но край виден — LOS есть (можно выбрать целью, укрытие threeQuarters)', () => {
    expect(hasLineOfSight(map, v(6.9, 0, 3.75), v(6.9, 0, 7.75))).toBe(true);
  });
});
