/**
 * Сборка существ и предметов из шаблонов контента (для MockSession и генератора фикстур).
 * TODO(A5): заменить на `createInitialState` / спавн ядра.
 */
import type {
  ContentBundle,
  Creature,
  EntityId,
  EquipSlot,
  GameState,
  ItemDefId,
  MapSpawn,
  PlayerId,
  ReactionPolicy,
  Vec3,
} from '@luprodo/rules';
import { fullCasterSlots } from './content';

/** Создать экземпляр предмета `<owner>.<defId>[.<n>]` в `state.items`. */
export function addItem(state: GameState, owner: string, defId: ItemDefId, charges?: number): string {
  let id = `${owner}.${defId}`;
  for (let n = 2; state.items[id]; n++) id = `${owner}.${defId}.${n}`;
  state.items[id] = { id, defId, identified: true, ...(charges !== undefined ? { charges } : {}) };
  return id;
}

export interface SpawnOptions {
  id: EntityId;
  templateId: string;
  pos: Vec3;
  facing: number;
  faction: Creature['faction'];
  controller: PlayerId | 'ai';
}

/** Существо по шаблону: полные хиты, ресурсы и ячейки по уровню, снаряжение — новые экземпляры предметов. */
export function makeCreature(state: GameState, content: ContentBundle, o: SpawnOptions): Creature {
  const t = content.creatures[o.templateId];
  if (!t) throw new Error(`mock.noTemplate: ${o.templateId}`);
  const resources: Creature['resources'] = structuredClone(t.resources ?? {});
  for (const cl of t.classes ?? []) {
    if (!content.classes[cl.classId]?.spellcasting) continue;
    const byLevel = fullCasterSlots(cl.level);
    const total = byLevel.reduce((a, b) => a + b, 0);
    resources.spellSlot = { current: total, max: total, byLevel };
  }
  const equipment: Creature['equipment'] = {};
  for (const [slot, defId] of Object.entries(t.equipment ?? {}) as [EquipSlot, ItemDefId][]) {
    const def = content.items[defId];
    equipment[slot] = addItem(state, o.id, defId, def?.charges?.max);
  }
  const inventory = (t.inventory ?? []).map((defId) => addItem(state, o.id, defId, content.items[defId]?.charges?.max));
  const reactionPolicy: Record<string, ReactionPolicy> = {};
  for (const r of t.reactions ?? []) reactionPolicy[r] = content.reactions[r]?.prompt ?? 'ask';
  return {
    id: o.id,
    templateId: o.templateId,
    name: t.name,
    faction: o.faction,
    controller: o.controller,
    pos: { ...o.pos },
    facing: o.facing,
    size: t.size,
    abilities: { ...t.abilities },
    classes: structuredClone(t.classes ?? []),
    hp: { current: t.hp.max, max: t.hp.max, temp: 0 },
    resources,
    statuses: [],
    features: [...(t.features ?? [])],
    actions: [...(t.actions ?? [])],
    reactions: [...(t.reactions ?? [])],
    proficiencies: structuredClone(t.proficiencies),
    equipment,
    inventory,
    life: { state: 'alive', deathSaves: { s: 0, f: 0 } },
    reactionPolicy,
    ...(t.portrait !== undefined ? { portrait: t.portrait } : {}),
    modelKey: t.modelKey,
  };
}

/** Существо со спавна карты. */
export function spawnCreature(
  state: GameState,
  content: ContentBundle,
  s: MapSpawn,
  controller: PlayerId | 'ai',
): Creature {
  return makeCreature(state, content, {
    id: s.id,
    templateId: s.entityTemplate,
    pos: s.pos,
    facing: s.facing,
    faction: s.faction,
    controller,
  });
}
