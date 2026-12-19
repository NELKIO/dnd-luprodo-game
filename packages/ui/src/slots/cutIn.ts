/**
 * Аниме-врезки (cut-in) в бою (решение D18: Persona × Fire Emblem): чистая логика без React.
 *
 * - `extractCutIns` — какие врезки заслуживает пакет событий (крит, мощное заклинание, реакция, добивание) и
 *   какая из них главная. Строки — только i18n-ключи (`ui.cutin.*`); личные реплики героев — данные:
 *   реестр `CutInVoiceRegistry` (по `templateId` / `modelKey`) или ключи контента `cutin.<templateId>.<kind>`.
 * - `CutInDirector` — анти-спам и короткая очередь: показ, перебивание, кулдаун, автоскрытие по таймеру.
 */
import type { GameSession, UiText } from '@luprodo/game';
import type { ContentBundle, EntityId, GameEvent, GameState } from '../gameTypes';

export type CutInKind = 'crit' | 'spell' | 'reaction' | 'finisher';
export type CutInAccent = 'crimson' | 'azure' | 'gold' | 'violet';
type Faction = GameState['entities'][string]['faction'];

export interface CutInItem {
  /** `<kind>:<seq события>` — уникален в пределах сессии. */
  id: string;
  kind: CutInKind;
  actorId: EntityId;
  /** Ключ портрета (`Creature.portrait`); нет — монограмма. */
  portrait?: string;
  actorName: UiText;
  title: UiText;
  shout?: UiText;
  /** Подпись над заголовком: «Заклинание · 2-й круг», «Реакция». */
  badge?: UiText;
  accent: CutInAccent;
  durationMs: number;
  priority: number;
}

/** Переопределение врезки для героя: реплика, заголовок, портрет, акцент. */
export interface CutInVoice {
  shout?: UiText;
  title?: UiText;
  portrait?: string;
  accent?: CutInAccent;
}
/** Голоса героя по видам врезок; `any` — для всех видов, где нет своего. */
export type CutInVoiceSet = Partial<Record<CutInKind | 'any', CutInVoice>>;

/**
 * Реестр личных реплик (Этап 3: коронные фразы девяти компаньонов). Поиск: `byTemplate[templateId]` →
 * `byModelKey[modelKey]` → ключ контента `cutin.<templateId>.<kind>` / `cutin.<templateId>.any` → реплика по умолчанию.
 */
export interface CutInVoiceRegistry {
  byTemplate?: Readonly<Record<string, CutInVoiceSet>>;
  byModelKey?: Readonly<Record<string, CutInVoiceSet>>;
}

export interface CutInOptions {
  voices?: CutInVoiceRegistry;
  /** Чьи моменты достойны врезки (по стороне исполнителя). */
  factions?: Partial<Record<CutInKind, readonly Faction[]>>;
}

export const CUTIN_PRIORITY: Readonly<Record<CutInKind, number>> = { crit: 100, reaction: 90, spell: 80, finisher: 60 };
export const CUTIN_ACCENT: Readonly<Record<CutInKind, CutInAccent>> = {
  crit: 'crimson',
  spell: 'azure',
  reaction: 'gold',
  finisher: 'violet',
};
/** Тайминг врезки: въезд, удержание, исчезновение (CSS-анимация растягивается на `durationMs`). */
export const CUTIN_TIMING = { enterMs: 160, holdMs: 650, exitMs: 180 } as const;
export const CUTIN_DURATION_MS = CUTIN_TIMING.enterMs + CUTIN_TIMING.holdMs + CUTIN_TIMING.exitMs;
/** Кулдаун для «низких» врезок (`spell`, `finisher`) с начала предыдущей врезки. */
export const CUTIN_COOLDOWN_MS = 1400;
export const CUTIN_MAX_QUEUE = 2;
/** Эти виды могут перебить врезку ниже приоритетом или встать в очередь. */
const URGENT: ReadonlySet<CutInKind> = new Set(['crit', 'reaction']);

const DEFAULT_FACTIONS: Readonly<Record<CutInKind, readonly Faction[]>> = {
  crit: ['party', 'hostile'],
  reaction: ['party', 'hostile'],
  spell: ['party'],
  finisher: ['party'],
};

/** Реплики по умолчанию — ключи кита. */
const DEFAULT_SHOUT: Readonly<Record<CutInKind, string>> = {
  crit: 'ui.cutin.shout.crit',
  spell: 'ui.cutin.spell',
  reaction: 'ui.cutin.reaction',
  finisher: 'ui.cutin.shout.finisher',
};

const text = (v: string | { text: string }): UiText => (typeof v === 'string' ? { key: v } : v);
const hasLoc = (content: ContentBundle, key: string) => !!(content.loc?.ru?.[key] ?? content.loc?.en?.[key]);

interface Candidate {
  kind: CutInKind;
  actor: EntityId;
  seq: number;
  title?: UiText;
  badge?: UiText;
}

function voiceFor(
  kind: CutInKind,
  creature: { templateId: string; modelKey: string },
  content: ContentBundle,
  voices: CutInVoiceRegistry | undefined,
): CutInVoice {
  const sets = [voices?.byTemplate?.[creature.templateId], voices?.byModelKey?.[creature.modelKey]];
  for (const set of sets) {
    const v = set?.[kind] ?? set?.any;
    if (v) return v;
  }
  for (const key of [`cutin.${creature.templateId}.${kind}`, `cutin.${creature.templateId}.any`])
    if (hasLoc(content, key)) return { shout: { key } };
  return {};
}

/** Все кандидаты пакета в порядке событий (без отбора). */
function candidates(events: readonly GameEvent[], state: Readonly<GameState>, content: ContentBundle): Candidate[] {
  const out: Candidate[] = [];
  const inCombat = state.mode === 'combat' || events.some((e) => e.t === 'combatEnded' || e.t === 'combatStarted');
  let critFromRoll = false;
  for (const e of events) {
    if (e.t === 'roll' && e.roll.kind === 'attack' && e.roll.outcome === 'critSuccess') {
      critFromRoll = true;
      out.push({ kind: 'crit', actor: e.roll.who, seq: e.seq, badge: { key: 'ui.cutin.badge.crit' } });
    } else if (e.t === 'damage' && e.crit && e.source && !critFromRoll) {
      out.push({ kind: 'crit', actor: e.source, seq: e.seq, badge: { key: 'ui.cutin.badge.crit' } });
    } else if (e.t === 'actionDeclared' && (e.slotLevel ?? 0) >= 1) {
      const def = content.actions[e.action];
      if (!def) continue;
      out.push({
        kind: 'spell',
        actor: e.actor,
        seq: e.seq,
        title: { key: def.name },
        badge: { key: 'ui.cutin.badge.spell', params: { level: e.slotLevel ?? 1 } },
      });
    } else if (e.t === 'reactionUsed') {
      const def = content.reactions[e.reaction];
      if (!def) continue;
      out.push({
        kind: 'reaction',
        actor: e.who,
        seq: e.seq,
        title: { key: 'ui.cutin.reactionTitle', params: { reaction: { key: def.name } } },
        badge: { key: 'ui.cutin.badge.reaction' },
      });
    } else if (e.t === 'life' && e.state === 'dead' && inCombat) {
      const victim = state.entities[e.who];
      if (victim?.faction !== 'hostile') continue;
      const blow = [...events]
        .reverse()
        .find((d) => d.t === 'damage' && d.target === e.who && d.source && d.seq <= e.seq);
      const killer = blow?.t === 'damage' ? blow.source : undefined;
      if (!killer) continue;
      out.push({
        kind: 'finisher',
        actor: killer,
        seq: e.seq,
        badge: { key: 'ui.cutin.badge.finisher', params: { target: text(victim.name) } },
      });
    }
  }
  return out;
}

/**
 * Врезки пакета событий: не больше одной — самая приоритетная (`crit > reaction > spell > finisher`); при равном
 * приоритете — более ранняя. Пустой массив — пакет без ярких моментов.
 */
export function extractCutIns(
  events: readonly GameEvent[],
  state: Readonly<GameState>,
  content: ContentBundle,
  opts: CutInOptions = {},
): CutInItem[] {
  let best: CutInItem | undefined;
  for (const c of candidates(events, state, content)) {
    const priority = CUTIN_PRIORITY[c.kind];
    if (best && best.priority >= priority) continue;
    const actor = state.entities[c.actor];
    if (!actor) continue;
    const allowed = opts.factions?.[c.kind] ?? DEFAULT_FACTIONS[c.kind];
    if (!allowed.includes(actor.faction)) continue;
    const voice = voiceFor(c.kind, actor, content, opts.voices);
    const portrait = voice.portrait ?? actor.portrait;
    best = {
      id: `${c.kind}:${c.seq}`,
      kind: c.kind,
      actorId: c.actor,
      ...(portrait !== undefined ? { portrait } : {}),
      actorName: text(actor.name),
      title: voice.title ?? c.title ?? { key: `ui.cutin.${c.kind}` },
      shout: voice.shout ?? { key: DEFAULT_SHOUT[c.kind], params: { who: text(actor.name) } },
      ...(c.badge ? { badge: c.badge } : {}),
      accent: voice.accent ?? CUTIN_ACCENT[c.kind],
      durationMs: CUTIN_DURATION_MS,
      priority,
    };
  }
  return best ? [best] : [];
}

// ─── Режиссёр: показ, очередь, кулдаун ──────────────────────────────────────

export interface CutInDirectorOptions {
  now?: () => number;
  cooldownMs?: number;
  maxQueue?: number;
}

type Timer = ReturnType<typeof setTimeout>;

/**
 * Состояние показа врезок (внешнее хранилище для `useSyncExternalStore`).
 * - Ничего не показано: врезка стартует сразу; `spell`/`finisher` — только если с начала прошлой врезки прошло
 *   `cooldownMs`.
 * - Идёт врезка: `crit`/`reaction` выше приоритетом перебивают её, иначе встают в очередь (до `maxQueue`, слабейшая
 *   вытесняется); `spell`/`finisher` отбрасываются.
 */
export class CutInDirector {
  private current: CutInItem | null = null;
  private queue: CutInItem[] = [];
  private timer: Timer | undefined;
  private lastStart = Number.NEGATIVE_INFINITY;
  private readonly listeners = new Set<() => void>();
  private readonly now: () => number;
  private readonly cooldownMs: number;
  private readonly maxQueue: number;

  constructor(opts: CutInDirectorOptions = {}) {
    this.now = opts.now ?? (() => Date.now());
    this.cooldownMs = opts.cooldownMs ?? CUTIN_COOLDOWN_MS;
    this.maxQueue = opts.maxQueue ?? CUTIN_MAX_QUEUE;
  }

  readonly get = (): CutInItem | null => this.current;
  readonly pending = (): readonly CutInItem[] => this.queue;

  readonly subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  /** Предложить врезку; `true` — показана сразу или поставлена в очередь. */
  offer(item: CutInItem): boolean {
    const cur = this.current;
    if (!cur) {
      if (!URGENT.has(item.kind) && this.now() - this.lastStart < this.cooldownMs) return false;
      this.show(item);
      return true;
    }
    if (!URGENT.has(item.kind)) return false;
    if (item.priority > cur.priority) {
      this.show(item);
      return true;
    }
    if (this.queue.length < this.maxQueue) {
      this.queue.push(item);
    } else {
      const weakest = this.queue.reduce((w, x) => (x.priority < w.priority ? x : w));
      if (weakest.priority >= item.priority) return false;
      this.queue.splice(this.queue.indexOf(weakest), 1);
      this.queue.push(item);
    }
    this.queue.sort((a, b) => b.priority - a.priority);
    return true;
  }

  /**
   * Подписка на подачу событий сессии: на старте каждого пакета (`phase === 'start'`, синхронно с анимацией)
   * предлагает его главную врезку. Возвращает отписку.
   */
  bind(
    presentation: Pick<GameSession['presentation'], 'subscribe'>,
    extract: (events: readonly GameEvent[]) => readonly CutInItem[],
  ): () => void {
    return presentation.subscribe((p) => {
      if (p.phase !== 'start') return;
      const [top] = extract(p.events);
      if (top) this.offer(top);
    });
  }

  /** Снять всё (размонтирование, `cutIns={false}`). */
  dispose(): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    this.queue = [];
    if (this.current) {
      this.current = null;
      this.emit();
    }
  }

  private show(item: CutInItem): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.current = item;
    this.lastStart = this.now();
    this.timer = setTimeout(() => this.next(), item.durationMs);
    this.emit();
  }

  private next(): void {
    this.timer = undefined;
    const nxt = this.queue.shift();
    if (nxt) this.show(nxt);
    else {
      this.current = null;
      this.emit();
    }
  }

  private emit(): void {
    for (const fn of [...this.listeners]) fn();
  }
}
