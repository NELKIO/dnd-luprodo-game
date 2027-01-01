import type { Condition, DialogueDef, DialogueNode, DialogueOption, StoryEffect } from '@luprodo/rules';
import { ORIGINAL } from '../../src/pack';
import type ru from './echo.ru.json';

const friends = ['riya', 'leon', 'selena'] as const;
const speaker = { riya: 'teamA_2', leon: 'teamA_3', selena: 'teamA_4' };
type Text = keyof typeof ru extends infer K ? (K extends `story.echo.${infer T}` ? T : never) : never;
const key = (id: Text) => `story.echo.${id}`;
const graph = (id: string, nodes: DialogueDef['nodes']): DialogueDef => ({
  ...ORIGINAL,
  pack: 'campaign-stage0',
  id,
  start: 'start',
  nodes,
});
const line = (text: Text, next: string, who = 'narrator'): DialogueNode => ({
  kind: 'line',
  speaker: who,
  text: key(text),
  next,
});
const option = (id: string, text: Text, next: string, condition?: Condition): DialogueOption => ({
  id,
  text: key(text),
  next,
  ...(condition ? { if: condition } : {}),
});
const choice = (text: Text, ...options: DialogueOption[]): DialogueNode => ({
  kind: 'choice',
  speaker: 'narrator',
  text: key(text),
  options,
});
const has = (flag: string): Condition => ({ p: 'flagEquals', flag: `w3.${flag}`, value: true });
const set = (flag: string): StoryEffect => ({ e: 'setFlag', flag: `w3.${flag}`, value: true });
const effect = (flag: string, next: string): DialogueNode => ({ kind: 'effect', effects: [set(flag)], next });
const check = (dc: number, onSuccess: string, onFail: string): DialogueNode => ({
  kind: 'check',
  who: 'bestParty',
  ability: 'int',
  skill: 'arcana',
  dc,
  onSuccess,
  onFail,
});
const win = (flag: string): DialogueNode => ({
  kind: 'end',
  effects: [set(flag), { e: 'endScene', outcome: 'victory' }],
});
const fight = (encounter: string, spawn?: string): DialogueNode => ({
  kind: 'end',
  effects: spawn
    ? [
        { e: 'spawn', entity: spawn },
        { e: 'startCombat', encounter },
      ]
    : [{ e: 'startCombat', encounter }],
});

function opening() {
  const nodes: DialogueDef['nodes'] = {
    start: line('mail', 'shavings'),
    shavings: line('shavings', 'post', 'teamA_1'),
    post: line('post', 'choose', 'teamA_2'),
    choose: choice('assign', ...friends.map((f) => option(f, `assign.${f}`, f)), option('alone', 'alone', 'mist')),
    mist: line('mist', 'fight'),
    fight: fight('inkWatch'),
  };
  for (const f of friends) {
    nodes[f] = line(`promise.${f}`, `trust.${f}`, speaker[f]);
    nodes[`trust.${f}`] = effect(`heldLine.${f}`, 'mist');
  }
  return graph('echoMail', nodes);
}

function camp(id: 'archive' | 'forge', dialogue: string, encounter: string) {
  const nodes: DialogueDef['nodes'] = {
    start: choice(
      `${id}.fire`,
      ...friends.map((f) => option(f, `talk.${f}`, f, { not: has(`heard.${f}`) })),
      option('quiet', 'quiet', 'quiet'),
    ),
    quiet: line(`${id}.quiet`, 'rise'),
    rise: line(`${id}.rise`, 'fight'),
    fight: fight(encounter, 'teamB_1'),
  };
  for (const f of friends) {
    nodes[f] = line(`${id}.${f}`, `heard.${f}`, speaker[f]);
    nodes[`heard.${f}`] = effect(`heard.${f}`, 'rise');
  }
  return [
    graph(dialogue, nodes),
    graph(`${dialogue}Skip`, { start: line(`${id}.rise`, 'fight'), fight: fight(encounter, 'teamB_1') }),
  ];
}
const lens = has('savedLens');
const decoded = has('decoded');
const names: Condition = { any: [has('savedLedger'), decoded] };
function finale() {
  const nodes: DialogueDef['nodes'] = {
    start: line('stamp', 'choice'),
    choice: choice(
      'clamp',
      option('table', 'release', 'table'),
      ...friends.map((f) => option(f, `help.${f}`, f, { all: [names, has(`heldLine.${f}`), has(`heard.${f}`)] })),
      option('copy14', 'copy14', 'test14', decoded),
      option('copy16', 'copy16', 'test16', { all: [has('savedLedger'), { not: decoded }] }),
      option('door', 'giveKey', 'door', { all: [lens, decoded] }),
    ),
    test14: check(14, 'writing', 'ash'),
    test16: check(16, 'writing', 'ash'),
    ash: line('ash', 'table'),
  };
  for (const f of friends) {
    nodes[f] = line(`answer.${f}`, `kept.${f}`, speaker[f]);
    nodes[`kept.${f}`] = effect(`kept.${f}`, 'writing');
  }
  for (const ending of ['table', 'writing', 'door'] as const) {
    nodes[ending] = line(ending, `${ending}.gate`);
    nodes[`${ending}.gate`] = line('gate', `${ending}.riya`);
    nodes[`${ending}.riya`] = line('letHim', `${ending}.last`, speaker.riya);
    nodes[`${ending}.last`] = line('last', `${ending}.end`);
    nodes[`${ending}.end`] = win(`ending.${ending}`);
  }
  return graph('echoStamp', nodes);
}
export const ECHO_DIALOGUES: DialogueDef[] = [
  opening(),
  ...camp('archive', 'echoArchiveCamp', 'boiler'),
  graph('echoCopper', {
    start: line('copper', 'salvage'),
    salvage: choice('salvage', option('ledger', 'saveLedger', 'ledger'), option('lens', 'saveLens', 'lens')),
    ledger: line('ledger', 'listEnd'),
    lens: line('lens', 'lensEnd'),
    listEnd: win('savedLedger'),
    lensEnd: win('savedLens'),
  }),
  graph('echoSky', {
    start: line('bridge', 'read'),
    read: choice('rods', option('lens', 'useLens', 'hint', lens), option('cross', 'cross', 'giant')),
    hint: line('hint', 'giant', 'teamA_4'),
    giant: line('giant', 'fight'),
    fight: fight('meridian'),
  }),
  graph('echoRelay', {
    start: line('relay', 'cipher'),
    cipher: choice(
      'cipher',
      option('read13', 'read13', 'test13', lens),
      option('read15', 'read15', 'test15', { not: lens }),
      option('trail', 'trail', 'trail'),
    ),
    test13: check(13, 'decode', 'fail'),
    test15: check(15, 'decode', 'fail'),
    decode: effect('decoded', 'name'),
    name: line('name', 'end'),
    fail: line('smudge', 'trail'),
    trail: line('trailSign', 'end'),
    end: win('relayRead'),
  }),
  graph('echoPetals', {
    start: line('petals', 'smith'),
    smith: choice('smith', option('name', 'call', 'iron', decoded), option('ask', 'ask', 'question', { not: decoded })),
    question: line('question', 'iron'),
    iron: line('iron', 'fight'),
    fight: fight('anvil'),
  }),
  ...camp('forge', 'echoForgeCamp', 'imprint'),
  finale(),
];
