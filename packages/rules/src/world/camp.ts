import { type Draft, reject, scenarioOf } from '../context';
import { startDialogue } from '../story/dialogue';
import { canSpeak, flag, transition } from '../story/echoFlow';
import type { Command } from '../types/commands';
import { rest } from './progression';

export function campRest(d: Draft, cmd: Extract<Command, { t: 'rest' }>) {
  const { s } = d;
  const camp = cmd.campId;
  if (!camp || cmd.kind !== 'short' || s.flags['w3.campReady'] !== camp || s.flags['w3.afterVictory'])
    reject('invalidTarget');
  const entry = Object.entries(scenarioOf(d)?.encounters ?? {}).find(([, e]) => e.afterVictory?.camp === camp);
  if (!entry) reject('invalidTarget');
  const { after } = transition(d, entry[0]);
  const actor = [s.party.leader, ...s.party.members].find((id) => canSpeak(s, id));
  if (!actor) reject('noActor');
  rest(d, 'short');
  flag(d, `w3.campUsed.${camp}`, true);
  flag(d, `w3.campClosed.${camp}`, true);
  flag(d, 'w3.campReady', false);
  startDialogue(d, after.dialogue, actor);
}
