/**
 * Beast forms for Polymorph (L4) and Wild Shape (including Moon Druid L6+ Improved Circle Forms).
 * Declarative table + param overrides so content packs can either pick a named form or supply custom stats.
 */
import type { ActionDef, ContentBundle } from '../types/content';
import type { ActionId, Size } from '../types/core';
import type { Creature, StatusInstance } from '../types/state';

export interface BeastFormSpec {
  id: string;
  tempHp: number;
  ac: number;
  speedFt: number;
  str: number;
  dex: number;
  con: number;
  size: Size;
  actions: ActionId[];
  /** True for harmless CR 0 critters (sheep, frog) that have no combat attack actions. */
  harmless?: boolean;
}

export const BEAST_FORMS: Readonly<Record<string, BeastFormSpec>> = {
  giantApe: {
    id: 'giantApe',
    tempHp: 157,
    ac: 12,
    speedFt: 40,
    str: 23,
    dex: 14,
    con: 18,
    size: 'huge',
    actions: ['giantApeFist', 'giantApeRock'],
  },
  tyrannosaurusRex: {
    id: 'tyrannosaurusRex',
    tempHp: 136,
    ac: 13,
    speedFt: 50,
    str: 25,
    dex: 10,
    con: 19,
    size: 'huge',
    actions: ['trexBite'],
  },
  trex: {
    id: 'trex',
    tempHp: 136,
    ac: 13,
    speedFt: 50,
    str: 25,
    dex: 10,
    con: 19,
    size: 'huge',
    actions: ['trexBite'],
  },
  giantCrocodile: {
    id: 'giantCrocodile',
    tempHp: 85,
    ac: 14,
    speedFt: 30,
    str: 21,
    dex: 9,
    con: 17,
    size: 'huge',
    actions: ['giantCrocodileBite'],
  },
  giantConstrictor: {
    id: 'giantConstrictor',
    tempHp: 60,
    ac: 12,
    speedFt: 30,
    str: 19,
    dex: 14,
    con: 12,
    size: 'huge',
    actions: ['constrictorBite'],
  },
  polarBear: {
    id: 'polarBear',
    tempHp: 42,
    ac: 12,
    speedFt: 40,
    str: 20,
    dex: 10,
    con: 16,
    size: 'large',
    actions: ['polarBearClaw'],
  },
  direWolf: {
    id: 'direWolf',
    tempHp: 37,
    ac: 14,
    speedFt: 50,
    str: 17,
    dex: 15,
    con: 15,
    size: 'large',
    actions: ['direBite'],
  },
  brownBear: {
    id: 'brownBear',
    tempHp: 34,
    ac: 11,
    speedFt: 40,
    str: 19,
    dex: 10,
    con: 16,
    size: 'large',
    actions: ['beastBite'],
  },
  giantEagle: {
    id: 'giantEagle',
    tempHp: 26,
    ac: 13,
    speedFt: 80,
    str: 16,
    dex: 17,
    con: 13,
    size: 'large',
    actions: ['beastBite'],
  },
  sheep: {
    id: 'sheep',
    tempHp: 3,
    ac: 10,
    speedFt: 30,
    str: 3,
    dex: 10,
    con: 11,
    size: 'small',
    actions: [],
    harmless: true,
  },
  frog: {
    id: 'frog',
    tempHp: 1,
    ac: 11,
    speedFt: 20,
    str: 1,
    dex: 13,
    con: 8,
    size: 'tiny',
    actions: [],
    harmless: true,
  },
};

const VALID_SIZES = new Set<Size>(['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan']);

/** Universal non-weapon, non-spell actions still permitted while Polymorphed. */
export const BASIC_POLYMORPH_ACTIONS: ReadonlySet<string> = new Set([
  'dash',
  'disengage',
  'dodge',
  'help',
  'helpRevive',
  'hide',
  'jump',
  'jumpBonus',
  'shove',
  'shoveBonus',
  'grapple',
  'standUp',
  'escapeGrapple',
  'escapeRestraint',
  'search',
  'revertPolymorph',
]);

/** Natural beast attack IDs that do not require an equipped weapon or weapon proficiency. */
export const NATURAL_ATTACK_IDS: ReadonlySet<string> = new Set([
  'beastBite',
  'direBite',
  'giantApeFist',
  'giantApeRock',
  'giantCrocodileBite',
  'polarBearClaw',
  'constrictorBite',
  'trexBite',
  'lunarClaw',
  'lunarBite',
]);

function numParam(params: StatusInstance['params'], key: string, fallback: number): number {
  const v = params?.[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

const DEFAULT_BEAST_FORM: BeastFormSpec = {
  id: 'giantApe',
  tempHp: 157,
  ac: 12,
  speedFt: 40,
  str: 23,
  dex: 14,
  con: 18,
  size: 'huge',
  actions: ['giantApeFist', 'giantApeRock'],
};

/** Resolves a Polymorph / Wild Shape beast form from `StatusInstance.params`. */
export function resolveBeastForm(params?: StatusInstance['params']): BeastFormSpec {
  const name = typeof params?.form === 'string' ? params.form : 'giantApe';
  const base: BeastFormSpec = BEAST_FORMS[name] ?? BEAST_FORMS.giantApe ?? DEFAULT_BEAST_FORM;
  const sizeParam = params?.size;
  const size: Size =
    typeof sizeParam === 'string' && VALID_SIZES.has(sizeParam as Size) ? (sizeParam as Size) : base.size;
  const extraAction = typeof params?.action === 'string' ? [params.action] : undefined;
  return {
    id: name,
    tempHp: numParam(params, 'tempHp', base.tempHp),
    ac: numParam(params, 'ac', base.ac),
    speedFt: numParam(params, 'speedFt', base.speedFt),
    str: numParam(params, 'str', base.str),
    dex: numParam(params, 'dex', base.dex),
    con: numParam(params, 'con', base.con),
    size,
    actions: extraAction ?? base.actions,
    ...(base.harmless ? { harmless: true } : {}),
  };
}

/** Beast actions granted by a form that actually exist in `content.actions` (with fallback to `beastBite` for combat beasts). */
export function beastFormActions(params: StatusInstance['params'] | undefined, content: ContentBundle): ActionId[] {
  const form = resolveBeastForm(params);
  if (form.harmless) return [];
  const present = form.actions.filter((id) => content.actions[id] !== undefined);
  if (present.length > 0) return present;
  if (content.actions.direBite && (form.id === 'direWolf' || form.id === 'polarBear' || form.id === 'giantConstrictor'))
    return ['direBite'];
  if (content.actions.beastBite) return ['beastBite'];
  return [];
}

/** True when `def` is a natural beast attack (either known natural ID or granted by polymorph/wildShape). */
export function isNaturalAttackAction(def: ActionDef, c: Creature, content: ContentBundle): boolean {
  if (NATURAL_ATTACK_IDS.has(def.id)) return true;
  const poly = c.statuses.find((s) => s.statusId === 'polymorph');
  if (poly && beastFormActions(poly.params, content).includes(def.id)) return true;
  const ws = c.statuses.find((s) => s.statusId === 'wildShape');
  if (ws && beastFormActions(ws.params, content).includes(def.id)) return true;
  return false;
}
