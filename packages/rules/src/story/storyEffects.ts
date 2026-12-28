import { GRAPPLED } from '../combat/grapple';
import { startCombat } from '../combat/initiative';
import { advanceTurn, checkCombatEnd } from '../combat/turns';
import { type Draft, reject, scenarioOf } from '../context';
import { applyHealing } from '../effects/life';
import { emit } from '../events/emit';
import { preparePortent } from '../pipeline/decisions';
import { cloneState } from '../pipeline/session';
import { EQUIP_SLOTS } from '../queries/creature';
import { applyStatus, removeStatusInstance } from '../statuses/apply';
import { endConcentration } from '../statuses/concentration';
import type { ContentBundle, CreatureTemplate, ScenarioDef, StoryEffect } from '../types/content';
import type { Creature, GameState } from '../types/state';
import { createItem, receiveItem } from '../world/items';
import { awardXp } from '../world/progression';

export function spawnEntity(d: Draft, id: string, initial?: ScenarioDef): void {
  const { s, content, map, out } = d;
  if (s.entities[id]) return;
  const scenario = initial ?? scenarioOf(d);
  const spawn = map.def.spawns.find((p) => p.id === id);
  if (!spawn) reject('noEntity');
  const pc = scenario?.party.find((p) => p.spawnId === id);
  const npc = scenario?.npcs.find((p) => p.spawnId === id);
  const templateId = pc?.templateId ?? npc?.templateId ?? spawn.entityTemplate;
  const t = content.creatures[templateId];
  if (!t) reject('noEntity');
  instantiateCreature(
    s,
    content,
    t,
    {
      id,
      faction: pc ? 'party' : (npc?.faction ?? spawn.faction),
      controller: pc?.controller ?? 'ai',
      pos: spawn.pos,
      facing: spawn.facing,
    },
    !!pc,
  );
  if (!initial) emit(s, out, { t: 'spawned', who: id });
}

export function instantiateCreature(
  s: GameState,
  content: ContentBundle,
  t: CreatureTemplate,
  placement: Pick<Creature, 'id' | 'faction' | 'controller' | 'pos' | 'facing' | 'summon'>,
  pc = false,
): Creature {
  const c: Creature = cloneState({
    ...placement,
    templateId: t.id,
    name: t.name,
    size: t.size,
    abilities: t.abilities,
    classes: t.classes ?? [],
    hp: { max: t.hp.max, current: t.hp.max, temp: 0 },
    resources: t.resources ?? {},
    statuses: [],
    features: [...new Set([...(t.features ?? []), ...(t.epicBoonIds ?? [])])],
    ...(t.irresistibleAbility ? { irresistibleAbility: t.irresistibleAbility } : {}),
    ...(t.signatureSpells ? { signatureSpells: [...t.signatureSpells] } : {}),
    ...(t.epicBoonIds ? { epicBoonIds: [...t.epicBoonIds] } : {}),
    ...(t.energyResistances ? { energyResistances: [...t.energyResistances] } : {}),
    actions: t.actions ?? [],
    reactions: t.reactions ?? [],
    proficiencies: t.proficiencies,
    equipment: {},
    inventory: [],
    life: { state: 'alive', deathSaves: { s: 0, f: 0 } },
    reactionPolicy: {},
    modelKey: t.modelKey,
    ...(t.species ? { species: t.species } : {}),
    ...(t.background ? { background: t.background } : {}),
    ...(t.weaponMasteries ? { weaponMasteries: t.weaponMasteries } : {}),
    ...(t.resilientAbility ? { resilientAbility: t.resilientAbility } : {}),
    ...(t.telekineticAbility ? { telekineticAbility: t.telekineticAbility } : {}),
    ...(t.spellbook ? { spellbook: t.spellbook, preparedSpells: t.preparedSpells ?? [] } : {}),
    ...(t.mysticArcanum ? { mysticArcanum: { ...t.mysticArcanum } } : {}),
    ...(t.spellMastery ? { spellMastery: { ...t.spellMastery } } : {}),
    ...(t.portrait ? { portrait: t.portrait } : {}),
  });
  s.entities[c.id] = c;
  preparePortent(s, c, content);
  for (const r of Object.values(c.resources)) if (r.byLevel && !r.byLevelMax) r.byLevelMax = [...r.byLevel];
  for (const slot of EQUIP_SLOTS) {
    const def = t.equipment?.[slot];
    if (def) c.equipment[slot] = createItem(s, content, def);
  }
  for (const def of t.inventory ?? []) {
    const cp = content.items[def]?.currencyCp;
    if (pc && cp !== undefined) s.party.gold = (s.party.gold ?? 0) + cp;
    else c.inventory.push(createItem(s, content, def));
  }
  return c;
}

function despawn(d: Draft, who: string): void {
  const { s, out, content } = d;
  const c = s.entities[who];
  if (!c) return;
  if (s.party.members.includes(who)) reject('invalidTarget');
  endConcentration(s, who, content, out);
  for (const other of Object.values(s.entities).sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (other.id === who) continue;
    for (const inst of [...other.statuses]) {
      if (inst.statusId === GRAPPLED && inst.sourceId === who) {
        removeStatusInstance(s, other.id, inst.id, content, out);
      }
    }
  }
  for (const id of [...c.inventory, ...Object.values(c.equipment)]) delete s.items[id];
  delete s.entities[who];
  emit(s, out, { t: 'despawned', who });
  if (s.combat?.turn.actorId === who && !checkCombatEnd(d)) advanceTurn(d);
}

export function applyStoryEffects(d: Draft, actor: string, effects: readonly StoryEffect[]): void {
  const { s, content, out, map } = d;
  for (const e of effects) {
    const who = 'to' in e && e.to === 'leader' ? s.party.leader : actor;
    switch (e.e) {
      case 'setFlag':
        s.flags[e.flag] = e.value;
        emit(s, out, { t: 'flag', key: e.flag, value: e.value });
        break;
      case 'spawn':
        spawnEntity(d, e.entity);
        break;
      case 'removeEntity':
      case 'despawn':
        despawn(d, e.entity);
        break;
      case 'heal':
        applyHealing(s, who, e.amount, content, out);
        break;
      case 'applyStatus':
        applyStatus(
          s,
          who,
          e.status,
          { sourceId: actor, ...(e.duration ? { duration: e.duration } : {}) },
          content,
          out,
        );
        break;
      case 'giveItem': {
        const c = s.entities[who];
        if (!c) reject('noEntity');
        for (let i = 0; i < (e.count ?? 1); i++) receiveItem(d, c, createItem(s, content, e.item));
        break;
      }
      case 'xp':
        awardXp(d, e.amount);
        break;
      case 'startCombat': {
        const encounter = scenarioOf(d)?.encounters[e.encounter];
        if (!encounter) reject('noCombatants');
        const extra = e.ambush ? (encounter.ambushSpawnIds ?? []) : [];
        for (const id of extra) spawnEntity(d, id);
        startCombat(
          s,
          {
            participants: [...s.party.members, ...encounter.spawnIds, ...extra],
            surprised: e.ambush ? s.party.members : [],
            ...(encounter.field ? { field: encounter.field } : {}),
            ...(encounter.afterVictory || encounter.field ? { encounterId: e.encounter } : {}),
          },
          content,
          out,
          map,
          d.decideAiReaction,
        );
        break;
      }
      case 'endScene':
        delete s.dialogue;
        s.flags['scene.outcome'] = e.outcome;
        s.mode = 'ended';
        emit(s, out, { t: 'sceneEnded', outcome: e.outcome });
        break;
    }
  }
}
