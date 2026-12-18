/**
 * Заклинания `core-srd521` (SRD 5.2.1): заговоры и заклинания 1–2 кругов среза этапа 0.
 * Toll the Dead нет в SRD 5.2.1 — он в паке `extended-2024`. Shield — реакция (`reactions.ts`).
 * `upcast.perSlotAbove.damageDice` — кости основного эффекта: у лечащих заклинаний (Healing Word, Cure Wounds)
 * это кости лечения, а не урона.
 */
import type { ActionDef } from '@luprodo/rules';
import { A, END_OF_MY_NEXT_TURN, SLOT, SPELL_MOD, START_OF_MY_NEXT_TURN } from './shared';

const CANTRIP = (damageDice: string) => ({ at: [5, 11, 17] as [5, 11, 17], damageDice });

export const spells: ActionDef[] = [
  // ─── Заговоры ───
  A.action('fireBolt', {
    icon: 'fire-bolt',
    tags: ['spell', 'cantrip', 'attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 120 } },
    resolution: { kind: 'attack', attack: 'rangedSpell' },
    outcomes: {
      onHit: [
        { e: 'damage', amount: { dice: '1d10' }, type: 'fire' },
        { e: 'hazard', op: 'transform', reaction: 'ignite', radius: { ft: 5 } },
      ],
    },
    spell: {
      level: 0,
      school: 'evocation',
      components: ['V', 'S'],
      duration: 'instant',
      cantripScaling: CANTRIP('1d10'),
    },
  }),
  A.action('rayOfFrost', {
    icon: 'ray-of-frost',
    tags: ['spell', 'cantrip', 'attack', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 60 } },
    resolution: { kind: 'attack', attack: 'rangedSpell' },
    outcomes: {
      onHit: [
        { e: 'damage', amount: { dice: '1d8' }, type: 'cold' },
        { e: 'applyStatus', to: 'target', status: 'chilled', duration: START_OF_MY_NEXT_TURN },
      ],
    },
    spell: {
      level: 0,
      school: 'evocation',
      components: ['V', 'S'],
      duration: 'instant',
      cantripScaling: CANTRIP('1d8'),
    },
  }),
  A.action('sacredFlame', {
    icon: 'sacred-flame',
    tags: ['spell', 'cantrip', 'harmful'],
    economy: 'action',
    targeting: { type: 'creature', range: { ft: 60 } },
    resolution: { kind: 'save', ability: 'dex', dc: { spellSave: 'self' } },
    outcomes: { onSaveFail: [{ e: 'damage', amount: { dice: '1d8' }, type: 'radiant' }] },
    spell: {
      level: 0,
      school: 'evocation',
      components: ['V', 'S'],
      duration: 'instant',
      cantripScaling: CANTRIP('1d8'),
    },
  }),

  // ─── 1-й круг ───
  A.action('magicMissile', {
    icon: 'magic-missile',
    tags: ['spell', 'harmful'],
    economy: 'action',
    costs: SLOT,
    targeting: { type: 'creature', range: { ft: 120 }, count: 3, distinct: false },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'damage', amount: { sum: [{ dice: '1d4' }, 1] }, type: 'force' }] },
    spell: {
      level: 1,
      school: 'evocation',
      components: ['V', 'S'],
      duration: 'instant',
      upcast: { perSlotAbove: { targets: 1 } },
    },
  }),
  A.action('burningHands', {
    icon: 'burning-hands',
    tags: ['spell', 'harmful'],
    economy: 'action',
    costs: SLOT,
    targeting: { type: 'area', shape: 'cone', size: { ft: 15 }, origin: 'self' },
    resolution: { kind: 'save', ability: 'dex', dc: { spellSave: 'self' } },
    outcomes: {
      once: [{ e: 'hazard', op: 'transform', reaction: 'ignite', radius: { ft: 15 } }],
      onSaveFail: [{ e: 'damage', amount: { dice: '3d6' }, type: 'fire' }],
      onSaveSuccess: 'half',
    },
    spell: {
      level: 1,
      school: 'evocation',
      components: ['V', 'S'],
      duration: 'instant',
      upcast: { perSlotAbove: { damageDice: '1d6' } },
    },
  }),
  A.action('grease', {
    icon: 'grease',
    tags: ['spell', 'harmful'],
    economy: 'action',
    costs: SLOT,
    targeting: { type: 'area', shape: 'cube', size: { ft: 10 }, origin: 'point', range: { ft: 60 } },
    resolution: { kind: 'save', ability: 'dex', dc: { spellSave: 'self' } },
    outcomes: {
      once: [{ e: 'hazard', op: 'create', hazard: 'grease', at: 'point', radius: { ft: 5 }, duration: { minutes: 1 } }],
      onSaveFail: [{ e: 'applyStatus', to: 'target', status: 'prone', duration: 'permanent' }],
    },
    spell: { level: 1, school: 'conjuration', components: ['V', 'S', 'M'], duration: { minutes: 1 } },
  }),
  A.action('healingWord', {
    icon: 'healing-word',
    tags: ['spell'],
    economy: 'bonus',
    costs: SLOT,
    targeting: { type: 'creature', range: { ft: 60 } },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'heal', amount: { sum: [{ dice: '2d4' }, SPELL_MOD] } }] },
    spell: {
      level: 1,
      school: 'abjuration',
      components: ['V'],
      duration: 'instant',
      upcast: { perSlotAbove: { damageDice: '2d4' } },
    },
  }),
  A.action('cureWounds', {
    icon: 'cure-wounds',
    tags: ['spell'],
    economy: 'action',
    costs: SLOT,
    targeting: { type: 'creature', range: 'touch' },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'heal', amount: { sum: [{ dice: '2d8' }, SPELL_MOD] } }] },
    spell: {
      level: 1,
      school: 'abjuration',
      components: ['V', 'S'],
      duration: 'instant',
      upcast: { perSlotAbove: { damageDice: '2d8' } },
    },
  }),
  A.action('bless', {
    icon: 'bless',
    tags: ['spell'],
    economy: 'action',
    costs: SLOT,
    targeting: { type: 'creature', range: { ft: 30 }, count: 3, distinct: true },
    resolution: { kind: 'auto' },
    outcomes: { always: [{ e: 'applyStatus', status: 'bless', duration: 'concentration' }] },
    spell: {
      level: 1,
      school: 'enchantment',
      components: ['V', 'S', 'M'],
      concentration: true,
      duration: { minutes: 1 },
      upcast: { perSlotAbove: { targets: 1 } },
    },
  }),
  A.action('guidingBolt', {
    icon: 'guiding-bolt',
    tags: ['spell', 'attack', 'harmful'],
    economy: 'action',
    costs: SLOT,
    targeting: { type: 'creature', range: { ft: 120 } },
    resolution: { kind: 'attack', attack: 'rangedSpell' },
    outcomes: {
      onHit: [
        { e: 'damage', amount: { dice: '4d6' }, type: 'radiant' },
        { e: 'applyStatus', to: 'target', status: 'guided', duration: END_OF_MY_NEXT_TURN },
      ],
    },
    spell: {
      level: 1,
      school: 'evocation',
      components: ['V', 'S'],
      duration: { rounds: 1 },
      upcast: { perSlotAbove: { damageDice: '1d6' } },
    },
  }),

  // ─── 2-й круг ───
  A.action('scorchingRay', {
    icon: 'scorching-ray',
    tags: ['spell', 'attack', 'harmful'],
    economy: 'action',
    costs: SLOT,
    targeting: { type: 'creature', range: { ft: 120 }, count: 3, distinct: false },
    resolution: { kind: 'attack', attack: 'rangedSpell' },
    outcomes: { onHit: [{ e: 'damage', amount: { dice: '2d6' }, type: 'fire' }] },
    spell: {
      level: 2,
      school: 'evocation',
      components: ['V', 'S'],
      duration: 'instant',
      upcast: { perSlotAbove: { targets: 1 } },
    },
  }),
  A.action('mistyStep', {
    icon: 'misty-step',
    tags: ['spell', 'movement'],
    economy: 'bonus',
    costs: SLOT,
    targeting: { type: 'point', range: { ft: 30 } },
    resolution: { kind: 'auto' },
    outcomes: { once: [{ e: 'move', who: 'self', kind: 'teleport', d: { ft: 30 } }] },
    spell: { level: 2, school: 'conjuration', components: ['V'], duration: 'instant' },
  }),
  // Призрачное оружие: атака при сотворении и бонусная атака `spiritualWeaponAttack` на время концентрации.
  A.action('spiritualWeapon', {
    icon: 'spiritual-weapon',
    tags: ['spell', 'attack', 'harmful'],
    economy: 'bonus',
    costs: SLOT,
    targeting: { type: 'creature', range: { ft: 60 } },
    resolution: { kind: 'attack', attack: 'meleeSpell' },
    outcomes: {
      once: [{ e: 'grantAction', to: 'self', action: 'spiritualWeaponAttack', until: 'concentration' }],
      onHit: [{ e: 'damage', amount: { sum: [{ dice: '1d8' }, SPELL_MOD] }, type: 'force' }],
    },
    spell: {
      level: 2,
      school: 'evocation',
      components: ['V', 'S'],
      concentration: true,
      duration: { minutes: 1 },
      upcast: { perSlotAbove: { damageDice: '1d8' } },
    },
  }),
  A.action('spiritualWeaponAttack', {
    icon: 'spiritual-weapon',
    tags: ['attack', 'harmful'],
    economy: 'bonus',
    targeting: { type: 'creature', range: { ft: 60 } },
    resolution: { kind: 'attack', attack: 'meleeSpell' },
    outcomes: { onHit: [{ e: 'damage', amount: { sum: [{ dice: '1d8' }, SPELL_MOD] }, type: 'force' }] },
  }),
  A.action('holdPerson', {
    icon: 'hold-person',
    tags: ['spell', 'harmful'],
    economy: 'action',
    costs: SLOT,
    targeting: {
      type: 'creature',
      range: { ft: 60 },
      count: 1,
      distinct: true,
      filter: { p: 'creatureType', who: 'target', in: ['humanoid'] },
    },
    resolution: { kind: 'save', ability: 'wis', dc: { spellSave: 'self' } },
    outcomes: { onSaveFail: [{ e: 'applyStatus', to: 'target', status: 'holdPerson', duration: 'concentration' }] },
    spell: {
      level: 2,
      school: 'enchantment',
      components: ['V', 'S', 'M'],
      concentration: true,
      duration: { minutes: 1 },
      upcast: { perSlotAbove: { targets: 1 } },
    },
  }),
];
