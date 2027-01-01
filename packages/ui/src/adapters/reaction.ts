/**
 * UX-5 «Реакция с объяснением» (Astra, отбор B1): что изменит реакция — «КД 13 → 18 · ячейка I 4 → 3»,
 * превью урона/эффекта боевых реакций (Адское возмездие, Ответный удар и т. п.) и исход атаки.
 */
import type { GameSession, TooltipRef, UiText } from '@luprodo/game';
import type { DamageType, EntityId, GameState, ReactionPolicy } from '../gameTypes';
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
  optionHeading?: UiText;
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

const choiceHeadings: Record<string, string> = {
  openHandTechnique: 'ui.reaction.technique',
  cunningStrike: 'ui.reaction.effect',
  boonOfFate: 'ui.reaction.modifier',
  deflectRedirect: 'ui.reaction.target',
  energyRedirection: 'ui.reaction.damageTarget',
};

function choiceLabel(
  reaction: string,
  id: string,
  index: number,
  state: Readonly<GameState>,
  content: GameSession['content'],
): UiText {
  const fallback = { key: 'ui.reaction.option', params: { n: index + 1 } };
  const localized = (key?: string) => (key && (content.loc.ru[key] || content.loc.en[key]) ? { key } : undefined);
  const targetName = (target: string) => {
    const name = state.entities[target]?.name;
    return (typeof name === 'string' ? localized(name) : name) ?? fallback;
  };
  switch (reaction) {
    case 'openHandTechnique':
      if (['addle', 'push', 'topple'].includes(id)) return { key: `ui.reaction.option.${id}` };
      break;
    case 'boonOfFate':
      if (id === 'add' || id === 'subtract') return { key: `ui.reaction.option.${id}` };
      break;
    case 'cunningStrike':
      return localized(content.actions[id]?.name) ?? fallback;
    case 'deflectRedirect':
      return targetName(id);
    case 'energyRedirection': {
      // Only the first colon separates damage type from the (possibly namespaced) entity ID.
      const split = id.indexOf(':');
      if (split < 1) return fallback;
      const type = localized(`rules.glossary.damage.${id.slice(0, split)}.name`);
      if (!type) return fallback;
      return { key: 'ui.reaction.option.damageTarget', params: { type, target: targetName(id.slice(split + 1)) } };
    }
  }
  return fallback;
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

function resolveTableValue(
  content: GameSession['content'],
  state: Readonly<GameState>,
  whoId: EntityId,
  tableId: string,
  by: unknown,
  slotLevel: number,
): string | undefined {
  if (by === undefined || by === 'slotLevel') {
    return lookupScaleTable(content, tableId, slotLevel);
  }
  const ent = state.entities[whoId];
  if (!ent) return undefined;
  if (by === 'level' || by === 'characterLevel') {
    const totalLv = ent.classes.reduce((sum, cl) => sum + cl.level, 0);
    return lookupScaleTable(content, tableId, totalLv);
  }
  if (by && typeof by === 'object') {
    const selector = by as Record<string, unknown>;
    if (typeof selector.classLevel === 'string') {
      const clsLv = ent.classes.find((cl) => cl.classId === selector.classLevel)?.level ?? 0;
      return lookupScaleTable(content, tableId, clsLv);
    }
    if (typeof selector.resource === 'string') {
      const cur = ent.resources[selector.resource]?.current ?? 0;
      return lookupScaleTable(content, tableId, cur);
    }
  }
  return undefined;
}

function extractDiceExpr(
  expr: unknown,
  content: GameSession['content'],
  slotLevel: number,
  state: Readonly<GameState>,
  whoId: EntityId,
): string | undefined {
  if (!expr || typeof expr !== 'object') return undefined;
  const o = expr as Record<string, unknown>;
  if (typeof o.dice === 'string') return o.dice;
  if (typeof o.half === 'object' && o.half !== null) {
    return extractDiceExpr(o.half, content, slotLevel, state, whoId);
  }
  if ('neg' in o) {
    return extractDiceExpr(o.neg, content, slotLevel, state, whoId);
  }
  if (Array.isArray(o.mul)) {
    for (const part of o.mul) {
      const found = extractDiceExpr(part, content, slotLevel, state, whoId);
      if (found) return found;
    }
  }
  if (typeof o.table === 'string') {
    return resolveTableValue(content, state, whoId, o.table, o.by, slotLevel);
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

function resolveResourcePoolDie(
  content: GameSession['content'],
  state: Readonly<GameState>,
  holderId: EntityId,
  poolId: string,
  vms?: GameSession['vm'],
): string | undefined {
  const vmDie = vms?.resources(holderId).pools.find((p) => p.id === poolId)?.die;
  if (vmDie) return vmDie;
  const rawDie = content.resources?.[poolId]?.die;
  if (typeof rawDie === 'string') return rawDie;
  if (rawDie && typeof rawDie === 'object') {
    return extractDiceExpr(rawDie, content, 1, state, holderId);
  }
  return undefined;
}

function extractResourceDie(
  expr: unknown,
  res: ReturnType<GameSession['vm']['resources']>,
  ctx: {
    content: GameSession['content'];
    state: Readonly<GameState>;
    whoId: EntityId;
    reactionId: string;
    vms: GameSession['vm'];
  },
): string | undefined {
  if (!expr || typeof expr !== 'object') return undefined;
  const o = expr as Record<string, unknown>;
  if (typeof o.resourceDie === 'string') {
    const poolId = o.resourceDie;
    // A granted die uses the level of the bard who gave it.
    if (['valorDefense', 'valorDamage', 'bardicInspiration'].includes(ctx.reactionId)) {
      const valorSt = ctx.state.entities[ctx.whoId]?.statuses.find(
        (s) => s.statusId === 'valorDie' || s.statusId === 'bardicInspiration',
      );
      if (valorSt?.sourceId) {
        const srcDie = resolveResourcePoolDie(ctx.content, ctx.state, valorSt.sourceId, poolId, ctx.vms);
        if (srcDie) return srcDie;
      }
      return undefined;
    }
    const ownVm = res.pools.find((p) => p.id === poolId)?.die;
    if (ownVm) return ownVm;
    return resolveResourcePoolDie(ctx.content, ctx.state, ctx.whoId, poolId);
  }
  if (typeof o.die === 'string') return o.die;
  if ('neg' in o) return extractResourceDie(o.neg, res, ctx);
  if (Array.isArray(o.mul)) {
    for (const part of o.mul) {
      const found = extractResourceDie(part, res, ctx);
      if (found) return found;
    }
  }
  if (Array.isArray(o.add)) {
    for (const part of o.add) {
      const found = extractResourceDie(part, res, ctx);
      if (found) return found;
    }
  }
  return undefined;
}

function extractEffectPreview(
  session: GameSession,
  vms: GameSession['vm'],
  state: Readonly<GameState>,
  whoId: EntityId,
  def: GameSession['content']['reactions'][string],
  res: ReturnType<GameSession['vm']['resources']>,
  slotLevel = def.minSlotLevel ?? 1,
): ReactionEffectPreview | undefined {
  const sheet = vms.characterSheet(whoId);
  if (def.id === 'indomitable') {
    const level = state.entities[whoId]?.classes.find((c) => c.classId === 'fighter')?.level;
    if (level) return { text: { key: 'ui.reaction.effect.indomitable', params: { level } } };
  }
  if (def.id === 'legendaryResistance') return { text: { key: 'ui.banner.legendaryResistance' } };
  const resCtx = { content: session.content, state, whoId, reactionId: def.id, vms };
  for (const e of def.do) {
    if (e.e === 'save') {
      const dmgNode = e.onFail?.find((x) => x.e === 'damage');
      if (dmgNode && dmgNode.e === 'damage') {
        const dice = extractDiceExpr(dmgNode.amount, session.content, slotLevel, state, whoId);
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
        extractResourceDie(extraRaw, res, resCtx) ??
        extractDiceExpr(extraRaw, session.content, slotLevel, state, whoId);
      return {
        text: extraDie
          ? { key: 'ui.reaction.effect.counterAttackBonus', params: { extra: extraDie } }
          : { key: 'ui.reaction.effect.counterAttack' },
      };
    }
    if (e.e === 'adjustRoll') {
      if (typeof e.setD20 === 'number') {
        return { text: { key: 'ui.reaction.effect.setD20', params: { value: e.setD20 } } };
      }
      let addDelta: string | undefined;
      const add = e.add;
      if (typeof add === 'number') {
        addDelta = add >= 0 ? `+${add}` : `−${Math.abs(add)}`;
      } else if (add !== undefined) {
        const neg = isNegativeExpr(add);
        const val =
          extractResourceDie(add, res, resCtx) ?? extractDiceExpr(add, session.content, slotLevel, state, whoId);
        if (val) addDelta = `${neg ? '−' : '+'}${val}`;
      }
      if (e.reroll) {
        if (e.keep === 'new' && def.do.some((next) => next.e === 'adjustRoll' && next.reroll && next.keep === 'best')) {
          return { text: { key: 'ui.reaction.effect.rerollAdvantage' } };
        }
        const best = e.keep === 'best';
        if (addDelta) {
          return {
            text: {
              key: best ? 'ui.reaction.effect.rerollBestAdd' : 'ui.reaction.effect.rerollNewAdd',
              params: { delta: addDelta },
            },
          };
        }
        return { text: { key: best ? 'ui.reaction.effect.rerollBest' : 'ui.reaction.effect.rerollNew' } };
      }
      if (addDelta) {
        return { text: { key: 'ui.reaction.effect.adjustRoll', params: { delta: addDelta } } };
      }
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
  const incomingLevel =
    p.trigger.slotLevel ?? (p.trigger.action ? session.content.actions[p.trigger.action]?.spell?.level : undefined);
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
      : roll?.target?.kind === 'DC' && (roll.kind === 'save' || roll.kind === 'concentration')
        ? {
            key: 'ui.reaction.trigger.save',
            params: { who: vms.portrait(roll.who)?.name ?? who.name, total: roll.total, dc: roll.target.value },
          }
        : attacker && p.trigger.action
          ? {
              key:
                incomingLevel === undefined
                  ? 'ui.reaction.trigger.generic'
                  : incomingLevel === 0
                    ? 'ui.reaction.trigger.cantrip'
                    : 'ui.reaction.trigger.spell',
              params: {
                who: nameOf(attacker.name),
                action: nameOf(session.content.actions[p.trigger.action]?.name),
                ...(incomingLevel ? { level: roman(incomingLevel) } : {}),
              },
            }
          : null;

  const base: UiText[] = [];
  const currentAc = acAdd !== 0 && roll?.target?.kind === 'AC' ? roll.target.value : who.ac;
  if (acAdd !== 0) base.push({ key: 'ui.reaction.change.ac', params: { from: currentAc, to: currentAc + acAdd } });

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

  // Stored die faces and even entity IDs may be numeric without being slot levels.
  const choiceHeading = choiceHeadings[p.reaction];
  const optionHeading: UiText =
    p.reaction === 'portent' ? { text: 'd20' } : { key: choiceHeading ?? 'ui.reaction.slot' };
  const slotFor = (id: string) => (p.reaction === 'portent' || choiceHeading ? undefined : parseSlotLevel(id));
  const optionLevels = (p.options ?? []).map(slotFor).filter((lv): lv is number => lv !== undefined);
  const defaultSlotLevel =
    optionLevels.length > 0 ? Math.min(...optionLevels) : def.id === 'hellishRebuke' ? 2 : (def.minSlotLevel ?? 1);
  const options = (p.options ?? []).map((o, index) => {
    const lv = slotFor(o);
    const optEffect =
      p.reaction === 'portent'
        ? { text: { key: 'ui.reaction.effect.setD20', params: { value: Number(o) } } }
        : lv !== undefined
          ? extractEffectPreview(session, vms, state, p.who, def, res, lv)
          : undefined;
    return {
      id: o,
      label:
        lv !== undefined
          ? { text: roman(lv) }
          : p.reaction === 'portent'
            ? { text: o }
            : choiceLabel(p.reaction, o, index, state, session.content),
      changes: [...base, ...costChanges(lv)],
      ...(optEffect ? { effect: optEffect } : {}),
    };
  });
  const firstLevel = options[0] ? slotFor(options[0].id) : undefined;
  const changes = [...base, ...costChanges(firstLevel ?? defaultSlotLevel)];
  const effect =
    p.reaction === 'portent'
      ? options[0]?.effect
      : extractEffectPreview(session, vms, state, p.who, def, res, defaultSlotLevel);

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
    optionHeading: choiceHeading || options.length > 1 ? optionHeading : undefined,
    options,
    policy: creature?.reactionPolicy[p.reaction] ?? def.prompt,
    canAuto: def.usefulness === 'changesOutcome',
  };
}
