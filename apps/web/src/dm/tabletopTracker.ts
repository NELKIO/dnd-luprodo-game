import { concentrationDc } from '@luprodo/rules';
import type { Badge, Participant } from './dmTypes';

export function rollMonsterInitiative(rows: readonly Participant[], d20 = () => Math.floor(Math.random() * 20) + 1) {
  return rows.map((p) => (p.monster ? { ...p, initiative: d20() + (p.dexMod ?? 0) } : p));
}

export const concentrationDC = concentrationDc;
export const canConcentrate = (p: Participant) =>
  p.hp > 0 &&
  !p.visibleBadges.some((id) => ['incapacitated', 'stunned', 'unconscious', 'petrified', 'paralyzed'].includes(id));

/** Damage is the full hit, including damage absorbed by temporary HP. Healing never consumes them. */
export function changeHp(p: Participant, delta: number): Participant {
  if (!Number.isSafeInteger(delta) || !delta) return p;
  if (delta > 0) return { ...p, hp: Math.min(p.maxHp, p.hp + delta) };
  const damage = -delta;
  const temp = p.tempHp ?? 0;
  const hp = Math.max(0, p.hp - Math.max(0, damage - temp));
  const concentrating = !!p.concentrating && hp > 0;
  return {
    ...p,
    hp,
    tempHp: Math.max(0, temp - damage),
    concentrating,
    saves: concentrating ? [...(p.saves ?? []), concentrationDC(damage)] : [],
  };
}

function enforceConcentration(p: Participant): Participant {
  return canConcentrate(p) ? p : { ...p, concentrating: false, saves: [] };
}

export function toggleCondition(p: Participant, id: Badge, duration: number): Participant {
  const remove = p.visibleBadges.includes(id);
  const expires = { ...p.expires };
  delete expires[id];
  if (!remove && duration > 0) expires[id] = (p.turns ?? 0) + duration;
  const visibleBadges = remove ? p.visibleBadges.filter((badge) => badge !== id) : [...p.visibleBadges, id];
  return enforceConcentration({ ...p, expires, visibleBadges });
}

// Count only this combatant's completed turns. Keeping the expiry also makes Previous reversible.
export function tickConditions(p: Participant, dir: 1 | -1): Participant {
  if (!p.expires) return p;
  const turns = (p.turns ?? 0) + dir;
  const visibleBadges = p.visibleBadges.filter((id) => (p.expires?.[id] ?? Infinity) > turns);
  if (dir < 0) {
    for (const id of Object.keys(p.expires) as Badge[]) {
      if (p.expires[id] === turns + 1 && !visibleBadges.includes(id)) visibleBadges.push(id);
    }
  }
  return enforceConcentration({ ...p, turns, visibleBadges });
}
