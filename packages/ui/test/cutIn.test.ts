/**
 * Тесты аниме-врезок (cut-in, D18): чистый отбор и приоритеты (`extractCutIns`), реестр голосов
 * (`CutInVoiceRegistry`), режиссёр очереди/кулдауна (`CutInDirector`), рендер `CutInOverlay`/`GameUI` и локализация.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createMockSession, type PresentationProgress } from '@luprodo/game';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CUTIN_COOLDOWN_MS,
  CUTIN_DURATION_MS,
  CUTIN_PRIORITY,
  CutInBanner,
  CutInDirector,
  CutInOverlay,
  type CutInVoiceRegistry,
  createT,
  extractCutIns,
  GameUI,
  TContext,
  UI_STRINGS,
} from '../src';
import type { ContentBundle, GameEvent, GameState } from '../src/gameTypes';
import { bindCutInSession } from '../src/slots/CutInOverlay';

function combatFixture() {
  const session = createMockSession('combat');
  const state = session.getState();
  const content = session.content;
  const partyIds = Object.keys(state.entities).filter((id) => state.entities[id]?.faction === 'party');
  const hostileIds = Object.keys(state.entities).filter((id) => state.entities[id]?.faction === 'hostile');
  const actorId = partyIds[0] ?? 'pim';
  const enemyId = hostileIds[0] ?? 'bandit1';
  const spellId = Object.keys(content.actions).find((id) => content.actions[id]?.spell) ?? '';
  const reactionId = 'shield';
  expect(spellId).not.toBe('');
  expect(reactionId).not.toBe('');
  return { session, state, content, actorId, enemyId, spellId, reactionId };
}

function fakePresentation() {
  const listeners = new Set<(p: PresentationProgress) => void>();
  return {
    subscribe: (fn: (p: PresentationProgress) => void) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    emit: (phase: PresentationProgress['phase'], events: GameEvent[], meta: Partial<PresentationProgress> = {}) => {
      for (const fn of [...listeners])
        fn({
          phase,
          events,
          presentedSeq: 1,
          generation: 0,
          impactOrigin: phase === 'impact' ? 'contact' : undefined,
          ...meta,
        });
    },
    count: () => listeners.size,
  };
}

const critRollEvent = (seq: number, who: string, against: string): GameEvent => ({
  seq,
  t: 'roll',
  roll: {
    id: `r${seq}`,
    kind: 'attack',
    who,
    against,
    mode: 'normal',
    d20: [20],
    kept: 20,
    mods: [],
    total: 25,
    target: { kind: 'AC', value: 14 },
    outcome: 'critSuccess',
  },
});

const critDamageEvent = (seq: number, source: string, target: string): GameEvent => ({
  seq,
  t: 'damage',
  source,
  target,
  amount: 14,
  type: 'slashing',
  crit: true,
  parts: [],
});

const spellEvent = (seq: number, actor: string, action: string, slotLevel = 2): GameEvent => ({
  seq,
  t: 'actionDeclared',
  actor,
  action,
  targets: { entities: [actor] },
  slotLevel,
});

const reactionEvent = (seq: number, who: string, reaction: string): GameEvent => ({
  seq,
  t: 'reactionUsed',
  who,
  reaction,
});

const finisherEvents = (seq: number, killer: string, victim: string): GameEvent[] => [
  { seq, t: 'damage', source: killer, target: victim, amount: 9, type: 'slashing', crit: false, parts: [] },
  { seq: seq + 1, t: 'life', who: victim, state: 'dead' },
];

const placeholders = (s: string) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();

afterEach(() => {
  vi.useRealTimers();
});

describe('extractCutIns', () => {
  it('извлекает крит, имя и портрет актёра из события roll (critSuccess) и не дублирует damage.crit', () => {
    const { state, content, actorId, enemyId } = combatFixture();
    const actor = state.entities[actorId];
    expect.assert(actor);
    const items = extractCutIns(
      [critRollEvent(10, actorId, enemyId), critDamageEvent(11, actorId, enemyId)],
      state,
      content,
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: 'crit:10',
      kind: 'crit',
      actorId,
      portrait: actor.portrait,
      accent: 'crimson',
      priority: CUTIN_PRIORITY.crit,
      durationMs: 460,
      anchorSeq: 11,
      title: { key: 'ui.cutin.crit' },
      badge: { key: 'ui.cutin.badge.crit' },
    });
    expect(items[0]?.shout).toMatchObject({ key: 'ui.cutin.shout.crit' });
  });

  it('ловит крит по damage.crit, если в пакете нет roll', () => {
    const { state, content, actorId, enemyId } = combatFixture();
    const items = extractCutIns([critDamageEvent(20, actorId, enemyId)], state, content);
    expect(items).toHaveLength(1);
    expect(items[0]?.id).toBe('crit:20');
    expect(items[0]?.kind).toBe('crit');
  });

  it('выбирает одну врезку: ключевая защита выше крита, обычная реакция не заменяет крит', () => {
    const { state, content, actorId, enemyId, spellId, reactionId } = combatFixture();
    const all = [
      ...finisherEvents(1, actorId, enemyId),
      spellEvent(3, actorId, spellId, 2),
      reactionEvent(4, actorId, reactionId),
      critRollEvent(5, actorId, enemyId),
      critDamageEvent(6, actorId, enemyId),
    ];
    expect(extractCutIns(all, state, content)[0]?.kind).toBe('reaction');
    expect(
      extractCutIns([reactionEvent(4, actorId, 'opportunityAttack'), ...all.slice(4)], state, content)[0]?.kind,
    ).toBe('crit');
    expect(extractCutIns(all.slice(0, 4), state, content)[0]?.kind).toBe('reaction');
    expect(extractCutIns(all.slice(0, 3), state, content)[0]?.kind).toBe('spell');
    expect(extractCutIns(all.slice(0, 2), state, content)[0]?.kind).toBe('finisher');
  });

  it('не считает удар духовного оружия повторным сотворением', () => {
    const { state, content, actorId } = combatFixture();
    const strike = Object.values(content.actions).find((a) => !a.spell);
    if (!strike) throw Error('Missing mock non-spell action');
    const fixture = {
      ...content,
      actions: { ...content.actions, spiritualWeaponStrike: { ...strike, id: 'spiritualWeaponStrike' } },
    };
    expect(extractCutIns([spellEvent(30, actorId, 'spiritualWeaponStrike', 2)], state, fixture)).toEqual([]);
  });

  it('для spell, reaction и finisher задаёт правильные акценты, заголовки и бейджи', () => {
    const { state, content, actorId, enemyId, spellId, reactionId } = combatFixture();
    const spell = extractCutIns([spellEvent(30, actorId, spellId, 3)], state, content)[0];
    expect(spell).toMatchObject({
      kind: 'spell',
      accent: 'azure',
      title: { key: content.actions[spellId]?.name },
      badge: { key: 'ui.cutin.badge.spell', params: { level: 3 } },
    });
    expect(spell?.shout && 'key' in spell.shout ? spell.shout.key : '').toMatch(/^ui\.cutin\./);

    const reaction = extractCutIns([reactionEvent(31, actorId, reactionId)], state, content)[0];
    expect(reaction).toMatchObject({
      kind: 'reaction',
      accent: 'gold',
      title: { key: 'ui.cutin.reactionTitle', params: { reaction: { key: content.reactions[reactionId]?.name } } },
      badge: { key: 'ui.cutin.badge.reaction' },
    });
    expect(reaction?.shout && 'key' in reaction.shout ? reaction.shout.key : '').toMatch(/^ui\.cutin\./);

    const finisher = extractCutIns(finisherEvents(32, actorId, enemyId), state, content)[0];
    expect(finisher).toMatchObject({
      kind: 'finisher',
      actorId,
      accent: 'violet',
      title: { key: 'ui.cutin.finisher' },
      shout: { key: 'ui.cutin.shout.finisher' },
      badge: { key: 'ui.cutin.badge.finisher' },
    });
  });

  it('не запускает finisher и spell вне боя и уважает фильтр сторон по умолчанию', () => {
    const { state, content, actorId, enemyId, spellId } = combatFixture();
    const exploration: GameState = { ...state, mode: 'exploration' };
    expect(extractCutIns(finisherEvents(40, actorId, enemyId), exploration, content)).toEqual([]);
    expect(extractCutIns([spellEvent(40, actorId, spellId, 2)], exploration, content)).toEqual([]);
    expect(
      extractCutIns(
        [spellEvent(40, actorId, spellId, 2), { seq: 41, t: 'combatEnded', result: 'victory' }],
        exploration,
        content,
      ),
    ).toHaveLength(1);
    expect(extractCutIns([spellEvent(41, enemyId, spellId, 1)], state, content)).toEqual([]);
    expect(
      extractCutIns([spellEvent(41, enemyId, spellId, 1)], state, content, { factions: { spell: ['hostile'] } }),
    ).toHaveLength(1);
    expect(extractCutIns([], state, content)).toEqual([]);
  });

  it('отслеживает critActors по актёрам: отклонённый critSuccess не глушит damage.crit другого актёра', () => {
    const { state, content, actorId, enemyId } = combatFixture();
    const items = extractCutIns(
      [critRollEvent(55, enemyId, actorId), critDamageEvent(56, actorId, enemyId)],
      state,
      content,
      { factions: { crit: ['party'] } },
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: 'crit:56', kind: 'crit', actorId });
  });

  it('атрибутирует finisher только по последнему удару до смерти/downed и не вешает убийство от окружения на прошлого атакующего', () => {
    const { state, content, actorId, enemyId } = combatFixture();
    const hazardKill: GameEvent[] = [
      { seq: 60, t: 'damage', source: actorId, target: enemyId, amount: 5, type: 'slashing', crit: false, parts: [] },
      { seq: 61, t: 'damage', target: enemyId, amount: 5, type: 'fire', crit: false, parts: [] },
      { seq: 62, t: 'life', who: enemyId, state: 'dead' },
    ];
    expect(extractCutIns(hazardKill, state, content)).toEqual([]);

    const downedKill: GameEvent[] = [
      { seq: 63, t: 'damage', source: actorId, target: enemyId, amount: 9, type: 'slashing', crit: false, parts: [] },
      { seq: 64, t: 'life', who: enemyId, state: 'downed' },
      { seq: 65, t: 'damage', target: enemyId, amount: 3, type: 'fire', crit: false, parts: [] },
    ];
    expect(extractCutIns(downedKill, state, content)).toEqual([]);
  });

  it('hasLoc использует ||, чтобы пустая строка в ru не скрывала запасную локаль en', () => {
    const { state, content, actorId, enemyId } = combatFixture();
    const actor = state.entities[actorId];
    expect.assert(actor);
    const key = `cutin.${actor.templateId}.crit`;
    const locContent: ContentBundle = {
      ...content,
      loc: {
        ...content.loc,
        ru: { ...content.loc.ru, [key]: '' },
        en: { ...content.loc.en, [key]: 'Fallback EN shout!' },
      },
    };
    expect(extractCutIns([critDamageEvent(66, actorId, enemyId)], state, locContent)[0]?.shout).toEqual({ key });
  });

  it('поддерживает приоритет CutInVoiceRegistry: byTemplate > byModelKey > content.loc > default', () => {
    const { state, content, actorId, enemyId } = combatFixture();
    const actor = state.entities[actorId];
    expect.assert(actor);
    const ev = [critDamageEvent(50, actorId, enemyId)];

    const locContent: ContentBundle = {
      ...content,
      loc: {
        ...content.loc,
        ru: { ...content.loc.ru, [`cutin.${actor.templateId}.crit`]: 'Из контента!' },
      },
    };
    expect(extractCutIns(ev, state, locContent)[0]?.shout).toEqual({ key: `cutin.${actor.templateId}.crit` });

    const byModel: CutInVoiceRegistry = {
      byModelKey: { [actor.modelKey]: { any: { shout: { text: 'По модели' }, accent: 'gold' } } },
    };
    const modelItem = extractCutIns(ev, state, locContent, { voices: byModel })[0];
    expect(modelItem?.shout).toEqual({ text: 'По модели' });
    expect(modelItem?.accent).toBe('gold');

    const byTemplate: CutInVoiceRegistry = {
      ...byModel,
      byTemplate: {
        [actor.templateId]: {
          crit: {
            shout: { text: 'Коронная фраза' },
            title: { text: 'Свой удар' },
            portrait: 'custom',
            accent: 'violet',
          },
        },
      },
    };
    const tplItem = extractCutIns(ev, state, locContent, { voices: byTemplate })[0];
    expect(tplItem).toMatchObject({
      shout: { text: 'Коронная фраза' },
      title: { text: 'Свой удар' },
      portrait: 'custom',
      accent: 'violet',
    });
  });
});

describe('CutInDirector: анти-спам, перебивание, очередь и таймеры', () => {
  it('держит кулдаун для spell/finisher, но пропускает crit/reaction', () => {
    vi.useFakeTimers();
    let now = 0;
    const { state, content, actorId, enemyId, spellId } = combatFixture();
    const [spell1] = extractCutIns([spellEvent(1, actorId, spellId, 1)], state, content);
    const [spell2] = extractCutIns([spellEvent(2, actorId, spellId, 1)], state, content);
    const [crit] = extractCutIns([critDamageEvent(3, actorId, enemyId)], state, content);
    expect.assert(spell1 && spell2 && crit);

    const dir = new CutInDirector({ now: () => now, cooldownMs: CUTIN_COOLDOWN_MS });
    expect(dir.offer(spell1)).toBe(true);
    expect(dir.get()?.id).toBe(spell1.id);

    vi.advanceTimersByTime(CUTIN_DURATION_MS);
    expect(dir.get()).toBeNull();

    now = CUTIN_COOLDOWN_MS - 1;
    expect(dir.offer(spell2)).toBe(false);
    expect(dir.offer(crit)).toBe(true);
    expect(dir.get()?.id).toBe(crit.id);

    vi.advanceTimersByTime(CUTIN_DURATION_MS);
    now = CUTIN_COOLDOWN_MS * 3;
    expect(dir.offer(spell2)).toBe(true);
    expect(dir.get()?.id).toBe(spell2.id);
    dir.dispose();
  });

  it('перебивает более слабую врезку, ограничивает очередь до 2 и отбрасывает spell во время показа', () => {
    vi.useFakeTimers();
    const { state, content, actorId, enemyId, spellId, reactionId } = combatFixture();
    const [spell] = extractCutIns([spellEvent(1, actorId, spellId, 1)], state, content);
    const [reaction] = extractCutIns([reactionEvent(2, actorId, reactionId)], state, content);
    const [crit1] = extractCutIns([critDamageEvent(3, actorId, enemyId)], state, content);
    const [crit2] = extractCutIns([critDamageEvent(4, actorId, enemyId)], state, content);
    const [reaction2] = extractCutIns([reactionEvent(5, actorId, reactionId)], state, content);
    expect.assert(spell && reaction && crit1 && crit2 && reaction2);

    const dir = new CutInDirector({ maxQueue: 2 });
    expect(dir.offer(spell)).toBe(true);
    expect(dir.offer(spell)).toBe(false);
    expect(dir.offer(crit1)).toBe(true);
    expect(dir.get()?.id).toBe(crit1.id);
    expect(dir.offer(reaction)).toBe(true);
    expect(dir.get()?.id).toBe(reaction.id);

    expect(dir.offer(reaction2)).toBe(true);
    expect(dir.offer(crit2)).toBe(true);
    expect(dir.pending()).toHaveLength(2);
    expect(dir.offer(reaction)).toBe(false);
    expect(dir.pending().map((x) => x.id)).toEqual([reaction2.id, crit2.id]);

    vi.advanceTimersByTime(reaction.durationMs);
    expect(dir.get()?.id).toBe(reaction2.id);
    vi.advanceTimersByTime(reaction2.durationMs);
    expect(dir.get()?.id).toBe(crit2.id);
    vi.advanceTimersByTime(crit2.durationMs);
    expect(dir.get()).toBeNull();
  });

  it('reset и dispose сбрасывают текущую врезку, очередь, таймер и lastStart и уведомляют подписчиков', () => {
    vi.useFakeTimers();
    let now = 0;
    const { state, content, actorId, enemyId, spellId } = combatFixture();
    const [spell] = extractCutIns([spellEvent(1, actorId, spellId, 1)], state, content);
    const [crit1] = extractCutIns([critDamageEvent(2, actorId, enemyId)], state, content);
    const [crit2] = extractCutIns([critDamageEvent(3, actorId, enemyId)], state, content);
    expect.assert(spell && crit1 && crit2);

    const dir = new CutInDirector({ now: () => now, cooldownMs: CUTIN_COOLDOWN_MS });
    const listener = vi.fn();
    const unsub = dir.subscribe(listener);

    expect(dir.offer(crit1)).toBe(true);
    expect(dir.offer(crit2)).toBe(true);
    expect(dir.pending()).toHaveLength(1);
    listener.mockClear();

    dir.reset();
    expect(dir.get()).toBeNull();
    expect(dir.pending()).toHaveLength(0);
    expect(listener).toHaveBeenCalledTimes(1);
    now = 1;
    expect(dir.offer(spell)).toBe(true);

    dir.dispose();
    expect(dir.get()).toBeNull();
    now = 2;
    expect(dir.offer(spell)).toBe(true);

    unsub();
    dir.dispose();
  });

  it('maxQueue <= 0 не падает и не ставит в очередь, но позволяет перебивание; дубликаты id пропускаются', () => {
    vi.useFakeTimers();
    const { state, content, actorId, enemyId, spellId, reactionId } = combatFixture();
    const [spell] = extractCutIns([spellEvent(1, actorId, spellId, 1)], state, content);
    const [reaction] = extractCutIns([reactionEvent(2, actorId, reactionId)], state, content);
    const [crit1] = extractCutIns([critDamageEvent(3, actorId, enemyId)], state, content);
    const [crit2] = extractCutIns([critDamageEvent(4, actorId, enemyId)], state, content);
    expect.assert(spell && reaction && crit1 && crit2);

    const zeroQueue = new CutInDirector({ maxQueue: 0 });
    expect(zeroQueue.offer(crit1)).toBe(true);
    expect(zeroQueue.offer(reaction)).toBe(true);
    expect(zeroQueue.offer(reaction)).toBe(false);
    expect(zeroQueue.get()?.id).toBe(reaction.id);
    expect(zeroQueue.offer(crit2)).toBe(false);
    expect(zeroQueue.pending()).toHaveLength(0);
    zeroQueue.dispose();

    const dir = new CutInDirector({ maxQueue: 2 });
    expect(dir.offer(crit1)).toBe(true);
    expect(dir.offer(crit1)).toBe(false);
    expect(dir.offer(crit2)).toBe(true);
    expect(dir.offer(crit2)).toBe(false);
    expect(dir.pending()).toHaveLength(1);
    expect(dir.offer(spell)).toBe(false);
    dir.dispose();
  });
});

describe('CutInOverlay и GameUI', () => {
  it('bindCutInSession сбрасывает врезки при откате seq и выходе из боя, но сохраняет врезку combatEnded', () => {
    vi.useFakeTimers();
    const { state, content, actorId, enemyId } = combatFixture();
    let curState: GameState = { ...state, mode: 'combat', seq: 10 };
    const stateListeners = new Set<(s: GameState) => void>();
    const pres = fakePresentation();
    const fakeSession = {
      content,
      presentation: pres,
      getState: () => curState,
      subscribe: (fn: (s: GameState) => void) => {
        stateListeners.add(fn);
        return () => {
          stateListeners.delete(fn);
        };
      },
    };
    const emitState = (next: GameState) => {
      curState = next;
      for (const fn of [...stateListeners]) fn(next);
    };

    const dir = new CutInDirector();
    const off = bindCutInSession(fakeSession, dir);

    pres.emit('start', [critDamageEvent(10, actorId, enemyId)]);
    pres.emit('impact', [critDamageEvent(10, actorId, enemyId)]);
    expect(dir.get()?.id).toBe('crit:10');

    emitState({ ...curState, mode: 'combat', seq: 5 });
    expect(dir.get()).toBeNull();

    pres.emit('start', [critDamageEvent(11, actorId, enemyId)]);
    pres.emit('impact', [critDamageEvent(11, actorId, enemyId)]);
    expect(dir.get()?.id).toBe('crit:11');

    emitState({ ...curState, mode: 'exploration', seq: 6 });
    expect(dir.get()).toBeNull();

    emitState({ ...curState, mode: 'combat', seq: 20 });
    pres.emit('start', [...finisherEvents(20, actorId, enemyId), { seq: 22, t: 'combatEnded', result: 'victory' }]);
    expect(dir.get()).toBeNull();
    emitState({ ...curState, mode: 'exploration', seq: 22 });
    pres.emit('impact', finisherEvents(20, actorId, enemyId));
    expect(dir.get()?.id).toBe('finisher:21');

    emitState({ ...curState, mode: 'exploration', seq: 15 });
    expect(dir.get()).toBeNull();

    off();
    expect(pres.count()).toBe(0);
    expect(stateListeners.size).toBe(0);
    dir.dispose();
  });

  it('base.css задаёт токены размеров, pointer-events: none для .lp-layer--cutin > * и переопределение is-reduced-motion', () => {
    const css = readFileSync(join(import.meta.dirname, '../src/theme/base.css'), 'utf8');
    expect(css).toContain('--ui-cutin-title-size: 40px;');
    expect(css).toContain('--ui-cutin-line-size: 20px;');
    expect(css).toContain('font-size: var(--ui-cutin-title-size);');
    expect(css).toContain('font-size: var(--ui-cutin-line-size);');
    expect(css).toMatch(/\.lp-layer--cutin\s*>\s*\*[\s\S]*?pointer-events:\s*none;/);
    expect(css).toMatch(
      /\.lp-ui\.is-reduced-motion\s+\.lp-cutin\s*\{[\s\S]*?animation:\s*lp-cutin-fade\s+var\(--cutin-dur,\s*700ms\)\s+var\(--ui-ease\)\s+both\s+!important;/,
    );
    expect(css).toMatch(
      /\.lp-ui\.is-reduced-motion\s+\.lp-cutin__lines,\s*\.lp-ui\.is-reduced-motion\s+\.lp-cutin__portrait,\s*\.lp-ui\.is-reduced-motion\s+\.lp-cutin__text\s*\{[\s\S]*?animation:\s*none\s+!important;/,
    );
  });
  it('реагирует на контакт в presentation, рендерит врезку без сырых ключей и автоскрывается', () => {
    vi.useFakeTimers();
    const { session, state, content, actorId, enemyId, spellId } = combatFixture();
    const pres = fakePresentation();
    const dir = new CutInDirector();
    const off = dir.bind(pres, (events) => extractCutIns(events, state, content));

    const renderOverlay = (lang: 'ru' | 'en' = 'ru') =>
      renderToString(
        createElement(
          TContext.Provider,
          { value: createT(lang, content.loc as Partial<Record<'ru' | 'en', Record<string, string>>>) },
          createElement(CutInOverlay, { session, director: dir }),
        ),
      );

    expect(renderOverlay()).toContain('aria-hidden="true"');
    expect(renderOverlay()).not.toContain('lp-cutin ');

    pres.emit('done', [critRollEvent(100, actorId, enemyId)]);
    expect(dir.get()).toBeNull();

    pres.emit('start', [spellEvent(101, actorId, spellId, 2)]);
    pres.emit('impact', [spellEvent(101, actorId, spellId, 2)]);
    const spellHtml = renderOverlay('ru');
    expect(spellHtml).toContain('data-cutin="spell"');
    expect(spellHtml).toContain('is-azure');
    expect(spellHtml).not.toMatch(/\bui\.cutin\./);

    pres.emit('start', [critDamageEvent(102, actorId, enemyId)]);
    pres.emit('impact', [critDamageEvent(102, actorId, enemyId)]);
    const critHtml = renderOverlay('en');
    expect(critHtml).toContain('data-cutin="crit"');
    expect(critHtml).toContain('is-crimson');
    expect(critHtml).toContain('Critical Strike!');
    expect(critHtml).not.toMatch(/\bui\.cutin\./);

    vi.advanceTimersByTime(CUTIN_DURATION_MS);
    expect(renderOverlay()).not.toContain('data-cutin=');

    off();
    expect(pres.count()).toBe(0);
  });

  it('придерживает finisher/crit до phase=impact, если пакет начинается с actionDeclared, и сбрасывает при reset()', () => {
    vi.useFakeTimers();
    const { state, content, actorId, enemyId } = combatFixture();
    const pres = fakePresentation();
    const dir = new CutInDirector();
    const off = dir.bind(pres, (events) => extractCutIns(events, state, content));

    const finish = finisherEvents(200, actorId, enemyId);
    const decl: GameEvent = {
      seq: 199,
      t: 'actionDeclared',
      actor: actorId,
      action: 'fireBolt',
      targets: { entities: [enemyId] },
    };
    pres.emit('start', [decl, ...finish]);
    // До прилёта снаряда баннер «Добивание!» не должен спойлерить смерть.
    expect(dir.get()).toBeNull();
    pres.emit('impact', [finish[0] as GameEvent]);
    expect(dir.get()?.id).toBe('finisher:201');

    dir.reset();
    pres.emit('start', [decl, ...finish]);
    expect(dir.get()).toBeNull();
    dir.reset();
    pres.emit('impact', finish);
    expect(dir.get()).toBeNull();

    off();
    dir.dispose();
  });

  it('игнорирует досылку, ускорение и контакт прежнего поколения даже при совпадении seq', () => {
    vi.useFakeTimers();
    const { state, content, actorId, enemyId } = combatFixture();
    const pres = fakePresentation();
    const dir = new CutInDirector();
    const off = dir.bind(pres, (events) => extractCutIns(events, state, content));
    const events = [critDamageEvent(4, actorId, enemyId)];
    for (const impactOrigin of ['skip', 'drain', 'timeout', 'headless'] as const) {
      pres.emit('start', events);
      pres.emit('impact', events, { impactOrigin });
      pres.emit('done', events);
      expect(dir.get()).toBeNull();
    }
    pres.emit('start', events, { quick: true });
    pres.emit('impact', events);
    expect(dir.get()).toBeNull();
    pres.emit('start', events, { generation: 1 });
    pres.emit('impact', events, { generation: 0 });
    expect(dir.get()).toBeNull();
    pres.emit('impact', events, { generation: 1 });
    expect(dir.get()?.anchorSeq).toBe(4);
    vi.advanceTimersByTime(460);
    expect(dir.get()).toBeNull();
    off();
    dir.dispose();
  });

  it('один полный кадр за раунд, но финал хозяина вытесняет его точно на причинном компоненте', () => {
    vi.useFakeTimers();
    const { session, state, content, actorId, enemyId, spellId } = combatFixture();
    const pres = fakePresentation();
    const dir = new CutInDirector();
    let busy = false;
    const prepare = vi.fn();
    const off = bindCutInSession({ ...session, presentation: pres }, dir, undefined, { prepare, blocked: () => busy });
    const play = (events: GameEvent[]) => {
      pres.emit('start', events);
      pres.emit('impact', events);
    };
    busy = true;
    play([critDamageEvent(1, actorId, enemyId)]);
    expect(dir.get()).toBeNull();
    busy = false;
    play([critDamageEvent(2, actorId, enemyId)]);
    play([reactionEvent(3, actorId, 'shield')]);
    expect(dir.get()?.profile).toBe('crit');
    const finish: GameEvent[] = [
      critDamageEvent(4, actorId, enemyId),
      {
        seq: 5,
        t: 'damage',
        source: actorId,
        target: enemyId,
        amount: 6,
        hpLost: 2,
        crit: true,
        parts: [],
        type: 'fire',
      },
      { seq: 6, t: 'life', who: enemyId, state: 'dead', finisher: { source: actorId, damageSeq: 5, owner: true } },
      { seq: 7, t: 'combatEnded', result: 'victory' },
    ];
    pres.emit('start', finish);
    pres.emit('impact', finish.slice(0, 1));
    expect(dir.get()?.profile).toBe('crit');
    pres.emit('impact', finish.slice(1, 2));
    expect(dir.get()).toMatchObject({ profile: 'bossFinish', anchorSeq: 5, priority: 130, crit: true });
    expect(dir.pending()).toHaveLength(0);
    expect(prepare).toHaveBeenCalledTimes(2);
    expect(extractCutIns(finish, state, content, { mode: 'off' })).toEqual([]);
    expect(extractCutIns(finish, state, content, { mode: 'key' })[0]?.profile).toBe('bossFinish');
    expect(extractCutIns([spellEvent(1, actorId, spellId)], state, content, { mode: 'key' })).toEqual([]);
    off();
    dir.dispose();
  });

  it('CutInBanner выставляет длительность, акцент и обёртку цитаты', () => {
    const { state, content, actorId, enemyId } = combatFixture();
    const [item] = extractCutIns([critDamageEvent(77, actorId, enemyId)], state, content);
    expect.assert(item);
    const html = renderToString(createElement(CutInBanner, { item }));
    expect(html).toContain(`--cutin-dur:${item.durationMs}ms`);
    expect(html).toContain('lp-cutin__portrait');
    expect(html).toContain('lp-cutin__shout');
    expect(html).toContain('Критический удар!');
  });

  it('GameUI рендерит слой врезок по умолчанию и отключает его при cutIns={false}', () => {
    const session = createMockSession('combat');
    const on = renderToString(createElement(GameUI, { session, layout: 'bg3', captureKeyboard: false }));
    expect(on).toContain('lp-layer--cutin');
    expect(on).toContain('lp-cutins');

    const off = renderToString(
      createElement(GameUI, { session, layout: 'bg3', captureKeyboard: false, cutIns: false }),
    );
    expect(off).not.toContain('lp-layer--cutin');
    expect(off).not.toContain('lp-cutins');
  });
});

describe('локализация ui.cutin.*', () => {
  const cutInKeys = (table: Record<string, string>) =>
    Object.keys(table)
      .filter((k) => k.startsWith('ui.cutin.'))
      .sort();

  it('все ui.cutin.* ключи и плейсхолдеры совпадают в ui.ru.json и ui.en.json', () => {
    const ruKeys = cutInKeys(UI_STRINGS.ru);
    const enKeys = cutInKeys(UI_STRINGS.en);
    const expected = [
      'ui.cutin.badge.crit',
      'ui.cutin.badge.finisher',
      'ui.cutin.badge.reaction',
      'ui.cutin.badge.spell',
      'ui.cutin.boss',
      'ui.cutin.breakSeal',
      'ui.cutin.crit',
      'ui.cutin.finisher',
      'ui.cutin.mode',
      'ui.cutin.mode.full',
      'ui.cutin.mode.key',
      'ui.cutin.mode.off',
      'ui.cutin.quote',
      'ui.cutin.reaction',
      'ui.cutin.reactionTitle',
      'ui.cutin.shout.cold',
      'ui.cutin.shout.control',
      'ui.cutin.shout.crit',
      'ui.cutin.shout.defense',
      'ui.cutin.shout.finisher',
      'ui.cutin.shout.fire',
      'ui.cutin.shout.lightning',
      'ui.cutin.shout.martial',
      'ui.cutin.shout.radiant',
      'ui.cutin.shout.reactionCounter',
      'ui.cutin.shout.reactionDefense',
      'ui.cutin.shout.reactionMock',
      'ui.cutin.shout.shadow',
      'ui.cutin.smite',
      'ui.cutin.spell',
    ];
    expect(ruKeys).toEqual(expected);
    expect(enKeys).toEqual(expected);
    for (const key of expected) {
      const ru = UI_STRINGS.ru[key] ?? '';
      const en = UI_STRINGS.en[key] ?? '';
      expect(ru, `ru ${key}`).not.toBe('');
      expect(en, `en ${key}`).not.toBe('');
      expect(placeholders(ru), key).toEqual(placeholders(en));
    }
  });
});
