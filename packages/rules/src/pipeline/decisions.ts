/** A choice uses the replay cursor, not the character's Reaction. */
import { isTimeStoppedForOther } from '../combat/timeStop';
import { evaluateCondition } from '../conditions/evaluate';
import { activeStatusIds, relationOf } from '../conditions/predicates';
import { emit } from '../events/emit';
import { featuresOf } from '../queries/creature';
import { rollDie } from '../rng/dice';
import type { ContentBundle } from '../types/content';
import type { GameEvent } from '../types/events';
import type { Creature, GameState, ReactionPrompt } from '../types/state';
import { addUsage, spend, usageOf } from './economy';
import { ask, type Session } from './session';
import { lineOfSightFn } from './targets';
export function chooseFeature(
  draft: GameState,
  session: Session,
  c: Creature,
  out: GameEvent[],
  prompt: Pick<ReactionPrompt, 'window' | 'trigger' | 'reaction'>,
  options: string[],
  auto = options[0],
): string | undefined {
  if (isTimeStoppedForOther(draft, c.id)) return;
  const policy = c.reactionPolicy[prompt.reaction] ?? 'ask';
  if (!options.length || policy === 'off') return;
  if (policy === 'auto' || c.controller === 'ai') return auto;
  const d = ask(draft, session, { ...prompt, who: c.id, options }, out);
  return d.accept ? (d.option ?? options[0]) : undefined;
}

export function sees(draft: GameState, session: Session, c: Creature, target: Creature): boolean {
  if (c === target) return true;
  const los = lineOfSightFn(draft, session.map);
  return evaluateCondition(
    { p: 'canSee', who: 'self', target: 'target' },
    {
      state: draft,
      content: session.content,
      roles: { self: c.id, target: target.id },
      ...(los ? { lineOfSight: los } : {}),
    },
    'fast',
  ).ok;
}

/** Creation, level-up and migration of a save without faces must not refill spent dice. */
export function preparePortent(s: GameState, c: Creature, content: ContentBundle, rest = false): void {
  if (!featuresOf(c, content).includes('portent')) return;
  const max = (c.classes.find((cl) => cl.classId === 'wizard')?.level ?? 0) >= 14 ? 3 : 2;
  c.resources.portentDice ??= { current: max, max };
  const pool = c.resources.portentDice;
  if (rest || !c.portentDice) c.portentDice = [];
  const dice = c.portentDice;
  const count = rest ? max : Math.min(max, pool.current);
  while (dice.length < count) dice.push(rollDie(s.rng, 20));
  pool.max = max;
  pool.current = dice.length;
}

export function beforeRoll(
  s: GameState,
  session: Session,
  out: GameEvent[],
  who: string,
  kind: NonNullable<ReactionPrompt['trigger']['rollKind']>,
  action?: string,
  against?: string,
): number | undefined {
  const roller = s.entities[who];
  if (!roller) return;
  const order = new Set([...(s.combat?.order.map((o) => o.entityId) ?? []), ...Object.keys(s.entities).sort()]);
  for (const id of order) {
    const c = s.entities[id];
    if (!c || c.fled || c.life.state !== 'alive' || c.reactionPolicy.portent === 'off' || usageOf(c, 'turn', 'portent'))
      continue;
    if (
      !c.portentDice &&
      (c.resources.portentDice || c.features.includes('portent') || c.classes.some((cl) => cl.subclassId === 'diviner'))
    )
      preparePortent(s, c, session.content);
    const dice = c.portentDice;
    if (
      !dice?.length ||
      !c.resources.portentDice?.current ||
      activeStatusIds(c, session.content, s).has('incapacitated') ||
      !sees(s, session, c, roller)
    )
      continue;
    const enemy = relationOf(c, roller) === 'enemy';
    const best = enemy ? Math.min(...dice) : Math.max(...dice);
    if (c.controller === 'ai' && (enemy ? best > 6 : best < 15)) continue;
    const face = chooseFeature(
      s,
      session,
      c,
      out,
      {
        reaction: 'portent',
        window: 'beforeRoll',
        trigger: { actor: who, target: against, action, rollKind: kind },
      },
      [...new Set(dice.map(String))],
      String(best),
    );
    if (!face) continue;
    const i = dice.indexOf(Number(face));
    if (i < 0) continue;
    dice.splice(i, 1);
    spend(s, id, 'portentDice', 1, undefined, out);
    if (s.combat || kind === 'initiative') addUsage(c, 'turn', 'portent');
    emit(s, out, { t: 'reactionUsed', who: id, reaction: 'portent' });
    return Number(face);
  }
  return;
}
