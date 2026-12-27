import {
  applyHealing,
  applyStatus,
  BASE_REACH,
  type ContentBundle,
  type DialogueDef,
  distanceToPoint,
  emit,
  type MapDef,
  type MapProp,
  type PropDef,
  registerEncounterHandlers,
  startDialogue,
  type Vec3,
} from '@luprodo/rules';
import { useFieldDevice } from '@luprodo/rules/src/combat/fieldDevices';
import { gateDestination } from '@luprodo/rules/src/combat/hazards';
import { reject } from '@luprodo/rules/src/context';
import { healingFormula, relicKey } from '../creator/magicItems';
import { SPIRE_BIOMES, type SpireBiome } from './spireBiomes';
import { POTION } from './towerRun';

const source = { source: 'tower', license: 'project' } as const;
export const SUPERIOR = 'potionOfSuperiorHealing';
export function spireItems(bundle: ContentBundle) {
  const id = relicKey(SUPERIOR),
    base = bundle.items[POTION],
    drink = bundle.actions.drinkPotion;
  if (!base || !drink) throw new Error('spire.noPotion');
  return {
    items: {
      ...bundle.items,
      [id]: {
        ...base,
        id,
        name: 'spire.superior',
        use: { action: id, consume: true },
        charges: { max: 1, recharge: 'never' as const },
      },
    },
    actions: {
      ...bundle.actions,
      [id]: {
        ...drink,
        id,
        name: 'spire.superior',
        outcomes: { always: [{ e: 'heal' as const, amount: { dice: healingFormula(8) } }] },
      },
    },
  };
}
export const ALTAR = 'sealAltar';
export const AWAKEN = 'spireWake';
const SHRINE_HEAL = 18;
const SHRINE_ROUNDS = 5;
const curios = {
  spireShrine: [
    'Алтарь Шпиля',
    'Spire Shrine',
    `В разведке выберите одно: восстановить ${SHRINE_HEAL} ОЗ или получить Благословение на ${SHRINE_ROUNDS} раундов.`,
    `While scouting, choose one: recover ${SHRINE_HEAL} HP or gain Bless for ${SHRINE_ROUNDS} rounds.`,
  ],
  spireChest: [
    'Запечатанный Реликварий Шпиля',
    'Sealed Spire Reliquary',
    'Внутри звенят склянки целителей Академии.',
    'The healers of the Academy sealed potions inside.',
  ],
  spireObelisk: [
    'Рунный Обелиск',
    'Runic Obelisk',
    'Разрушьте руны, чтобы открыть прострел.',
    'Break the runes to open a firing lane.',
  ],
  spireVat: [
    'Алхимический Чан',
    'Alchemical Vat',
    'Огонь мгновенно взрывает реагент.',
    'Fire detonates the reagent instantly.',
  ],
  spireBrazier: [
    'Жаровня Шпиля',
    'Spire Brazier',
    'Бронзовая чаша служит укрытием.',
    'The bronze bowl provides cover.',
  ],
  spireCrystal: [
    'Призма Шпиля',
    'Spire Prism',
    'Непрозрачный кристалл. Можно разбить.',
    'An opaque crystal. Can be shattered.',
  ],
} as const;
type Curio = keyof typeof curios;
const properties: Record<Curio, Partial<PropDef>> = {
  spireShrine: {},
  spireChest: { cover: 'half' },
  spireBrazier: { cover: 'half' },
  spireObelisk: { cover: 'threeQuarters', breakable: { ac: 15, hp: 22 } },
  spireCrystal: { cover: 'full', breakable: { ac: 12, hp: 14 } },
  spireVat: {
    cover: 'half',
    breakable: { ac: 10, hp: 5, breakOn: { damageTypes: ['fire'] }, burst: 'oilBarrelBurst' },
  },
};
export const SPIRE_PROPS: Record<string, PropDef> = Object.fromEntries(
  (Object.keys(curios) as Curio[]).map((id) => [
    id,
    {
      ...source,
      id,
      name: `spire.prop.${id}.name`,
      description: `spire.prop.${id}.desc`,
      ...properties[id],
    },
  ]),
);
export function curio(kind: Curio, id: string, pos: Vec3, superior = false): MapProp {
  // Blocks are local coordinates. The obelisk's narrow waist leaves the upper silhouette exposed.
  const h = {
    spireCrystal: 2.7,
    spireObelisk: 1.45,
    spireBrazier: 1.15,
    spireVat: 1.25,
    spireChest: 0.75,
    spireShrine: 1.2,
  }[kind];
  const r = kind === 'spireCrystal' ? 0.7 : 0.5;
  const p: MapProp = { kind, id, pos, rotY: 0, blocks: { min: { x: -r, y: 0, z: -r }, max: { x: r, y: h, z: r } } };
  if (kind === 'spireVat') p.hazardOnBreak = 'fire';
  if (kind === 'spireChest') {
    p.interact = ['loot'];
    p.state = { lootIds: superior ? [POTION, relicKey(SUPERIOR)] : [POTION, POTION] };
  }
  if (kind === 'spireShrine') p.interact = ['use'];
  return p;
}

const shrine: DialogueDef = {
  ...source,
  id: ALTAR,
  start: 'vow',
  nodes: {
    vow: {
      kind: 'choice',
      speaker: 'narrator',
      text: 'spire.vow',
      options: [
        { id: 'mend', text: 'spire.mend', next: 'mend' },
        { id: 'grace', text: 'spire.grace', next: 'grace' },
      ],
    },
    mend: { kind: 'end', effects: [{ e: 'heal', amount: SHRINE_HEAL }] },
    grace: { kind: 'end', effects: [{ e: 'applyStatus', status: 'bless', duration: { rounds: SHRINE_ROUNDS } }] },
  },
};
export function installSpireCurios(content: ContentBundle, def: MapDef, biome: SpireBiome) {
  content.props = { ...content.props, ...structuredClone(SPIRE_PROPS) };
  content.dialogues = {
    ...content.dialogues,
    [ALTAR]: shrine,
    [AWAKEN]: {
      ...source,
      id: AWAKEN,
      start: 'wake',
      nodes: {
        wake: {
          kind: 'end',
          effects: [
            ...def.spawns.filter((p) => p.faction === 'hostile').map((p) => ({ e: 'spawn' as const, entity: p.id })),
            { e: 'startCombat', encounter: AWAKEN },
          ],
        },
      },
    },
  };
  for (const lang of ['ru', 'en'] as const) {
    const loc = content.loc[lang],
      i = lang === 'ru' ? 0 : 1;
    loc[def.name] = SPIRE_BIOMES[biome][lang];
    loc['spire.superior'] = i ? 'Potion of Superior Healing' : 'Зелье высшего лечения';
    for (const [kind, text] of Object.entries(curios)) {
      loc[`spire.prop.${kind}.name`] = text[i];
      loc[`spire.prop.${kind}.desc`] = text[i + 2] ?? '';
    }
    loc['spire.vow'] = i
      ? 'The seal remembers one vow. What will you ask of it?'
      : 'Печать помнит лишь одну клятву. О чём попросить её?';
    loc['spire.mend'] = i ? `Mend my wounds · ${SHRINE_HEAL} HP` : `Исцели мои раны · ${SHRINE_HEAL} ОЗ`;
    loc['spire.grace'] = i
      ? `Guide my hand · Bless for ${SHRINE_ROUNDS} rounds`
      : `Направь мою руку · Благословение на ${SHRINE_ROUNDS} раундов`;
    loc['ui.field.quench'] = i
      ? 'Bonus action: extinguish a seal. A shrine also grants 8 HP and Bless for 3 rounds.'
      : 'Бонусное действие: погасить печать. Алтарь также даёт 8 ОЗ и Благословение на 3 раунда.';
  }
  // The field engine owns bonus cost, reach, activation and cancellation, including reaction replay.
  const devices = def.field?.devices ?? [];
  registerEncounterHandlers(content, {
    useFieldDevice(s, session, op, out) {
      useFieldDevice(s, session, op, out);
      if (op.prop === ALTAR) {
        applyHealing(s, op.actor, 8, session.content, out);
        applyStatus(s, op.actor, 'bless', { duration: { rounds: 3 } }, session.content, out);
      }
    },
    // Scouting is outside initiative. Use the expedition command hook so all changes are
    // committed by the local transport (including events), never by editing a live snapshot.
    continueEncounter(d, cmd) {
      const { s, out, map } = d;
      const device = devices.find((x) => x.prop === cmd.encounter);
      const who = s.entities[cmd.actor],
        p = def.props.find((x) => x.id === cmd.encounter),
        st = s.props[cmd.encounter];
      if (!device || !who || !p || !st || st.active || st.destroyed || s.mode !== 'exploration')
        reject('invalidTarget');
      if (distanceToPoint(who, p.pos) > BASE_REACH) reject('outOfRange');
      if (device.kind === 'relay') {
        const to = gateDestination(s, d.content, map, who, device.exit);
        if (!to) reject('noPath');
        emit(s, out, { t: 'moved', actor: cmd.actor, path: [who.pos, to], cost: 0, kind: 'teleport' });
        who.pos = to;
        delete s.paths;
      } else {
        st.active = true;
        emit(s, out, { t: 'prop', prop: p.id, change: { active: true } });
        if (p.id === ALTAR) startDialogue(d, ALTAR, cmd.actor);
      }
    },
  });
}
