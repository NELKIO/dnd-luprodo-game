import { createMockSession, type GameSession } from '@luprodo/game';
import { describe, expect, it, vi } from 'vitest';
import { reactionPromptVM } from '../src/adapters/reaction';
import { damageRollLinks, shortRollId } from '../src/adapters/rolls';
import { glyphFor } from '../src/components/Art';
import { DndStore, type DragItem } from '../src/dnd/dnd';
import type { GameEvent, ReactionPrompt } from '../src/gameTypes';
import { createT, roman, UI_STRINGS } from '../src/i18n/useT';
import { floatsFromEvents } from '../src/slots/FloatingText';
import { commandsForDrop } from '../src/slots/Inventory';
import { GRACE_MS, OPEN_DELAY_MS, TipStore, WARM_DELAY_MS } from '../src/tooltip/store';

describe('i18n', () => {
  it('ru и en содержат одинаковые ключи и плейсхолдеры', () => {
    const ru = UI_STRINGS.ru;
    const en = UI_STRINGS.en;
    expect(Object.keys(ru).sort()).toEqual(Object.keys(en).sort());
    expect(ru).not.toHaveProperty('ui.hover.fix');
    expect(en).not.toHaveProperty('ui.hover.fix');
    const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
    for (const k of Object.keys(ru)) expect(ph(en[k] ?? ''), k).toBe(ph(ru[k] ?? ''));
  });

  it('ищет строки кита, затем контент, затем запасной язык; подставляет параметры', () => {
    const t = createT('en', { ru: { 'c.only.ru': 'Только рус.' }, en: { 'c.name': 'Pim' } });
    expect(t('ui.hud.round', { n: 2 })).toBe('Round 2');
    expect(t({ key: 'c.name' })).toBe('Pim');
    expect(t('c.only.ru')).toBe('Только рус.');
    expect(t('no.such.key')).toBe('no.such.key');
    expect(t({ text: 'raw' })).toBe('raw');
    const tr = createT('ru');
    expect(tr.signed(-3)).toBe('−3');
    expect(tr.signed(2)).toBe('+2');
    expect(roman(4)).toBe('IV');
    expect(t('ui.levelUp.choice', { level: 6 })).toBe('Level 6 choice');
    expect(tr('ui.levelUp.choice', { level: 8 })).toBe('Выбор 8-го уровня');
    expect(glyphFor('wall-of-fire')).toBe('inferno');
    expect(glyphFor('banishment')).toBe('voidSphere');
    expect(glyphFor('wholenessOfBody')).toBe('heartPlus');
    expect(glyphFor('darkOnesOwnLuck')).toBe('d20');
    expect(glyphFor('countercharm')).toBe('lute');
    expect(glyphFor('projectedWard')).toBe('faithShield');
  });
});

describe('TipStore: вложенные тултипы', () => {
  const anchor = { x: 0, y: 0, w: 10, h: 10 };
  it('открывает с задержкой, вложенный уровень держит цепочку, T закрепляет, Esc закрывает всё', () => {
    vi.useFakeTimers();
    const s = new TipStore();
    s.enterTrigger(0, { kind: 'rule', id: 'cover.half' }, anchor);
    expect(s.get().live).toHaveLength(0);
    vi.advanceTimersByTime(OPEN_DELAY_MS + 1);
    expect(s.get().live).toHaveLength(1);
    // Курсор переходит на карточку, затем на ключевое слово внутри неё.
    s.leaveTrigger(0);
    s.enterTip(0);
    s.enterTrigger(1, { kind: 'rule', id: 'advantage' }, anchor);
    vi.advanceTimersByTime(WARM_DELAY_MS + 1);
    expect(s.get().live.map((e) => e.ref)).toEqual([
      { kind: 'rule', id: 'cover.half' },
      { kind: 'rule', id: 'advantage' },
    ]);
    expect(s.pin()).toBe(true);
    expect(s.get().pinned).toHaveLength(2);
    expect(s.closeAll()).toBe(true);
    expect(s.get()).toEqual({ live: [], pinned: [] });
    expect(s.closeAll()).toBe(false);
    s.dispose();
    vi.useRealTimers();
  });

  it('уход курсора закрывает цепочку после «льготного» времени', () => {
    vi.useFakeTimers();
    const s = new TipStore();
    s.openNow(0, { kind: 'rule', id: 'cover.half' }, anchor);
    s.leaveTrigger(0);
    vi.advanceTimersByTime(GRACE_MS - 50);
    expect(s.get().live).toHaveLength(1);
    vi.advanceTimersByTime(100);
    expect(s.get().live).toHaveLength(0);
    s.dispose();
    vi.useRealTimers();
  });
});

const item = (over: Partial<DragItem> = {}): DragItem => ({
  itemId: 'ring',
  kind: 'wondrous',
  rarity: 'uncommon',
  label: 'Ring',
  slots: ['ring1', 'ring2'],
  canEquip: true,
  from: { owner: 'pim' },
  ...over,
});

describe('перетаскивание', () => {
  it('DndStore: цель под курсором, сброс и отмена', () => {
    const d = new DndStore();
    const drop = vi.fn();
    d.register('bag', { accept: () => true, drop });
    d.start(item(), 100, 100);
    d.move(140, 120, () => 'bag');
    expect(d.get()).toMatchObject({ over: 'bag', canDrop: true });
    expect(d.end()).toBe(true);
    expect(drop).toHaveBeenCalledOnce();
    d.start(item(), 0, 0);
    d.move(50, 50, () => 'bag');
    d.cancel();
    expect(d.get()).toBeNull();
    expect(drop).toHaveBeenCalledOnce();
  });

  it('commandsForDrop: из сундука на куклу, между героями, снятие в сумку', () => {
    expect(commandsForDrop(item({ from: { container: { prop: 'chest' } } }), 'pim', { slot: 'ring1' })).toEqual([
      { t: 'transferItem', itemId: 'ring', from: { prop: 'chest' }, to: 'pim' },
      { t: 'equip', actor: 'pim', itemId: 'ring', slot: 'ring1' },
    ]);
    expect(commandsForDrop(item({ from: { owner: 'kairen' } }), 'pim', 'bag')).toEqual([
      { t: 'transferItem', itemId: 'ring', from: 'kairen', to: 'pim' },
    ]);
    expect(commandsForDrop(item({ from: { owner: 'pim', equipped: 'ring1' } }), 'pim', 'bag')).toEqual([
      { t: 'unequip', actor: 'pim', slot: 'ring1' },
    ]);
    expect(commandsForDrop(item({ from: { owner: 'pim', equipped: 'ring1' } }), 'pim', { slot: 'ring1' })).toEqual([]);
  });
});

describe('кости с историей', () => {
  it('урон в журнале связывается с броском атаки по той же цели', () => {
    const s = createMockSession('aoe');
    const lines = s.vm.combatLog();
    const links = damageRollLinks(lines);
    const dmg = lines.filter((l) => l.kind === 'damage');
    expect(dmg.length).toBeGreaterThan(0);
    expect(links.size).toBeGreaterThan(0);
    for (const l of dmg) {
      const rollId = links.get(l.id);
      if (!rollId) continue;
      const roll = lines.find((x) => x.roll?.id === rollId)?.roll;
      expect(roll?.kind === 'attack' ? roll.against : roll?.who).toBe(l.target);
    }
    expect(shortRollId('roll-52-bwtrc0')).toMatch(/52/);
  });

  it('показывает только последний исход спасброска и отличает потерю концентрации от замены', () => {
    const t = createT('ru');
    const roll = {
      id: 'save-1',
      kind: 'save',
      who: 'pim',
      mode: 'normal',
      d20: [4],
      kept: 4,
      mods: [],
      total: 4,
      outcome: 'failure',
    } as const;
    const floats = floatsFromEvents(
      [
        { seq: 1, t: 'roll', roll: { ...roll, d20: [4], mods: [] } },
        { seq: 2, t: 'roll', roll: { ...roll, d20: [17], kept: 17, total: 17, mods: [], outcome: 'success' } },
        { seq: 3, t: 'concentration', who: 'pim', op: 'end', actionId: 'bless' },
        { seq: 4, t: 'concentration', who: 'pim', op: 'start', actionId: 'haste' },
        { seq: 5, t: 'concentration', who: 'pim', op: 'end', actionId: 'haste' },
      ],
      t,
    );
    expect(floats.map((f) => f.text)).toEqual(['Спасся', 'Концентрация сорвана']);
    const saves = floatsFromEvents(
      [
        { seq: 6, t: 'roll', roll: { ...roll, d20: [4], mods: [] } },
        { seq: 7, t: 'resource', who: 'pim', res: 'legendaryResistance', delta: -1 },
        { seq: 8, t: 'roll', roll: { ...roll, id: 'later', d20: [4], mods: [] } },
      ],
      t,
    );
    expect(saves.map((f) => [f.text, f.tone])).toEqual([
      ['Лег. сопротивление!', 'reaction'],
      ['Не спасся', 'failure'],
    ]);
  });

  it('числа урона из пакета событий несут тип, крит и id броска', () => {
    const t = createT('ru');
    const roll = {
      id: 'roll-1',
      kind: 'attack' as const,
      who: 'pim',
      against: 'bandit2',
      mode: 'normal' as const,
      d20: [20],
      kept: 20,
      mods: [],
      total: 25,
      target: { kind: 'AC' as const, value: 12 },
      outcome: 'critSuccess' as const,
    };
    const events = [
      { seq: 1, t: 'roll', roll },
      { seq: 2, t: 'damage', target: 'bandit2', source: 'pim', amount: 12, type: 'fire', crit: true, parts: [] },
    ] as unknown as GameEvent[];
    const floats = floatsFromEvents(events, t);
    expect(floats).toContainEqual(
      expect.objectContaining({ entity: 'bandit2', kind: 'damage', type: 'fire', crit: true, rollId: 'roll-1' }),
    );
  });
});

describe('UX-5: объяснение реакции', () => {
  it('Щит: КД, ячейка, реакция и исход атаки из данных контента', () => {
    const base = createMockSession('combat');
    const prompt: ReactionPrompt = {
      id: 'p1',
      who: 'pim',
      reaction: 'shield',
      window: 'afterRoll',
      trigger: {
        actor: 'corvin',
        target: 'pim',
        roll: {
          id: 'r1',
          kind: 'attack',
          who: 'corvin',
          against: 'pim',
          mode: 'normal',
          d20: [9],
          kept: 9,
          mods: [],
          total: 14,
          target: { kind: 'AC', value: 11 },
          outcome: 'success',
        },
      },
      options: ['1', '2'],
    } as ReactionPrompt;
    const session: GameSession = { ...base, getState: () => ({ ...base.getState(), pendingReaction: prompt }) };
    const vm = reactionPromptVM(session);
    expect(vm).not.toBeNull();
    const t = createT('ru', base.content.loc as never);
    const text = vm?.changes.map((c) => t(c)).join(' · ') ?? '';
    expect(text).toMatch(/КД 11 → 16/);
    expect(text).toMatch(/реакция 1 → 0/);
    expect(vm?.outcome).toBe('miss');
    expect(vm?.options).toHaveLength(2);
    expect(vm?.policy).toBe('ask');
    expect(reactionPromptVM(base)).toBeNull();
    prompt.reaction = 'counterspell';
    prompt.trigger = { actor: 'corvin', action: 'magicMissile', slotLevel: 8 };
    const shield = base.content.reactions.shield;
    if (!shield) throw Error();
    const counter = {
      ...base.content,
      reactions: { ...base.content.reactions, counterspell: { ...shield, id: 'counterspell' } },
    };
    expect(t(reactionPromptVM({ ...session, content: counter })?.trigger ?? '')).toContain('круг VIII');
  });

  it('различает «Пропустить сейчас» и «Всегда пропускать» в ru/en и даёт превью урона для Адского возмездия', () => {
    expect(UI_STRINGS.ru['ui.reaction.decline']).not.toBe(UI_STRINGS.ru['ui.reaction.policy.off']);
    expect(UI_STRINGS.en['ui.reaction.decline']).not.toBe(UI_STRINGS.en['ui.reaction.policy.off']);

    const base = createMockSession('combat');
    const hellish = (base.content.reactions.hellishRebuke ?? {
      id: 'hellishRebuke',
      name: 'ui.reaction.title',
      desc: 'ui.reaction.title',
      window: 'afterDamage' as const,
      scope: 'self' as const,
      cost: [{ res: 'reaction', amount: 1 }],
      prompt: 'ask' as const,
      do: [
        {
          e: 'save' as const,
          who: 'attacker' as const,
          ability: 'dex' as const,
          dc: 13,
          onFail: [{ e: 'damage' as const, to: 'attacker' as const, amount: { dice: '2d10' }, type: 'fire' as const }],
          onSuccess: [
            {
              e: 'damage' as const,
              to: 'attacker' as const,
              amount: { half: { dice: '2d10' } },
              type: 'fire' as const,
            },
          ],
        },
      ],
    }) as GameSession['content']['reactions'][string];
    const prompt: ReactionPrompt = {
      id: 'p-hr',
      who: 'pim',
      reaction: 'hellishRebuke',
      window: 'afterDamage',
      trigger: { actor: 'corvin', target: 'pim' },
    } as ReactionPrompt;
    const session: GameSession = {
      ...base,
      content: { ...base.content, reactions: { ...base.content.reactions, hellishRebuke: hellish } },
      getState: () => ({ ...base.getState(), pendingReaction: prompt }),
    };
    const vm = reactionPromptVM(session);
    expect(vm?.effect).toBeDefined();
    expect(vm?.effect?.damageType).toBe('fire');
    const t = createT('ru', base.content.loc as never);
    expect(vm?.effect ? t(vm.effect.text) : '').toContain('2d10');
  });

  it('hellishRebuke с таблицей hellishRebukeDice подставляет 2d10/3d10/4d10 вместо сырого имени таблицы', () => {
    const base = createMockSession('combat');
    const hellishTable = {
      id: 'hellishRebukeDice',
      points: [
        { at: 0, value: '2d10' },
        { at: 2, value: '3d10' },
        { at: 3, value: '4d10' },
      ],
    };
    const hellish: GameSession['content']['reactions'][string] = {
      id: 'hellishRebuke',
      name: 'ui.reaction.title',
      description: 'ui.reaction.title',
      window: 'afterDamage',
      scope: 'self',
      if: { p: 'relation', a: 'self', b: 'attacker', is: 'enemy' },
      minSlotLevel: 1,
      cost: [{ res: 'reaction', amount: 1 }],
      prompt: 'ask',
      source: 'SRD 5.2.1',
      license: 'CC-BY-4.0',
      do: [
        {
          e: 'save',
          who: 'attacker',
          ability: 'dex',
          dc: 12,
          onFail: [
            {
              e: 'damage',
              to: 'attacker',
              amount: { table: 'hellishRebukeDice', by: 'slotLevel' },
              type: 'fire',
            },
          ],
          onSuccess: [
            {
              e: 'damage',
              to: 'attacker',
              amount: { half: { table: 'hellishRebukeDice', by: 'slotLevel' } },
              type: 'fire',
            },
          ],
        },
      ],
    };
    const makeSession = (options?: string[], includeTable = true): GameSession => {
      const prompt: ReactionPrompt = {
        id: 'p-hr-table',
        who: 'pim',
        reaction: 'hellishRebuke',
        window: 'afterDamage',
        trigger: { actor: 'corvin', target: 'pim' },
        ...(options ? { options } : {}),
      } as ReactionPrompt;
      return {
        ...base,
        content: {
          ...base.content,
          reactions: { ...base.content.reactions, hellishRebuke: hellish },
          scaleTables: includeTable
            ? { ...base.content.scaleTables, hellishRebukeDice: hellishTable }
            : Object.fromEntries(
                Object.entries(base.content.scaleTables ?? {}).filter(([k]) => k !== 'hellishRebukeDice'),
              ),
        },
        getState: () => ({ ...base.getState(), pendingReaction: prompt }),
      };
    };

    const t = createT('ru', base.content.loc as never);
    const vm1 = reactionPromptVM(makeSession(['1', '2', '3']));
    expect(vm1?.effect ? t(vm1.effect.text) : '').toContain('2d10');
    expect(vm1?.effect ? t(vm1.effect.text) : '').not.toContain('hellishRebukeDice');
    expect(vm1?.options[0]?.effect ? t(vm1.options[0].effect.text) : '').toContain('2d10');
    expect(vm1?.options[1]?.effect ? t(vm1.options[1].effect.text) : '').toContain('3d10');
    expect(vm1?.options[2]?.effect ? t(vm1.options[2].effect.text) : '').toContain('4d10');

    const vmSlotPrefix = reactionPromptVM(makeSession(['slot:2', 'slot:3']));
    expect(vmSlotPrefix?.effect ? t(vmSlotPrefix.effect.text) : '').toContain('3d10');
    expect(vmSlotPrefix?.options[1]?.effect ? t(vmSlotPrefix.options[1].effect.text) : '').toContain('4d10');

    const vmMissing = reactionPromptVM(makeSession(['1', '2'], false));
    expect(vmMissing?.effect).toBeUndefined();
    expect(vmMissing?.options[0]?.effect).toBeUndefined();
  });

  it('базовые действия и заклинания получают узнаваемые и различные глифы', () => {
    expect(glyphFor('meleeAttack')).toBe('sword');
    expect(glyphFor('rangedAttack')).toBe('bow');
    expect(glyphFor('burningHands')).toBe('burningFan');
    expect(glyphFor('fireBolt')).toBe('fireball');
    expect(glyphFor('dash')).toBe('wingedBoot');
    expect(glyphFor('disengage')).toBe('disengage');
    expect(glyphFor('dodge')).toBe('dodge');
    expect(glyphFor('hide')).toBe('stealth');
    expect(glyphFor('shove')).toBe('shove');
    expect(glyphFor('drinkPotion')).toBe('flask');
    expect(glyphFor('shield')).toBe('shieldPlus');
    expect(glyphFor('steadyAim')).toBe('crosshair');
    expect(glyphFor('tripAttack')).toBe('trip');
    expect(glyphFor('riposte')).toBe('riposte');
  });
});
