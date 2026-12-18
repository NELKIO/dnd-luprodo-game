/**
 * Подача событий S5 (контракты §4, §5.4): пакет событий → анимации стенди и броски костей в лотке.
 *
 * - `moved` (подряд идущие — строй) → ждём прихода всех (подскок рисует кадр по живым позициям);
 * - `actionDeclared` → стенди наклоняется и «стукает» к цели;
 * - `roll` → d20 в лотке (две при помехе/преимуществе, отброшенная тускнеет; кости бонусов вроде 1d4 Bless —
 *   рядом); подряд идущие броски инициативы — одной горстью;
 * - `damage` → кости урона (d4–d12) по `parts[].rolls` цветом типа урона (повтор тех же костей в AoE не
 *   перебрасывается), затем тряска и вспышка цели;
 * - `healed` → зелёная вспышка; `life` → падение плашмя / подъём; флаг `spawned.<id>` → появление;
 * - `prop` → состояние пропа (створки, сундук, бочка); `hazard` → войлочная заплатка поверхности;
 * - `turnStarted` → камера к тому, чей ход.
 * Всё ускоряется пропуском: `skip()` (клик по лотку, `presentation.flush()`).
 */
import type { GameSession } from '@luprodo/game';
import type {
  DamageType,
  EntityId,
  GameEvent,
  HazardInstance,
  PropId,
  PropState,
  RollBreakdown,
  Vec3,
} from '@luprodo/rules';
import type * as THREE from 'three';
import { type DieKind, dieShape, parseDice } from './dice/polyhedra';
import { hashSeed } from './dice/sim';
import { DICE_SCHEMES, type DiceSchemeId, type DiceTrayView, type ThrowDie } from './dice/view';
import type { Standee } from './standees';

export interface PresentDeps {
  session: GameSession;
  standee(id: EntityId): Standee | undefined;
  tray: DiceTrayView;
  /** Строка результата у лотка (только числа и знаки; видны две последние), `null` — очистить. */
  showResult(text: string | null, tone: 'good' | 'bad' | 'neutral'): void;
  setProp(id: PropId, change: Partial<PropState>): void;
  hazard(op: 'created' | 'changed' | 'removed', h: HazardInstance): void;
  focus(id: EntityId): void;
  /** Мировая позиция камеры (падение «от камеры»). */
  cameraPos(): THREE.Vector3;
  followTurns: boolean;
}

const PHYSICAL: DamageType[] = ['slashing', 'piercing', 'bludgeoning'] as DamageType[];
export function schemeForDamage(type: DamageType): DiceSchemeId {
  if (PHYSICAL.includes(type)) return 'physical';
  return (type in DICE_SCHEMES ? type : 'physical') as DiceSchemeId;
}

/** Кости броска d20: все выпавшие d20 (оставленная отмечена) + кости бонусов (`1d4` Bless и т. п.). */
export function rollDice(roll: RollBreakdown, scheme: DiceSchemeId): ThrowDie[] {
  const out: ThrowDie[] = [];
  const keptIdx = roll.d20.indexOf(roll.kept);
  roll.d20.forEach((v, i) => {
    out.push({
      kind: 'd20',
      value: Math.min(20, Math.max(1, v)),
      scheme,
      ...(roll.d20.length > 1 ? { kept: i === keptIdx } : {}),
    });
  });
  for (const m of roll.mods) {
    const p = m.dice ? parseDice(m.dice.replace(/^[-+]/, '')) : null;
    const v = Math.abs(m.value);
    if (p && p.count === 1 && v >= 1 && v <= dieShape(p.kind).sides)
      out.push({ kind: p.kind, value: v, scheme: 'radiant' });
  }
  return out;
}

/** Кости урона по частям (кап — 14 костей за бросок). */
export function damageDice(parts: { dice: string; rolls: number[]; type: DamageType }[]): ThrowDie[] {
  const out: ThrowDie[] = [];
  for (const part of parts) {
    const p = parseDice(part.dice);
    if (!p) continue;
    const sides = dieShape(p.kind).sides;
    for (const r of part.rolls) {
      if (out.length >= 14) break;
      if (r >= 1 && r <= sides) out.push({ kind: p.kind as DieKind, value: r, scheme: schemeForDamage(part.type) });
    }
  }
  return out;
}

const sign = (n: number) => (n >= 0 ? `+ ${n}` : `− ${-n}`);

export function rollLabel(roll: RollBreakdown): { text: string; tone: 'good' | 'bad' | 'neutral' } {
  const mods = roll.total - roll.kept;
  let text = mods !== 0 ? `${roll.kept} ${sign(mods)} = ${roll.total}` : `${roll.total}`;
  if (roll.target) text += `  ${roll.total >= roll.target.value ? '≥' : '<'} ${roll.target.value}`;
  if (roll.outcome === 'critSuccess') text = `★ ${text}`;
  if (roll.outcome === 'critFailure') text = `✕ ${text}`;
  const ok = roll.outcome === 'success' || roll.outcome === 'critSuccess';
  return { text, tone: ok ? 'good' : 'bad' };
}

type Factions = Record<string, 'party' | 'hostile' | 'neutral'>;

export function createPresenter(d: PresentDeps) {
  let skipping = 0;
  const waiters = new Set<() => void>();
  /** Ждать `ms` (пропуск будит сразу). */
  const wait = (ms: number) =>
    new Promise<void>((resolve) => {
      if (skipping) return resolve();
      const done = () => {
        clearTimeout(timer);
        waiters.delete(done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      waiters.add(done);
    });
  const race = (p: Promise<unknown>, ms: number) => Promise.race([p.then(() => undefined), wait(ms)]);

  const factions = (): Factions => {
    const out: Factions = {};
    for (const [id, c] of Object.entries(d.session.getState().entities)) out[id] = c.faction;
    return out;
  };
  const posOf = (id: EntityId): Vec3 | undefined =>
    d.session.live.get(id)?.pos ?? d.session.getState().entities[id]?.pos;

  /** Бросок в лотке: ждём остановки, подпись результата, короткая пауза на прочтение. */
  async function throwDice(dice: ThrowDie[], seed: number, label: { text: string; tone: 'good' | 'bad' | 'neutral' }) {
    if (!dice.length) return;
    const p = d.tray.roll(dice, seed);
    if (skipping) d.tray.skip();
    await race(p, 3500);
    d.showResult(label.text, label.tone);
    await wait(420);
  }

  async function present(events: GameEvent[]): Promise<void> {
    const f = factions();
    if (events.some((e) => e.t === 'roll' || e.t === 'damage')) d.showResult(null, 'neutral');
    let lastDamage = '';
    let lastAttacker: EntityId | undefined;
    for (let i = 0; i < events.length; i++) {
      const e = events[i] as GameEvent;
      switch (e.t) {
        case 'moved': {
          const group: Promise<void>[] = [];
          let longest = 0;
          let j = i;
          while (j < events.length && (events[j] as GameEvent).t === 'moved') {
            const m = events[j] as Extract<GameEvent, { t: 'moved' }>;
            group.push(d.session.live.arrival(m.actor));
            let len = 0;
            for (let k = 1; k < m.path.length; k++) {
              const a = m.path[k - 1] as Vec3;
              const b = m.path[k] as Vec3;
              len += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
            }
            longest = Math.max(longest, len);
            j++;
          }
          i = j - 1;
          await race(Promise.all(group), (longest / d.session.live.speed) * 1000 + 600);
          break;
        }
        case 'actionDeclared': {
          lastDamage = '';
          lastAttacker = e.actor;
          const s = d.standee(e.actor);
          const tid = e.targets.entities?.[0];
          const tp = (tid ? posOf(tid) : undefined) ?? e.targets.point;
          if (s) await race(s.attack(tp ?? null), 700);
          break;
        }
        case 'roll': {
          const r = e.roll;
          if (r.kind === 'initiative') {
            // Подряд идущие броски инициативы — одной горстью.
            const dice: ThrowDie[] = [];
            let j = i;
            while (j < events.length) {
              const ev = events[j] as GameEvent;
              if (ev.t !== 'roll' || ev.roll.kind !== 'initiative') break;
              dice.push({ kind: 'd20', value: ev.roll.kept, scheme: f[ev.roll.who] ?? 'neutral' });
              j++;
            }
            i = j - 1;
            await throwDice(dice.slice(0, 12), hashSeed('init', e.seq), { text: '⚔', tone: 'neutral' });
            break;
          }
          await throwDice(rollDice(r, f[r.who] ?? 'neutral'), hashSeed(r.id, e.seq), rollLabel(r));
          break;
        }
        case 'damage': {
          const key = JSON.stringify(e.parts);
          if (key !== lastDamage) {
            lastDamage = key;
            const dice = damageDice(e.parts);
            const rolls = e.parts.flatMap((p) => p.rolls);
            const bonus = e.parts.reduce((s, p) => s + p.bonus, 0);
            const raw = rolls.reduce((a, b) => a + b, 0) + bonus;
            // Сумма костей; если ядро её изменило (половина при спасброске, сопротивление) — «→ итог».
            const total = raw === e.amount ? `${raw}` : `${raw} → ${e.amount}`;
            const text = `${rolls.join(' + ')}${bonus ? ` ${sign(bonus)}` : ''} = ${total}${e.crit ? ' ★' : ''}`;
            await throwDice(dice, hashSeed('dmg', e.seq, key), { text, tone: 'bad' });
          } else d.showResult(`= ${e.amount}`, 'bad');
          const s = d.standee(e.target);
          const atk = e.source ?? lastAttacker;
          const ap = atk ? posOf(atk) : undefined;
          if (atk) d.standee(atk)?.attack(posOf(e.target) ?? null);
          if (s) {
            void s.hit();
            if (ap) s.faceToward(ap);
          }
          await wait(320);
          break;
        }
        case 'healed': {
          d.standee(e.target)?.glow('#7fe08a');
          await wait(250);
          break;
        }
        case 'life': {
          const s = d.standee(e.who);
          if (!s) break;
          const tp = posOf(e.who);
          const ap = lastAttacker ? posOf(lastAttacker) : undefined;
          let away: THREE.Vector3 | undefined;
          if (tp && ap && (ap.x !== tp.x || ap.z !== tp.z)) {
            away = d
              .cameraPos()
              .clone()
              .set(tp.x - ap.x, 0, tp.z - ap.z);
          } else if (tp) {
            const c = d.cameraPos();
            away = c.clone().set(tp.x - c.x, 0, tp.z - c.z);
          }
          await race(s.setLife(e.state, !!skipping, away), 900);
          break;
        }
        case 'flag': {
          if (e.value && e.key.startsWith('spawned.')) {
            const s = d.standee(e.key.slice(8));
            if (s) await race(s.spawn(), 700);
          }
          break;
        }
        case 'prop':
          d.setProp(e.prop, e.change);
          if (e.fx) await wait(200);
          break;
        case 'hazard':
          d.hazard(e.op, e.hazard);
          break;
        case 'turnStarted':
          if (d.followTurns) d.focus(e.actor);
          break;
        default:
          break;
      }
    }
  }

  return {
    present,
    /** Пропуск: кости ложатся сразу, ожидания будятся, стенди доигрывают мгновенно. */
    skip() {
      skipping++;
      d.tray.skip();
      for (const w of [...waiters]) w();
      queueMicrotask(() => {
        skipping = Math.max(0, skipping - 1);
      });
    },
  };
}
