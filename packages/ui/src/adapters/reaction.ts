/**
 * UX-5 «Реакция с объяснением» (Astra, отбор B1): что изменит реакция — «КД 13 → 18 · ячейка I 4 → 3» — и чем
 * кончится атака. В `ViewModels` нет `reactionPrompt()`, поэтому модель окна собирается здесь из
 * `state.pendingReaction`, данных контента и `vm.portrait/resources` (только чтение).
 * Пожелание к контракту: `vm.reactionPrompt(): ReactionPromptVM | null` в `@luprodo/game` (тот же расчёт, что и ядро).
 */
import type { GameSession, TooltipRef, UiText } from '@luprodo/game';
import type { EntityId, ReactionPolicy } from '../gameTypes';
import { roman } from '../i18n/useT';

export interface ReactionPromptVM {
  promptId: string;
  who: EntityId;
  whoName: UiText;
  portrait?: string | undefined;
  reaction: string;
  name: UiText;
  icon: string;
  tooltip: TooltipRef;
  trigger: UiText | null;
  /** Изменения: «КД 13 → 18», «ячейка I 4 → 3», «реакция 1 → 0». */
  changes: UiText[];
  /** Исход атаки, если реакцию применить (только когда его можно вывести из открытых данных). */
  outcome?: 'miss' | 'hit';
  options: { id: string; label: UiText; changes: UiText[] }[];
  policy: ReactionPolicy;
  /** «Авто, если спасёт» доступно, когда реакция полезна только при смене исхода. */
  canAuto: boolean;
}

const nameOf = (n: string | { text: string } | undefined): UiText =>
  n === undefined ? { text: '?' } : typeof n === 'string' ? { key: n } : n;

const kebab = (id: string) => id.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

export function reactionPromptVM(session: GameSession): ReactionPromptVM | null {
  const state = session.getState();
  const p = state.pendingReaction;
  if (!p) return null;
  const def = session.content.reactions[p.reaction];
  const who = session.vm.portrait(p.who);
  const res = session.vm.resources(p.who);
  if (!def || !who) return null;

  // Прибавка к КД от статуса, который накладывает реакция (Shield: +5), или сдвиг броска (Parry: −2).
  let acAdd = 0;
  let rollAdd = 0;
  for (const e of def.do) {
    if (e.e === 'applyStatus') {
      const st = session.content.statuses[e.status];
      for (const m of st?.modifiers ?? []) if (m.m === 'ac' && typeof m.add === 'number') acAdd += m.add;
    }
    if (e.e === 'adjustRoll' && typeof e.add === 'number') rollAdd += e.add;
  }

  const roll = p.trigger.roll;
  const attacker = p.trigger.actor ? state.entities[p.trigger.actor] : undefined;
  const target = p.trigger.target ? state.entities[p.trigger.target] : undefined;
  const trigger: UiText | null =
    roll?.kind === 'attack' && attacker
      ? {
          key: 'ui.reaction.trigger.attack',
          params: {
            who: nameOf(attacker.name),
            target: target ? nameOf(target.name) : who.name,
            total: roll.total,
            ac: roll.target?.value ?? who.ac,
          },
        }
      : attacker && p.trigger.action
        ? {
            key: 'ui.reaction.trigger.generic',
            params: { who: nameOf(attacker.name), action: nameOf(session.content.actions[p.trigger.action]?.name) },
          }
        : null;

  const base: UiText[] = [];
  if (acAdd !== 0) base.push({ key: 'ui.reaction.change.ac', params: { from: who.ac, to: who.ac + acAdd } });

  const costChanges = (slotLevel: number | undefined): UiText[] => {
    const out: UiText[] = [];
    for (const c of def.cost) {
      if (c.res === 'reaction') {
        out.push({
          key: 'ui.reaction.change.reaction',
          params: { from: res.reaction.left, to: res.reaction.left - c.amount },
        });
      } else if (c.res === 'spellSlot') {
        const lv = typeof c.level === 'number' ? c.level : slotLevel;
        const slot = res.spellSlots.find((s) => s.level === lv) ?? res.spellSlots.find((s) => s.current > 0);
        if (slot)
          out.push({
            key: 'ui.reaction.change.slot',
            params: { level: roman(slot.level), from: slot.current, to: slot.current - c.amount },
          });
      } else {
        const pool = res.pools.find((x) => x.id === c.res);
        if (pool)
          out.push({
            key: 'ui.reaction.change.resource',
            params: { name: pool.name, from: pool.current, to: pool.current - c.amount },
          });
      }
    }
    return out;
  };

  const options = (p.options ?? []).map((o) => {
    const lv = Number(o);
    return {
      id: o,
      label: Number.isFinite(lv) ? { text: roman(lv) } : { text: o },
      changes: costChanges(Number.isFinite(lv) ? lv : undefined),
    };
  });
  const firstLevel = options[0] ? Number(options[0].id) : undefined;
  const changes = [...base, ...costChanges(Number.isFinite(firstLevel) ? firstLevel : undefined)];

  let outcome: ReactionPromptVM['outcome'];
  if (roll?.kind === 'attack' && roll.target?.kind === 'AC' && (acAdd !== 0 || rollAdd !== 0)) {
    const crit = roll.outcome === 'critSuccess';
    outcome = !crit && roll.total + rollAdd < roll.target.value + acAdd ? 'miss' : 'hit';
  }

  const creature = state.entities[p.who];
  return {
    promptId: p.id,
    who: p.who,
    whoName: who.name,
    portrait: who.portrait,
    reaction: p.reaction,
    name: { key: def.name },
    icon: kebab(p.reaction === 'shield' ? 'shieldSpell' : p.reaction),
    tooltip: { kind: 'reaction', id: p.reaction, actor: p.who },
    trigger,
    changes,
    ...(outcome ? { outcome } : {}),
    options,
    policy: creature?.reactionPolicy[p.reaction] ?? def.prompt,
    canAuto: def.usefulness === 'changesOutcome',
  };
}
