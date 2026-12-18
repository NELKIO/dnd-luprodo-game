/**
 * «Кость с историей» (Astra, черта 4): каждое число урона ведёт к броску `RollBreakdown.id`, который его вызвал.
 * В `CombatLogLineVM` у строки урона нет ссылки на бросок, поэтому связь восстанавливается по журналу: последний
 * бросок атаки по этой цели или спасбросок этой цели перед строкой урона.
 * (Пожелание к контракту: `CombatLogLineVM.rollId` у строк `damage`.)
 */
import type { CombatLogLineVM } from '@luprodo/game';
import type { GameEvent, RollBreakdown } from '../gameTypes';

function hitsTarget(roll: RollBreakdown, target: string | undefined): boolean {
  if (!target) return false;
  return (roll.kind === 'attack' && roll.against === target) || (roll.kind === 'save' && roll.who === target);
}

/** Строка урона → id броска. */
export function damageRollLinks(lines: readonly CombatLogLineVM[]): Map<string, string> {
  const out = new Map<string, string>();
  const recent: RollBreakdown[] = [];
  for (const l of lines) {
    if (l.roll && (l.roll.kind === 'attack' || l.roll.kind === 'save')) recent.push(l.roll);
    if (l.kind === 'turn' || l.kind === 'round') recent.length = 0;
    if (l.kind === 'damage') {
      for (let i = recent.length - 1; i >= 0; i--) {
        const r = recent[i];
        if (r && hitsTarget(r, l.target)) {
          out.set(l.id, r.id);
          break;
        }
      }
    }
  }
  return out;
}

/** Событие урона в пакете → бросок из того же пакета. */
export function damageRollInBatch(events: readonly GameEvent[], index: number): RollBreakdown | undefined {
  const e = events[index];
  if (!e || e.t !== 'damage') return undefined;
  for (let i = index - 1; i >= 0; i--) {
    const p = events[i];
    if (p?.t === 'roll' && hitsTarget(p.roll, e.target)) return p.roll;
  }
  return undefined;
}

/** Короткая подпись id броска для глаз игрока («roll-27-bwtrbg» → «27·bwt»). */
export function shortRollId(id: string): string {
  const m = /^roll-(\d+)-(\w{3})/.exec(id);
  return m ? `${m[1]}·${m[2]}` : id.slice(-6);
}
