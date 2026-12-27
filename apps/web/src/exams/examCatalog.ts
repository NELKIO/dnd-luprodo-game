import type { BattleConfig, CombatantSlot } from '@luprodo/game';
import type { Command, TargetSpec, Vec3 } from '@luprodo/rules';

export type ExamId = 'no-friendly-fire' | 'clean-escape' | 'hold-the-weave';
export type Goal =
  | { kind: 'damage'; target: 'red1' | 'red2'; min: number }
  | { kind: 'protect' | 'heal'; target: 'student' }
  | { kind: 'circle'; center: Vec3; radius: number }
  | { kind: 'avoidOA' }
  | { kind: 'maintain'; action: 'bless' };

export interface LessonV1 {
  id: ExamId;
  revision: number;
  scenarioId: string;
  seed: string;
  roster: Pick<BattleConfig, 'alpha' | 'beta'>;
  setupCommands: Command[];
  startActor: 'hero';
  bounds: 'endOfTurn' | 'nextTurn';
  goals: Goal[];
  hints: readonly ['rule', 'position'];
  solutionFixtures: [Command[], Command[]];
}

const slot = (slotId: string, templateId: string, team: CombatantSlot['team'] = 'beta'): CombatantSlot => ({
  slotId,
  team,
  controller: slotId === 'hero' ? 'player' : 'ai',
  source: { kind: 'template', templateId },
});
const student = slot('student', 'kairen', 'alpha');
const end = (actor = 'hero'): Command => ({ t: 'endTurn', actor });
const action = (action: string, targets: TargetSpec = {}, actor = 'hero'): Command => ({
  t: 'useAction',
  actor,
  action,
  targets,
});
const move = (actor: string, x: number, z: number, y = 0): Command => ({ t: 'moveTo', actor, dest: { x, y, z } });
const advance = (actor: string, x: number, z: number) => [action('dash', {}, actor), move(actor, x, z), end(actor)];
const center = { x: 19.25, y: 0, z: 4.25 };
const common = {
  revision: 1,
  scenarioId: 'battle-sim:academyHall',
  startActor: 'hero',
  hints: ['rule', 'position'],
} as const;

// Turn order is part of each ticket: no replacing the rolled initiative or editing combatants.
export const lessons: LessonV1[] = [
  {
    ...common,
    id: 'no-friendly-fire',
    seed: 'no-friendly-fire',
    bounds: 'endOfTurn',
    roster: {
      alpha: [slot('hero', 'eclipseArchmage', 'alpha'), student],
      beta: [slot('red1', 'banditBruiser'), slot('red2', 'banditCaptain')],
    },
    setupCommands: [
      ...advance('red2', 20.75, 11.25),
      ...advance('red1', 17.75, 11.25),
      end(),
      move('student', 19.25, 8.25),
      end('student'),
      end('red2'),
      end('red1'),
    ],
    goals: [
      { kind: 'damage', target: 'red1', min: 1 },
      { kind: 'damage', target: 'red2', min: 1 },
      { kind: 'protect', target: 'student' },
    ],
    solutionFixtures: [
      [action('magicMissile', { entities: ['red1', 'red2', 'red1'] }), end()],
      [action('fireball', { point: { x: 19.25, y: 0.75, z: 16.25 } }), end()],
    ],
  },
  {
    ...common,
    id: 'clean-escape',
    seed: 'clean-escape',
    bounds: 'endOfTurn',
    roster: { alpha: [slot('hero', 'pim', 'alpha')], beta: [slot('red1', 'royalGuard'), slot('red2', 'royalGuard')] },
    setupCommands: [
      move('hero', 19.25, 10.75),
      end(),
      ...advance('red2', 21.25, 10.75),
      ...advance('red1', 17.25, 10.75),
    ],
    goals: [{ kind: 'circle', center, radius: 1.5 }, { kind: 'avoidOA' }],
    solutionFixtures: [
      [action('disengage'), { t: 'moveTo', actor: 'hero', dest: center }, end()],
      [action('mistyStep', { point: center }), end()],
    ],
  },
  {
    ...common,
    id: 'hold-the-weave',
    seed: 'hold-the-weave',
    bounds: 'nextTurn',
    roster: { alpha: [slot('hero', 'tamir', 'alpha'), student], beta: [slot('red1', 'battleMage')] },
    setupCommands: [
      action('magicMissile', { entities: ['student', 'student', 'student'] }, 'red1'),
      end('red1'),
      // The arena's wide formation must not put the apprentice beyond touch range in this lesson.
      move('hero', 16.75, 5.75),
      action('bless', { entities: ['hero', 'student'] }),
      end(),
      end('student'),
      action('dash', {}, 'red1'),
      move('red1', 18.25, 13.75, 0.4),
      end('red1'),
    ],
    goals: [
      { kind: 'heal', target: 'student' },
      { kind: 'maintain', action: 'bless' },
    ],
    solutionFixtures: [
      [action('healingWord', { entities: ['student'] }), action('dodge'), end()],
      [
        { t: 'useAction', actor: 'hero', action: 'divineSpark', variant: 'heal', targets: { entities: ['student'] } },
        end(),
      ],
    ],
  },
];
