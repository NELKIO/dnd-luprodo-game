import { activeStatusIds } from '../conditions/predicates';
import { emit } from '../events/emit';
import { collectModifiers } from '../modifiers/collect';
import { runEffects } from '../pipeline/run';
import { checkRolled } from '../pipeline/saves';
import type { Session } from '../pipeline/session';
import { templateOf } from '../queries/creature';
import { d20Test } from '../rolls/d20';
import { creatureDistance } from '../spatial/footprint';
import { removeStatusInstance } from '../statuses/apply';
import type { GameEvent } from '../types/events';
import type { Creature, GameState } from '../types/state';
import { suppressed } from './antimagic';

// A banished actor would normally be skipped by beginTurn. Resolve its only
// available action first, so success still allows movement and a bonus action.
export function attemptMazeExit(draft: GameState, session: Session, c: Creature, out: GameEvent[]) {
  const maze = c.statuses.find((s) => s.statusId === 'maze' && !suppressed(draft, c, s, session.content));
  if (!maze || c.life.state !== 'alive' || activeStatusIds(c, session.content, draft).has('incapacitated')) return;
  const turn = draft.combat?.turn;
  if (turn?.actorId === c.id) turn.actionUsed++;
  if (!c.templateId.toLowerCase().includes('minotaur')) {
    const event = { action: 'maze' };
    const roll = d20Test(
      draft,
      { kind: 'check', who: c.id, ability: 'int', target: { kind: 'DC', value: 20 }, event },
      session.content,
    );
    emit(draft, out, { t: 'roll', roll });
    checkRolled(draft, session, c.id, event, out);
    if (roll.outcome !== 'success' && roll.outcome !== 'critSuccess') return;
  }
  removeStatusInstance(draft, c.id, maze.id, session.content, out);
}

export function holyRebuke(draft: GameState, session: Session, attacker: Creature, target: Creature, out: GameEvent[]) {
  const type = templateOf(attacker, session.content)?.creatureType;
  if (type !== 'undead' && type !== 'fiend') return;
  const source = collectModifiers(draft, target.id, session.content).find((m) => m.source.auraId === 'holyAura')?.source
    .entity;
  if (!source) return;
  runEffects(
    draft,
    session,
    [
      {
        e: 'save',
        who: 'target',
        ability: 'con',
        dc: { spellSave: 'self' },
        onFail: [
          { e: 'applyStatus', status: 'blinded', duration: { until: 'endOfTurn', whose: 'target', which: 'next' } },
        ],
      },
    ],
    { roles: { self: source, source, target: attacker.id }, event: { action: 'holyAura' } },
    out,
  );
}

export function deathThroes(draft: GameState, session: Session, boss: Creature, out: GameEvent[]) {
  for (const c of Object.values(draft.entities)) {
    if (c.id === boss.id || c.fled || c.life.state === 'dead' || creatureDistance(c, boss) > 9 + 1e-6) continue;
    const amount = { dice: '20d6' };
    runEffects(
      draft,
      session,
      [
        {
          e: 'save',
          who: 'target',
          ability: 'dex',
          dc: 20,
          onFail: [{ e: 'damage', type: 'fire', amount }],
          onSuccess: [{ e: 'damage', type: 'fire', amount: { half: amount } }],
        },
      ],
      { roles: { self: boss.id, source: boss.id, target: c.id } },
      out,
    );
  }
}
