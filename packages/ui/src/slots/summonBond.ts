import type { GameSession, UiText } from '@luprodo/game';
import type { Translate } from '../i18n/useT';

export function summonBond(session: GameSession, id: string) {
  const { entities } = session.getState();
  const summon = entities[id]?.summon;
  if (!summon) return;
  const owner = entities[summon.ownerId];
  if (!owner) return;
  const name: UiText = typeof owner.name === 'string' ? { key: owner.name } : { text: owner.name.text };
  return { ownerId: owner.id, name, concentration: !!summon.concentrationOf, until: summon.expiresAtRound };
}

export function bondLabel(t: Translate, bond: ReturnType<typeof summonBond>) {
  if (!bond) return '';
  return [
    t('ui.initiative.owner', { who: bond.name }),
    bond.concentration && t('ui.initiative.concentration'),
    bond.until !== undefined && t('ui.initiative.until', { n: bond.until }),
  ]
    .filter(Boolean)
    .join(' · ');
}
