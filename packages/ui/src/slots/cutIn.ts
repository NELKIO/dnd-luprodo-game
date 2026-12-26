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
export const CUTIN_TIMING = { enterMs: 130, holdMs: 420, exitMs: 150 } as const;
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

const SPELL_FIRE_RE = /fire|flame|burn|scorch|hellish|inferno|ember/i;
const SPELL_LIGHTNING_RE = /lightning|thunder|shatter|storm|bolt/i;
const SPELL_COLD_RE = /frost|cold|ice|freez|chill|agathys/i;
const SPELL_RADIANT_RE = /heal|cure|wound|bless|sacred|guiding|moonbeam|guardian|preserve|layonhands|radiant|smite/i;
const SPELL_SHADOW_RE = /hex|hunger|hadar|toll|blight|necrotic|curse|mockery|dark|shadow|fear/i;
const SPELL_CONTROL_RE = /hold|web|grease|entangle|hypnotic|faerie|sleep|fog|command|charm|slow|banish/i;
const SPELL_DEFENSE_RE = /shield|haste|misty|ward|mirror|blur|wildshape|barkskin|invis|armor|protect|sanctuary/i;
const SPELL_MARTIAL_RE = /smite|surge|rage|flurry|trip|strike|weapon|slash|cleave/i;

function spellShoutKey(actionId: string, def: ContentBundle['actions'][string]): string {
  const school = def.spell?.school;
  const heals = def.outcomes.always?.some((e) => e.e === 'heal') || def.outcomes.onHit?.some((e) => e.e === 'heal');
  if (SPELL_FIRE_RE.test(actionId)) return 'ui.cutin.shout.fire';
  if (SPELL_COLD_RE.test(actionId)) return 'ui.cutin.shout.cold';
  if (SPELL_RADIANT_RE.test(actionId) || heals) return 'ui.cutin.shout.radiant';
  if (SPELL_SHADOW_RE.test(actionId) || school === 'necromancy') return 'ui.cutin.shout.shadow';
  if (SPELL_LIGHTNING_RE.test(actionId) && !/guiding|fire/i.test(actionId)) return 'ui.cutin.shout.lightning';
  if (SPELL_CONTROL_RE.test(actionId) || school === 'enchantment' || school === 'illusion') {
    return 'ui.cutin.shout.control';
  }
  if (SPELL_DEFENSE_RE.test(actionId) || school === 'abjuration') return 'ui.cutin.shout.defense';
  if (SPELL_MARTIAL_RE.test(actionId) || def.tags.includes('weapon')) return 'ui.cutin.shout.martial';
  return DEFAULT_SHOUT.spell;
}

function reactionShoutKey(reactionId: string): string {
  if (/shield|ward|deflect|parry/i.test(reactionId)) return 'ui.cutin.shout.reactionDefense';
  if (/counterspell/i.test(reactionId)) return 'ui.cutin.shout.reactionCounter';
  if (/cuttingWords/i.test(reactionId)) return 'ui.cutin.shout.reactionMock';
  if (/hellish|rebuke/i.test(reactionId)) return 'ui.cutin.shout.fire';
  if (/opportunity|riposte|attack/i.test(reactionId)) return 'ui.cutin.shout.martial';
  return DEFAULT_SHOUT.reaction;
}

const text = (v: string | { text: string }): UiText => (typeof v === 'string' ? { key: v } : v);
const hasLoc = (content: ContentBundle, key: string) => !!(content.loc?.ru?.[key] || content.loc?.en?.[key]);

const actorFor = (kind: CutInKind, actorId: EntityId, state: Readonly<GameState>, opts: CutInOptions) => {
  const actor = state.entities[actorId];
  if (!actor) return undefined;
  const allowed = opts.factions?.[kind] ?? DEFAULT_FACTIONS[kind];
  return allowed.includes(actor.faction) ? actor : undefined;
};

interface Candidate {
  kind: CutInKind;
  actor: EntityId;
  seq: number;
  title?: UiText;
  badge?: UiText;
  shoutKey?: string;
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

/** Все кандидаты пакета в порядке событий (без отбора по приоритету). */
function candidates(
  events: readonly GameEvent[],
  state: Readonly<GameState>,
  content: ContentBundle,
  opts: CutInOptions,
): Candidate[] {
  const out: Candidate[] = [];
  const inCombat = state.mode === 'combat' || events.some((e) => e.t === 'combatEnded' || e.t === 'combatStarted');
  const critActors = new Set<EntityId>();
  for (const e of events) {
    if (e.t === 'roll' && e.roll.kind === 'attack' && e.roll.outcome === 'critSuccess') {
      if (actorFor('crit', e.roll.who, state, opts)) {
        critActors.add(e.roll.who);
        out.push({ kind: 'crit', actor: e.roll.who, seq: e.seq, badge: { key: 'ui.cutin.badge.crit' } });
      }
    } else if (e.t === 'damage' && e.crit && e.source && !critActors.has(e.source)) {
      out.push({ kind: 'crit', actor: e.source, seq: e.seq, badge: { key: 'ui.cutin.badge.crit' } });
    } else if (e.t === 'actionDeclared' && (e.slotLevel ?? 0) >= 1 && inCombat) {
      const def = content.actions[e.action];
      if (!def?.spell) continue;
      out.push({
        kind: 'spell',
        actor: e.actor,
        seq: e.seq,
        title: { key: def.name },
        badge: { key: 'ui.cutin.badge.spell', params: { level: e.slotLevel ?? 1 } },
        shoutKey: spellShoutKey(e.action, def),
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
        shoutKey: reactionShoutKey(e.reaction),
      });
    } else if (e.t === 'life' && (e.state === 'dead' || e.state === 'downed') && inCombat) {
      const victim = state.entities[e.who];
      if (victim?.faction !== 'hostile') continue;
      let blow: Extract<GameEvent, { t: 'damage' }> | undefined;
      for (const d of events) {
        if (d.t === 'damage' && d.target === e.who && d.seq <= e.seq && (!blow || d.seq >= blow.seq)) {
          blow = d;
        }
      }
      const killer = blow?.source;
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
  for (const c of candidates(events, state, content, opts)) {
    const priority = CUTIN_PRIORITY[c.kind];
    if (best && best.priority >= priority) continue;
    const actor = actorFor(c.kind, c.actor, state, opts);
    if (!actor) continue;
    const voice = voiceFor(c.kind, actor, content, opts.voices);
    const portrait = voice.portrait ?? actor.portrait;
    best = {
      id: `${c.kind}:${c.seq}`,
      kind: c.kind,
      actorId: c.actor,
      ...(portrait !== undefined ? { portrait } : {}),
      actorName: text(actor.name),
      title: voice.title ?? c.title ?? { key: `ui.cutin.${c.kind}` },
      shout: voice.shout ?? { key: c.shoutKey ?? DEFAULT_SHOUT[c.kind], params: { who: text(actor.name) } },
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
  private resetSeq = 0;
  private readonly listeners = new Set<() => void>();
  private readonly now: () => number;
  private readonly cooldownMs: number;
  private readonly maxQueue: number;

  constructor(opts: CutInDirectorOptions = {}) {
    this.now = opts.now ?? (() => Date.now());
    this.cooldownMs = opts.cooldownMs ?? CUTIN_COOLDOWN_MS;
    this.maxQueue = Math.max(0, opts.maxQueue ?? CUTIN_MAX_QUEUE);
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
    if (cur && (cur.id === item.id || this.queue.some((q) => q.id === item.id))) return false;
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
    if (this.maxQueue <= 0) return false;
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
   * Подписка на подачу событий сессии: заклинания и реакции показываются на старте пакета, а крит/добивание
   * в пакетах с `actionDeclared` придерживаются до момента попадания (`phase === 'impact'`, с фолбэком на `done`),
   * чтобы баннер не спойлерил исход до прилёта снаряда. Возвращает отписку.
   */
  bind(
    presentation: Pick<GameSession['presentation'], 'subscribe'>,
    extract: (events: readonly GameEvent[]) => readonly CutInItem[],
  ): () => void {
    let deferred: { item: CutInItem; seq: number; resetSeq: number } | null = null;
    const flushDeferred = () => {
      if (!deferred) return;
      const cur = deferred;
      deferred = null;
      if (cur.resetSeq !== this.resetSeq) return;
      this.offer(cur.item);
    };
    return presentation.subscribe((p) => {
      if (p.phase === 'start') {
        deferred = null;
        const [top] = extract(p.events);
        if (!top) return;
        const waitImpact =
          (top.kind === 'crit' || top.kind === 'finisher') && p.events.some((e) => e.t === 'actionDeclared');
        if (waitImpact) {
          const seq = Number(top.id.split(':').at(-1));
          deferred = { item: top, seq: Number.isFinite(seq) ? seq : -1, resetSeq: this.resetSeq };
        } else {
          this.offer(top);
        }
        return;
      }
      if (p.phase === 'impact' && deferred) {
        if (deferred.resetSeq !== this.resetSeq) {
          deferred = null;
          return;
        }
        const hitMatch =
          deferred.item.kind === 'crit'
            ? p.events.some((e) => e.seq === deferred?.seq || (e.t === 'damage' && e.crit))
            : p.events.some((e) => e.seq === deferred?.seq || e.t === 'life' || e.t === 'damage');
        if (hitMatch) flushDeferred();
        return;
      }
      if (p.phase === 'done') {
        flushDeferred();
      } else if (p.phase === 'timeout' || p.phase === 'skipped') {
        deferred = null;
      }
    });
  }

  /** Сбросить активную врезку, очередь, таймер и кулдаун (загрузка сохранения, прыжок, смена режима). */
  reset(): void {
    this.resetSeq++;
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    const hadState = this.current !== null || this.queue.length > 0;
    this.current = null;
    this.queue = [];
    this.lastStart = Number.NEGATIVE_INFINITY;
    if (hadState) this.emit();
  }

  /** Снять всё (размонтирование, `cutIns={false}`). */
  dispose(): void {
    this.reset();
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
