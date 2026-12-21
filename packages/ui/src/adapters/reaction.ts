/**
 * UX-5 «Реакция с объяснением» (Astra, отбор B1): что изменит реакция — «КД 13 → 18 · ячейка I 4 → 3»,
 * превью урона/эффекта боевых реакций (Адское возмездие, Ответный удар и т. п.) и исход атаки.
 */
import type { GameSession, TooltipRef, UiText } from '@luprodo/game';
import type { DamageType, EntityId, ReactionPolicy } from '../gameTypes';
import { roman } from '../i18n/useT';

export interface ReactionEffectPreview {
  text: UiText;
  damageType?: DamageType;
}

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
  /** Превью боевого эффекта (урон, спасбросок, контратака) для наступательных реакций. */
  effect?: ReactionEffectPreview;
  /** Изменения: «КД 13 → 18», «ячейка I 4 → 3», «реакция 1 → 0». */
  changes: UiText[];
  /** Исход атаки, если реакцию применить (только когда его можно вывести из открытых данных). */
  outcome?: 'miss' | 'hit';
  options: { id: string; label: UiText; changes: UiText[]; effect?: ReactionEffectPreview }[];
  policy: ReactionPolicy;
  /** «Авто, если спасёт» доступно, когда реакция полезна только при смене исхода. */
  canAuto: boolean;
}

const nameOf = (n: string | { text: string } | undefined): UiText =>
  n === undefined ? { text: '?' } : typeof n === 'string' ? { key: n } : n;

const kebab = (id: string) => id.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

function parseSlotLevel(optionId: string): number | undefined {
  const m = /^(?:slot:)?(\d+)$/.exec(optionId);
  if (!m) return undefined;
  const lv = Number(m[1]);
  return Number.isFinite(lv) && lv > 0 ? lv : undefined;
}

function lookupScaleTable(content: GameSession['content'], tableId: string, at: number): string | undefined {
  const table = content.scaleTables?.[tableId];
  if (!table || !Array.isArray(table.points)) return undefined;
  let bestAt = -Infinity;
  let value: number | string | undefined;
  for (const p of table.points) {
    if (p.at <= at && p.at >= bestAt) {
      bestAt = p.at;
      value = p.value;
    }
  }
  return value === undefined ? undefined : String(value);
}

function extractDiceExpr(expr: unknown, content: GameSession['content'], slotLevel: number): string | undefined {
  if (!expr || typeof expr !== 'object') return undefined;
  const o = expr as Record<string, unknown>;
  if (typeof o.dice === 'string') return o.dice;
  if (typeof o.half === 'object' && o.half !== null) return extractDiceExpr(o.half, content, slotLevel);
  if (typeof o.table === 'string') {
    if (o.by === undefined || o.by === 'slotLevel') return lookupScaleTable(content, o.table, slotLevel);
    return undefined;
  }
  return undefined;
}

function isNegativeExpr(expr: unknown): boolean {
  if (typeof expr === 'number') return expr < 0;
  if (!expr || typeof expr !== 'object') return false;
  const o = expr as Record<string, unknown>;
  if ('neg' in o) return !isNegativeExpr(o.neg);
  if (Array.isArray(o.mul)) {
    let neg = false;
    for (const part of o.mul) {
      if (isNegativeExpr(part)) neg = !neg;
    }
    return neg;
  }
  return false;
}

function extractResourceDie(expr: unknown, res: ReturnType<GameSession['vm']['resources']>): string | undefined {
  if (!expr || typeof expr !== 'object') return undefined;
  const o = expr as Record<string, unknown>;
  if (typeof o.resourceDie === 'string') {
    return res.pools.find((p) => p.id === o.resourceDie)?.die ?? res.pools.find((p) => p.die)?.die;
  }
  if (typeof o.die === 'string') return o.die;
  if ('neg' in o) return extractResourceDie(o.neg, res);
  if (Array.isArray(o.mul)) {
    for (const part of o.mul) {
      const found = extractResourceDie(part, res);
      if (found) return found;
    }
  }
  if (Array.isArray(o.add)) {
    for (const part of o.add) {
      const found = extractResourceDie(part, res);
      if (found) return found;
    }
  }
  return undefined;
}

function extractEffectPreview(
  session: GameSession,
  whoId: EntityId,
  def: GameSession['content']['reactions'][string],
  res: ReturnType<GameSession['vm']['resources']>,
  slotLevel = def.minSlotLevel ?? 1,
): ReactionEffectPreview | undefined {
  const sheet = session.vm.characterSheet(whoId);
  for (const e of def.do) {
    if (e.e === 'save') {
      const dmgNode = e.onFail?.find((x) => x.e === 'damage');
      if (dmgNode && dmgNode.e === 'damage') {
        const dice = extractDiceExpr(dmgNode.amount, session.content, slotLevel);
        if (dice) {
          const half = !!e.onSuccess?.some((x) => x.e === 'damage');
          const dc = typeof e.dc === 'number' ? e.dc : sheet?.spellcasting?.saveDc;
          const ability: UiText = { key: `rules.ability.${e.ability}` };
          const dmgType = dmgNode.type === 'weapon' ? undefined : dmgNode.type;
          const type: UiText | undefined = dmgType ? { key: `rules.glossary.damage.${dmgType}.name` } : undefined;
          const baseKey =
            dc !== undefined
              ? half
                ? 'ui.reaction.effect.saveDamageHalf'
                : 'ui.reaction.effect.saveDamage'
              : half
                ? 'ui.reaction.effect.saveDamageHalfNoDc'
                : 'ui.reaction.effect.saveDamageNoDc';
          const key = type ? baseKey : `${baseKey}Untyped`;
          return {
            text: {
              key,
              params: { dice, ability, ...(type ? { type } : {}), ...(dc !== undefined ? { dc } : {}) },
            },
            ...(dmgType ? { damageType: dmgType } : {}),
          };
        }
      }
    }
    if (e.e === 'attack') {
      const extraRaw = 'extraDamage' in e ? e.extraDamage : undefined;
      const extraDie =
        extraRaw && typeof extraRaw === 'object' && ('die' in extraRaw || 'resourceDie' in extraRaw)
          ? (extractResourceDie(extraRaw, res) ?? res.pools.find((p) => p.die)?.die ?? '1d8')
          : extractDiceExpr(extraRaw, session.content, slotLevel);
      return {
        text: extraDie
          ? { key: 'ui.reaction.effect.counterAttackBonus', params: { extra: extraDie } }
          : { key: 'ui.reaction.effect.counterAttack' },
      };
    }
    if (e.e === 'adjustRoll') {
      const add = e.add;
      if (typeof add === 'number') {
        const delta = add >= 0 ? `+${add}` : `−${Math.abs(add)}`;
        return { text: { key: 'ui.reaction.effect.adjustRoll', params: { delta } } };
      }
      const neg = isNegativeExpr(add);
      const die =
        extractResourceDie(add, res) ??
        extractDiceExpr(add, session.content, slotLevel) ??
        res.pools.find((p) => p.die)?.die ??
        '1d8';
      const delta = `${neg ? '−' : '+'}${die}`;
      return { text: { key: 'ui.reaction.effect.adjustRoll', params: { delta } } };
    }
  }
  return undefined;
}

export function reactionPromptVM(
  session: GameSession,
  opts?: { vm?: GameSession['vm']; localPlayerId?: string },
): ReactionPromptVM | null {
  const state = session.getState();
  const p = state.pendingReaction;
  if (!p) return null;
  const creature = state.entities[p.who];
  if (!creature || creature.controller === 'ai') return null;
  if (opts?.localPlayerId !== undefined && creature.controller !== opts.localPlayerId) return null;
  const vms = opts?.vm ?? session.vm;
  if (opts?.localPlayerId === undefined && state.mode === 'combat' && !vms.hotbar(p.who).endTurn.visible) {
    return null;
  }
  const def = session.content.reactions[p.reaction];
  const who = vms.portrait(p.who);
  const res = vms.resources(p.who);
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

  const optionLevels = (p.options ?? []).map(parseSlotLevel).filter((lv): lv is number => lv !== undefined);
  const defaultSlotLevel = optionLevels.length > 0 ? Math.min(...optionLevels) : (def.minSlotLevel ?? 1);
  const options = (p.options ?? []).map((o) => {
    const lv = parseSlotLevel(o);
    const optEffect = lv !== undefined ? extractEffectPreview(session, p.who, def, res, lv) : undefined;
    return {
      id: o,
      label: lv !== undefined ? { text: roman(lv) } : { text: o },
      changes: costChanges(lv),
      ...(optEffect ? { effect: optEffect } : {}),
    };
  });
  const firstLevel = options[0] ? parseSlotLevel(options[0].id) : undefined;
  const changes = [...base, ...costChanges(firstLevel ?? defaultSlotLevel)];
  const effect = extractEffectPreview(session, p.who, def, res, defaultSlotLevel);

  let outcome: ReactionPromptVM['outcome'];
  if (roll?.kind === 'attack' && roll.target?.kind === 'AC' && (acAdd !== 0 || rollAdd !== 0)) {
    const crit = roll.outcome === 'critSuccess';
    outcome = !crit && roll.total + rollAdd < roll.target.value + acAdd ? 'miss' : 'hit';
  }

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
    ...(effect ? { effect } : {}),
    changes,
    ...(outcome ? { outcome } : {}),
    options,
    policy: creature?.reactionPolicy[p.reaction] ?? def.prompt,
    canAuto: def.usefulness === 'changesOutcome',
  };
}
