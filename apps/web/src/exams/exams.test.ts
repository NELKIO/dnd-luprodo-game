import type { Command } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { examsLoc } from '../i18n/examsLoc';
import { SAVE_INDEX_KEY, saveKey } from '../saves';
import { type ExamId, type LessonV1, lessons } from './examCatalog';
import { openExam, prepareLesson, resultOf } from './examRunner';
import { EXAM_KEY, readProgress, recordPass } from './progress';

const failures: Record<ExamId, { cmd: Command; reason: string }> = {
  'no-friendly-fire': {
    cmd: { t: 'useAction', actor: 'hero', action: 'fireball', targets: { point: { x: 19.25, y: 0, z: 10.75 } } },
    reason: 'Ученик получил 28 урона',
  },
  'clean-escape': {
    cmd: { t: 'moveTo', actor: 'hero', dest: { x: 19.25, y: 0, z: 4.25 } },
    reason: 'Сработала атака по возможности',
  },
  'hold-the-weave': {
    cmd: { t: 'useAction', actor: 'hero', action: 'holdPerson', targets: { entities: ['red1'] } },
    reason: 'Исходная концентрация была прервана',
  },
};
const end: Command = { t: 'endTurn', actor: 'hero' };

async function run(lesson: LessonV1, commands: Command[]) {
  const session = openExam(lesson);
  try {
    const start = session.getState();
    expect(start.combat?.turn.actorId).toBe(lesson.startActor);
    expect(start.pendingReaction).toBeUndefined();
    expect(session.debug.events()).toHaveLength(0);
    expect(resultOf(lesson, session, 'ru').done).toBe(false);
    for (const cmd of commands) {
      if (cmd.t === 'useAction') {
        const slots = session.vm.hotbar('hero').tabs.flatMap((tab) => tab.slots);
        expect(
          slots.some((slot) => slot.id === cmd.action && slot.enabled),
          cmd.action,
        ).toBe(true);
      }
      const result = session.send(cmd);
      if (!result.ok) throw Error(JSON.stringify({ cmd, reasons: result.reasons }));
      while (session.getState().pendingReaction) {
        const prompt = session.getState().pendingReaction;
        if (!prompt) break;
        expect(resultOf(lesson, session, 'ru').done).toBe(false);
        expect(session.send({ t: 'reaction', promptId: prompt.id, accept: false }).ok).toBe(true);
      }
      if (cmd.t !== 'endTurn' || lesson.bounds === 'nextTurn') expect(resultOf(lesson, session, 'ru').done).toBe(false);
    }
    // Without a renderer, the real AI loop only awaits microtasks between commands.
    for (let n = 0; n < 64 && !resultOf(lesson, session, 'ru').done; n++) await session.presentation.idle();
    const verdict = resultOf(lesson, session, 'ru');
    expect(verdict.done).toBe(true);
    return { start, verdict, events: session.debug.events(), state: session.getState() };
  } finally {
    session.dispose();
  }
}

for (const lesson of lessons) {
  describe(lesson.id, () => {
    for (const [index, line] of lesson.solutionFixtures.entries()) {
      it(`accepts solution ${index + 1} and reproduces it with the original seed`, async () => {
        const proof = await run(lesson, line);
        expect(proof.verdict.passed).toBe(true);
        expect(proof.verdict.checks.every((check) => check.ok)).toBe(true);
        expect(proof.start.rng.seed).toBe(lesson.seed);
        expect(await run(lesson, line)).toEqual(proof);
        if (lesson.bounds === 'nextTurn') {
          expect(proof.events).toContainEqual(expect.objectContaining({ t: 'turnStarted', actor: 'hero' }));
          expect(proof.events).toContainEqual(expect.objectContaining({ t: 'actionDeclared', actor: 'red1' }));
          expect(proof.state.entities.hero?.concentration?.actionId).toBe('bless');
          if (index === 1)
            expect(proof.events.some((e) => e.t === 'roll' && e.roll.kind === 'concentration')).toBe(true);
        }
      });
    }
    it('explains the actual failure even if another condition also failed', async () => {
      const { cmd, reason } = failures[lesson.id];
      const proof = await run(lesson, [cmd, end]);
      expect(proof.verdict).toMatchObject({ passed: false, reason });
      if (lesson.id === 'clean-escape') {
        expect(proof.events.filter((e) => e.t === 'reactionUsed' && e.reaction === 'opportunityAttack')).toHaveLength(
          2,
        );
        expect(proof.verdict.checks[0]?.ok).toBe(true);
      }
    });
    it('restores the exact opening and clears all graded events without touching the seed', () => {
      const prepared = prepareLesson(lesson);
      const session = openExam(lesson, prepared);
      try {
        expect(session.send(failures[lesson.id].cmd).ok).toBe(true);
        expect(resultOf(lesson, session, 'ru').checks.some((c) => c.irreversible && !c.ok)).toBe(true);
        session.debug.load(prepared.saveState);
        expect(session.debug.events()).toEqual([]);
        expect(session.getState()).toEqual(prepared.saveState);
        expect(resultOf(lesson, session, 'en').checks.some((c) => c.irreversible && !c.ok)).toBe(false);
      } finally {
        session.dispose();
      }
    });
    it('upgrades a pass to an indelible gold seal, isolated from campaign slots', () => {
      const campaign = [
        [SAVE_INDEX_KEY, 'campaign index'],
        [saveKey('quick'), 'campaign slot'],
      ] as const;
      const data = new Map<string, string>(campaign);
      const storage = {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => data.set(key, value),
      };
      expect(recordPass(lesson, true, storage)).toBe(true);
      expect(readProgress(storage)[lesson.id]?.best).toBe('pass');
      recordPass(lesson, false, storage);
      recordPass(lesson, true, storage);
      expect(readProgress(storage)).toEqual({ [lesson.id]: { revision: lesson.revision, best: 'gold' } });
      expect(EXAM_KEY).toBe('luprodo:exams:v1');
      data.delete(EXAM_KEY);
      expect([...data]).toEqual(campaign);
      data.set(EXAM_KEY, JSON.stringify({ [lesson.id]: { revision: 0, best: 'gold' } }));
      expect(readProgress(storage)).toEqual({});
    });
  });
}

function ticket(id: ExamId) {
  const lesson = lessons.find((l) => l.id === id);
  if (!lesson) throw Error(id);
  return lesson;
}

it('counts damage fully absorbed by temporary HP, for enemies and the apprentice', () => {
  const lesson = ticket('no-friendly-fire');
  const prepared = prepareLesson(lesson);
  // Isolated guard case: the same Fireball roll, with absorption on every participant.
  for (const actor of Object.values(prepared.saveState.entities)) actor.hp.temp = 50;
  const session = openExam(lesson, prepared);
  try {
    expect(session.send(failures[lesson.id].cmd).ok).toBe(true);
    expect(session.send(end).ok).toBe(true);
    expect(session.debug.events()).toContainEqual(
      expect.objectContaining({ t: 'damage', target: 'student', amount: 28, hpLost: 0 }),
    );
    const result = resultOf(lesson, session, 'ru');
    expect(result.checks.map((c) => c.ok)).toEqual([true, true, false]);
    expect(result.reason).toBe(failures[lesson.id].reason);
  } finally {
    session.dispose();
  }
});

it('accepts a third, unlisted solution and never requires a specific action sequence', async () => {
  const proof = await run(ticket('hold-the-weave'), [
    { t: 'useAction', actor: 'hero', action: 'cureWounds', targets: { entities: ['student'] } },
    end,
  ]);
  expect(proof.verdict.passed).toBe(true);
});

it('detects an interrupted Bless even if the same spell is back up', async () => {
  const proof = await run(ticket('hold-the-weave'), [
    { t: 'useAction', actor: 'hero', action: 'bless', targets: { entities: ['hero', 'student'] } },
    end,
  ]);
  expect(proof.events).toContainEqual(expect.objectContaining({ t: 'concentration', op: 'start', actionId: 'bless' }));
  expect(proof.verdict.reason).toBe('Исходная концентрация была прервана');
});

it('fails even after a successful heal if an enemy breaks concentration', async () => {
  const proof = await run(ticket('hold-the-weave'), [
    { t: 'useAction', actor: 'hero', action: 'divineSpark', variant: 'heal', targets: { entities: ['student'] } },
    { t: 'moveTo', actor: 'hero', dest: { x: 18.25, y: 0.4, z: 12.25 } },
    { t: 'moveTo', actor: 'hero', dest: { x: 18.25, y: 0, z: 10.25 } },
    end,
  ]);
  expect(
    proof.events.some((e) => e.t === 'roll' && e.roll.kind === 'concentration' && e.roll.outcome === 'failure'),
  ).toBe(true);
  expect(proof.verdict.checks.map((c) => c.ok)).toEqual([true, false]);
  expect(proof.verdict.reason).toBe('Исходная концентрация была прервана');
});

it('rejects stale starts without forcing initiative', () => {
  const lesson = ticket('no-friendly-fire');
  expect(() => prepareLesson({ ...lesson, setupCommands: [] })).toThrow('exam.stale');
});

it('keeps all ticket text metric in both languages', () => {
  for (const lang of ['ru', 'en'] as const) expect(JSON.stringify(examsLoc(lang))).not.toMatch(/\bft\b|фт/i);
});
