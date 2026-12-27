/**
 * `removeStatus`: снятие экземпляров статуса или группы (`count` — сколько, по умолчанию все).
 * Для `dispelMagic` учитывает `spellLevel` / `slotLevel` на статусе: заклинания круга `<= slotLevel` снимаются
 * автоматически, более высокие требуют проверки заклинательной характеристики со Сл `10 + spellLevel`.
 */

import { suppressed } from '../../combat/antimagic';
import { emit } from '../../events/emit';
import { creaturePb, spellcastingAbility } from '../../queries/creature';
import { d20Test } from '../../rolls/d20';
import { removeStatuses, removeStatusInstance } from '../../statuses/apply';
import type { ContentBundle, Effect } from '../../types/content';
import type { GameEvent } from '../../types/events';
import type { GameState } from '../../types/state';
import { type EffectContext, subjectOf } from '../context';

export function removeStatusEffect(
  draft: GameState,
  effect: Extract<Effect, { e: 'removeStatus' }>,
  ctx: EffectContext,
  content: ContentBundle,
  out: GameEvent[],
): void {
  const owner = subjectOf(ctx, effect.from, 'target');
  const source = effect.source ? subjectOf(ctx, effect.source, 'self') : undefined;
  if (ctx.event?.action === 'escapeRestraint') {
    const c = draft.entities[owner];
    const inst = c?.statuses.find((s) => s.statusId === 'restrained' && !suppressed(draft, c, s, content));
    if (inst) removeStatusInstance(draft, owner, inst.id, content, out, ctx.hooks?.session, 'escaped');
    return;
  }
  if (ctx.event?.action === 'dispelMagic') {
    const c = draft.entities[owner];
    if (!c) return;
    const casterId = ctx.roles.caster ?? ctx.roles.self ?? ctx.roles.source;
    const caster = casterId !== undefined ? draft.entities[casterId] : undefined;
    const dispelLevel = ctx.slotLevel ?? 3;
    const spellAbility = caster ? (spellcastingAbility(caster, content) ?? 'int') : 'int';
    const match = effect.status;
    const hits = c.statuses.filter((s) => {
      if (s.params?.instantaneous || (source !== undefined && s.sourceId !== source)) return false;
      if (typeof match === 'string') return s.statusId === match;
      const groups = content.statuses[s.statusId]?.groups ?? [];
      return (
        groups.includes(match.group) ||
        (match.group === 'magical' &&
          (typeof s.params?.spellLevel === 'number' || typeof s.params?.slotLevel === 'number'))
      );
    });
    for (const s of hits.slice(0, effect.count ?? hits.length)) {
      const targetLevel =
        typeof s.params?.spellLevel === 'number'
          ? s.params.spellLevel
          : typeof s.params?.slotLevel === 'number'
            ? s.params.slotLevel
            : 0;
      if (targetLevel <= dispelLevel || !caster) {
        removeStatusInstance(draft, owner, s.id, content, out, ctx.hooks?.session, 'dispelled');
      } else {
        const roll = d20Test(
          draft,
          {
            kind: 'check',
            who: caster.id,
            ability: spellAbility,
            target: { kind: 'DC', value: 10 + targetLevel },
            ...(caster.features.includes('spellBreaker')
              ? {
                  mods: [
                    {
                      label: content.features.spellBreaker?.name ?? 'spellBreaker',
                      value: creaturePb(caster, content),
                    },
                  ],
                }
              : {}),
          },
          content,
          ctx.hooks?.session,
          out,
        );
        emit(draft, out, { t: 'roll', roll });
        if (roll.outcome === 'success' || roll.outcome === 'critSuccess') {
          removeStatusInstance(draft, owner, s.id, content, out, ctx.hooks?.session, 'dispelled');
        }
      }
    }
    return;
  }
  removeStatuses(draft, owner, effect.status, content, out, effect.count, source);
}
