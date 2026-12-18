/**
 * Сцены галереи UI: контрольная точка MockSession + открытые окна + подготовка ввода. Сцена «Реакция» подменяет
 * `getState` демонстрационным `pendingReaction` (Mock-движок окна реакций не открывает).
 */
import { type CheckpointId, createMockSession, type GameSession } from '@luprodo/game';
import type { GameState, ReactionPrompt } from '@luprodo/rules';
import type { UiWindows } from '@luprodo/ui';

export interface Scene {
  id: string;
  label: { ru: string; en: string };
  cp: CheckpointId;
  windows?: UiWindows;
  prepare?(s: GameSession): void;
  wrap?(s: GameSession): GameSession;
}

const DEMO_REACTION: ReactionPrompt = {
  id: 'demo-shield',
  who: 'pim',
  reaction: 'shield',
  window: 'afterRoll',
  trigger: {
    actor: 'corvin',
    target: 'pim',
    action: 'meleeAttack',
    roll: {
      id: 'roll-demo-corvin',
      kind: 'attack',
      who: 'corvin',
      against: 'pim',
      ability: 'str',
      mode: 'normal',
      d20: [9],
      kept: 9,
      mods: [
        { label: 'rules.ability.str', value: 3 },
        { label: 'rules.roll.proficiency', value: 2 },
      ],
      total: 14,
      target: { kind: 'AC', value: 13 },
      outcome: 'success',
    } as NonNullable<ReactionPrompt['trigger']['roll']>,
  },
  options: ['1', '2'],
};

/** Сессия с демонстрационным окном реакции: ответ `reaction` закрывает окно, остальное идёт в базовую сессию. */
export function withDemoReaction(base: GameSession): GameSession {
  let open = true;
  let cacheFor: Readonly<GameState> | null = null;
  let cached: Readonly<GameState> | null = null;
  const subs = new Set<(s: GameState) => void>();
  const getState = (): Readonly<GameState> => {
    const s = base.getState();
    if (!open) return s;
    if (cacheFor !== s || !cached) {
      cacheFor = s;
      cached = { ...s, pendingReaction: DEMO_REACTION };
    }
    return cached;
  };
  return {
    ...base,
    getState,
    subscribe(fn) {
      subs.add(fn);
      const off = base.subscribe(fn);
      return () => {
        subs.delete(fn);
        off();
      };
    },
    send(cmd) {
      if (cmd.t === 'reaction' && open) {
        open = false;
        const st = getState() as GameState;
        for (const fn of subs) fn(st);
        return { ok: true, state: st, events: [] };
      }
      return base.send(cmd);
    },
  };
}

export const SCENES: Scene[] = [
  { id: 'start', label: { ru: 'Старт', en: 'Start' }, cp: 'start' },
  { id: 'dialogue', label: { ru: 'Диалог', en: 'Dialogue' }, cp: 'dialogue' },
  { id: 'roll', label: { ru: 'Бросок', en: 'Roll' }, cp: 'roll' },
  { id: 'combat', label: { ru: 'Бой', en: 'Combat' }, cp: 'combat' },
  {
    id: 'target',
    label: { ru: 'Прицел', en: 'Targeting' },
    cp: 'combat',
    prepare: (s) => {
      s.input.beginAction({ action: 'fireBolt' }, 'pim');
      s.input.pointerMove({ entity: 'bandit2' });
    },
  },
  { id: 'aoe', label: { ru: 'Площадь', en: 'AoE' }, cp: 'aoe' },
  { id: 'reaction', label: { ru: 'Реакция', en: 'Reaction' }, cp: 'combat', wrap: withDemoReaction },
  { id: 'inventory', label: { ru: 'Инвентарь', en: 'Inventory' }, cp: 'inventory' },
  { id: 'sheet', label: { ru: 'Лист', en: 'Sheet' }, cp: 'combat', windows: { sheet: 'pim' } },
  {
    id: 'levelup',
    label: { ru: 'Уровень', en: 'Level up' },
    cp: 'end',
    windows: { levelUp: 'kairen', endScreenDismissed: true },
  },
  { id: 'end', label: { ru: 'Итоги', en: 'End' }, cp: 'end' },
  { id: 'pause', label: { ru: 'Пауза', en: 'Pause' }, cp: 'combat', windows: { pause: true } },
  {
    id: 'settings',
    label: { ru: 'Настройки', en: 'Settings' },
    cp: 'combat',
    windows: { pause: true, settings: true },
  },
  { id: 'menu', label: { ru: 'Меню', en: 'Menu' }, cp: 'start', windows: { mainMenu: true } },
];

export function createSceneSession(scene: Scene): GameSession {
  const s = createMockSession(scene.cp);
  const out = scene.wrap ? scene.wrap(s) : s;
  scene.prepare?.(out);
  return out;
}
