import type { TurnDraft } from '../combat/fieldClock';
import { type Draft, reject } from '../context';
import { emit } from '../events/emit';
import type { Command } from '../types/commands';
import type { GameState } from '../types/state';
import { startDialogue } from './dialogue';

export function canSpeak(s: GameState, id: string) {
  const c = s.entities[id];
  return (
    s.party.members.includes(id) &&
    !!c &&
    !c.fled &&
    c.life.state === 'alive' &&
    c.hp.current > 0 &&
    !c.statuses.some((x) => x.statusId === 'unconscious')
  );
}

export function flag({ s, out }: TurnDraft, key: string, value: string | boolean) {
  s.flags[key] = value;
  emit(s, out, { t: 'flag', key, value });
}

export function queueAfterVictory(d: TurnDraft, encounter: string) {
  const { s, content } = d;
  const scenario = s.scenarioId && content.scenarios[s.scenarioId];
  if (
    !scenario ||
    scenario.mapId !== s.mapId ||
    s.pendingReaction ||
    s.combat?.encounterId !== encounter ||
    !scenario.encounters[encounter]?.afterVictory
  )
    return;
  flag(d, 'w3.afterVictory', encounter);
}

export function transition(d: Draft, encounter: string) {
  const { s, map, content } = d;
  if (s.mode !== 'exploration' || s.dialogue || s.combat || s.pendingReaction || Object.keys(s.paths ?? {}).length)
    reject('busy');
  const scenario = s.scenarioId ? content.scenarios[s.scenarioId] : undefined;
  const after = scenario?.encounters[encounter]?.afterVictory;
  if (
    !scenario ||
    scenario.mapId !== s.mapId ||
    map.def.id !== s.mapId ||
    !after ||
    !scenario.dialogues.includes(after.dialogue) ||
    !content.dialogues[after.dialogue]
  )
    reject('invalidTarget');
  if (after.camp && (s.flags[`w3.campClosed.${after.camp}`] || s.flags[`w3.campUsed.${after.camp}`]))
    reject('alreadyTriggered');
  return { scenario, after };
}

export function continueEncounter(d: Draft, cmd: Extract<Command, { t: 'continueEncounter' }>) {
  const { s } = d;
  const { scenario, after } = transition(d, cmd.encounter);
  if (!canSpeak(s, cmd.actor)) reject('noActor');
  const ready = s.flags['w3.campReady'];
  if (cmd.skipCamp) {
    const skip = `${after.dialogue}Skip`;
    if (
      !after.camp ||
      ready !== after.camp ||
      s.flags['w3.afterVictory'] ||
      !scenario.dialogues.includes(skip) ||
      !d.content.dialogues[skip]
    )
      reject('invalidTarget');
    flag(d, `w3.campClosed.${after.camp}`, true);
    flag(d, 'w3.campReady', false);
    return startDialogue(d, skip, cmd.actor);
  }
  if (ready || s.flags['w3.afterVictory'] !== cmd.encounter) reject('invalidTarget');
  flag(d, 'w3.afterVictory', false);
  if (after.camp) return flag(d, 'w3.campReady', after.camp);
  startDialogue(d, after.dialogue, cmd.actor);
}
