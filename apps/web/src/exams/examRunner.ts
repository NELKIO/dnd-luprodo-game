import { buildBattleScenario, createSession, evaluateAiReaction, type LiveGameSession } from '@luprodo/game';
import { applyCommand, flatDistance, type GameEvent, type GameState } from '@luprodo/rules';
import { examsLoc } from '../i18n/examsLoc';
import type { Lang } from '../url';
import type { LessonV1 } from './examCatalog';

/** Build the position before attaching the local player. Setup events never enter the graded log. */
export function prepareLesson(lesson: LessonV1) {
  const {
    state: initial,
    content,
    map,
  } = buildBattleScenario({
    arenaId: 'academyHall',
    mode: 'pve',
    preset: 'twilight',
    seed: lesson.seed,
    ...lesson.roster,
  });
  let state = initial;
  for (const cmd of lesson.setupCommands) {
    const result = applyCommand(state, cmd, content, map, {
      decideAiReaction: (s, p) => evaluateAiReaction(s, p, content, map),
    });
    if (!result.ok) throw Error(`exam.setup: ${cmd.t} ${result.reasons[0]?.code}`);
    state = result.state;
  }
  const hero = state.entities[lesson.startActor];
  if (
    !hero ||
    state.mode !== 'combat' ||
    state.scenarioId !== lesson.scenarioId ||
    state.combat?.turn.actorId !== lesson.startActor ||
    state.pendingReaction
  )
    throw Error('exam.stale');
  for (const goal of lesson.goals) {
    if ('target' in goal && state.entities[goal.target]?.life.state !== 'alive') throw Error('exam.target');
    if (goal.kind === 'heal' && state.entities.student?.hp.current === state.entities.student?.hp.max)
      throw Error('exam.wound');
    if (goal.kind === 'maintain' && hero.concentration?.actionId !== goal.action) throw Error('exam.concentration');
  }
  // Localised names on copies of the battle bundle, never the global content registry.
  for (const key of ['student', 'red1', 'red2'] as const) {
    const actor = state.entities[key];
    if (!actor || (key !== 'student' && lesson.id !== 'no-friendly-fire')) continue;
    actor.name = `exam.${key}`;
    for (const lang of ['ru', 'en'] as const) content.loc[lang][actor.name] = examsLoc(lang)[key];
  }
  return { saveState: state, content };
}

export type PreparedLesson = ReturnType<typeof prepareLesson>;

export function openExam(lesson: LessonV1, prepared = prepareLesson(lesson)) {
  return createSession({ ...prepared, localPlayerId: 'player', autoAi: lesson.bounds === 'nextTurn' });
}

export function assess(lesson: LessonV1, state: Readonly<GameState>, events: readonly GameEvent[], lang: Lang) {
  const t = examsLoc(lang);
  const hero = state.entities[lesson.startActor];
  const over = state.mode !== 'combat' || events.some((e) => e.t === 'combatEnded');
  const turnEnd = events.find((e) => e.t === 'turnEnded' && e.actor === lesson.startActor);
  const submitted = !!turnEnd;
  const done =
    !state.pendingReaction &&
    (over || (submitted && (lesson.bounds === 'endOfTurn' || state.combat?.turn.actorId === lesson.startActor)));
  const damage = (who: string) =>
    events.reduce((sum, e) => sum + (e.t === 'damage' && e.target === who ? e.amount : 0), 0);
  const checks = lesson.goals.map((goal) => {
    switch (goal.kind) {
      case 'damage': {
        const n = damage(goal.target);
        return { label: `${t[goal.target]}: ${n}/${goal.min}`, ok: n >= goal.min, reason: t.untouched(t[goal.target]) };
      }
      case 'protect': {
        const n = damage(goal.target);
        return { label: n ? t.hurt(n) : t.protect, ok: n === 0, reason: t.hurt(n), irreversible: true };
      }
      case 'heal': {
        const healed = events.some(
          (e) => e.t === 'healed' && e.target === goal.target && e.amount > 0 && (!turnEnd || e.seq < turnEnd.seq),
        );
        return { label: t.heal, ok: healed, reason: t.noHeal };
      }
      case 'circle':
        return {
          label: t.circle,
          ok: !!hero && flatDistance(hero.pos, goal.center) <= goal.radius,
          reason: t.missedCircle,
        };
      case 'avoidOA': {
        // In this solo ticket only the hero can move voluntarily before the boundary. Count uses, not hits or prompts.
        const used = events.some(
          (e) =>
            e.t === 'reactionUsed' &&
            e.reaction === 'opportunityAttack' &&
            lesson.roster.beta.some((slot) => slot.slotId === e.who),
        );
        return { label: t.avoidOA, ok: !used, reason: t.provoked, irreversible: true };
      }
      case 'maintain': {
        const broken = events.some(
          (e) => e.t === 'concentration' && e.who === lesson.startActor && e.op === 'end' && e.actionId === goal.action,
        );
        return {
          label: t.maintain,
          ok: !broken && hero?.concentration?.actionId === goal.action,
          reason: t.broken,
          irreversible: true,
        };
      }
    }
    throw Error('exam.unknownGoal');
  });
  const failed = checks.find((c) => !c.ok && c.irreversible) ?? checks.find((c) => !c.ok);
  return { checks, submitted, done, passed: done && !failed, reason: done ? failed?.reason : undefined };
}

export function resultOf(lesson: LessonV1, session: LiveGameSession, lang: Lang) {
  return assess(lesson, session.getState(), session.debug.events(), lang);
}
