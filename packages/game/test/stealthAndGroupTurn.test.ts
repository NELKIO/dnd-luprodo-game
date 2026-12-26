import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import {
  applyCommand,
  applyStatus,
  compileMap,
  createRng,
  DEFAULT_HOUSE_RULES,
  type GameState,
  newTurnState,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { chooseAiCommand } from '../src/ai/brain';
import { ownsCommand } from '../src/control';
import { createSession } from '../src/session';

function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Missing test fixture');
  return value;
}

const v = (x: number, y: number, z: number) => ({ x, y, z });

describe('ИИ, конусы обзора, переключение блока инициативы и прыжок (@luprodo/game)', () => {
  const bundle = loadBundle(STAGE0_PACKS);

  function arenaState(rogueHidden: boolean, includeVisibleAlly: boolean) {
    const map = compileMap({
      id: 'stealth-arena',
      name: 'arena',
      size: { w: 20, d: 20 },
      cell: 0.5,
      brushes: [{ id: 'pillar', kind: 'pillar', min: v(9, 0, 9), max: v(11, 3, 11), material: 'stone' }],
      props: [],
      spawns: [],
      zones: [],
      lighting: { timeOfDay: 'day' },
    });
    const state: GameState = {
      version: 1,
      rng: createRng('stealth-ai-seed'),
      seq: 0,
      mode: 'combat',
      houseRules: { ...DEFAULT_HOUSE_RULES },
      mapId: map.def.id,
      props: {},
      hazards: [],
      entities: {
        bandit: {
          id: 'bandit',
          templateId: 'bandit',
          name: { text: 'Bandit' },
          faction: 'hostile',
          controller: 'ai',
          pos: v(5, 0, 5),
          facing: 0,
          size: 'medium',
          abilities: { str: 12, dex: 12, con: 12, int: 10, wis: 10, cha: 10 },
          classes: [],
          hp: { current: 20, max: 20, temp: 0 },
          resources: {},
          statuses: [],
          features: [],
          actions: ['meleeAttack', 'rangedAttack', 'search', 'dodge', 'dash'],
          reactions: ['opportunityAttack'],
          proficiencies: { saves: [], skills: {}, weapons: ['simple', 'martial'], armor: ['light'] },
          equipment: { mainHand: 'scimitar1' },
          inventory: [],
          life: { state: 'alive', deathSaves: { s: 0, f: 0 } },
          reactionPolicy: {},
          modelKey: 'bandit',
        },
        rogue: {
          id: 'rogue',
          templateId: 'ilvera',
          name: { text: 'Riya' },
          faction: 'party',
          controller: 'p1',
          pos: v(6, 0, 5),
          facing: Math.PI,
          size: 'medium',
          abilities: { str: 10, dex: 16, con: 12, int: 12, wis: 10, cha: 10 },
          classes: [{ classId: 'rogue', level: 3 }],
          hp: { current: 24, max: 24, temp: 0 },
          resources: {},
          statuses: [],
          features: ['sneakAttack'],
          actions: ['meleeAttack', 'hide', 'cunningHide', 'jump'],
          reactions: ['opportunityAttack'],
          proficiencies: { saves: ['dex'], skills: { stealth: 2 }, weapons: ['simple', 'martial'], armor: ['light'] },
          equipment: { mainHand: 'rapier1' },
          inventory: [],
          life: { state: 'alive', deathSaves: { s: 0, f: 0 } },
          reactionPolicy: {},
          modelKey: 'rogue',
        },
      },
      party: { members: ['rogue'], leader: 'rogue', groups: [['rogue']], gold: 0 },
      items: {
        scimitar1: { id: 'scimitar1', defId: 'scimitar' },
        rapier1: { id: 'rapier1', defId: 'rapier' },
      },
      flags: {},
      xp: 0,
    };
    if (includeVisibleAlly) {
      state.entities.fighter = {
        ...structuredClone(required(state.entities.rogue)),
        id: 'fighter',
        templateId: 'kairen',
        name: { text: 'Airen' },
        pos: v(5, 0, 6.5),
        classes: [{ classId: 'fighter', level: 3 }],
        actions: ['meleeAttack', 'jump'],
      };
      state.party.members.push('fighter');
    }
    const order = Object.keys(state.entities).map((entityId, i) => ({
      entityId,
      initiative: 20 - i,
      tiebreak: 0,
    }));
    state.combat = { round: 1, index: 0, order, turn: newTurnState(state, 'bandit', bundle) };
    if (rogueHidden) {
      applyStatus(state, 'rogue', 'hidden', { sourceId: 'rogue', params: { stealthRoll: 22 } }, bundle, []);
    }
    return { state, map };
  }

  it('ИИ не атакует спрятавшегося плута и не зависает, когда все враги скрыты', () => {
    // 1. Есть видимый союзник + скрытый плут: ИИ бьёт видимого союзника, НИКОГДА скрытого плута!
    const withAlly = arenaState(true, true);
    const cmd1 = chooseAiCommand(withAlly.state, 'bandit', bundle, withAlly.map);
    expect(cmd1.t).toBe('useAction');
    if (cmd1.t === 'useAction') {
      expect(cmd1.targets.entities).toEqual(['fighter']);
      expect(cmd1.targets.entities).not.toContain('rogue');
    }

    // 2. Все противники скрыты: ИИ не атакует плута и корректно завершает ход (search / патруль / dodge / endTurn)
    const onlyHidden = arenaState(true, false);
    // Ставим плута за колонну, чтобы патруль не столкнулся случайно вплотную
    required(onlyHidden.state.entities.rogue).pos = v(10, 0, 14);
    let cur = onlyHidden.state;
    let steps = 0;
    while (cur.combat?.turn.actorId === 'bandit' && steps < 10) {
      const cmd = chooseAiCommand(cur, 'bandit', bundle, onlyHidden.map);
      if (cmd.t === 'useAction') {
        expect(cmd.targets.entities ?? []).not.toContain('rogue');
      }
      const res = applyCommand(cur, cmd, bundle, onlyHidden.map);
      expect(res.ok).toBe(true);
      if (!res.ok) break;
      cur = res.state;
      steps++;
    }
    expect(steps).toBeLessThan(10);
    expect(cur.combat?.turn.actorId).toBe('rogue');
  });

  it('overlay.visionCones включается по Shift (setVisionOverlay), при статусе hidden и при выборе hide/cunningHide', () => {
    const s = createSession({ checkpoint: 'combat', seed: '42', autoAi: false });
    try {
      const actor = s.input.actor;
      expect(actor).toBeDefined();

      // По умолчанию конусы выключены
      expect(s.input.overlay.visionCones).toBeUndefined();

      // 1. Зажата клавиша Shift → setVisionOverlay(true)
      s.input.setVisionOverlay?.(true);
      expect(s.input.overlay.visionCones?.length).toBeGreaterThan(0);
      expect(s.input.overlay.visionCones?.[0]?.points.length).toBeGreaterThanOrEqual(3);

      // Отпустили Shift → выключены
      s.input.setVisionOverlay?.(false);
      expect(s.input.overlay.visionCones).toBeUndefined();

      // 2. Выбор действия hide (или cunningHide) включает конусы обзора!
      const hideAction = s.content.actions.hide ? 'hide' : 'cunningHide';
      // На виду скрыться нельзя. Разворачиваем наблюдателей, не отключая их зрение.
      s.input.beginAction({ action: hideAction }, actor);
      expect(s.input.mode.kind).toBe('select');
      const unseen = structuredClone(s.getState());
      const hero = actor && unseen.entities[actor];
      if (!hero) throw new Error('Missing active hero');
      for (const observer of Object.values(unseen.entities))
        if (observer.faction === 'hostile')
          observer.facing = Math.atan2(observer.pos.x - hero.pos.x, observer.pos.z - hero.pos.z);
      s.debug.load(unseen);
      s.input.beginAction({ action: hideAction }, actor);
      expect(s.input.mode.kind).toBe('targeting');
      expect(s.input.overlay.visionCones?.length).toBeGreaterThan(0);
      s.input.cancel();
      expect(s.input.overlay.visionCones).toBeUndefined();

      // 3. Активный персонаж в статусе hidden → конусы всегда включены!
      const st = structuredClone(s.getState());
      applyStatus(st, hero.id, 'hidden', { sourceId: hero.id, params: { stealthRoll: 18 } }, s.content, []);
      s.debug.load(st);
      expect(s.input.overlay.visionCones?.length).toBeGreaterThan(0);
    } finally {
      s.dispose();
    }
  });

  it('клик по союзнику/портрету переключает активного бойца в общем блоке инициативы, а VM отдаёт inTurnGroup/canSwitchTurn/turnDone', () => {
    const s = createSession({ checkpoint: 'combat', seed: '42', autoAi: false });
    try {
      const st = structuredClone(s.getState());
      const combat = required(st.combat);
      const partyIds = st.party.members.filter((id) => st.entities[id]?.life.state === 'alive');
      const hostileIds = Object.values(st.entities)
        .filter((e) => e.faction === 'hostile' && e.life.state === 'alive')
        .map((e) => e.id);
      expect(partyIds.length).toBeGreaterThanOrEqual(2);
      const [first, second] = partyIds as [string, string];

      // Выстраиваем порядок: [first(p1), second(p1), hostile(ai), ...]
      combat.order = [
        { entityId: first, initiative: 20, tiebreak: 0 },
        { entityId: second, initiative: 19, tiebreak: 0 },
        ...hostileIds.map((id, i) => ({ entityId: id, initiative: 10 - i, tiebreak: 0 })),
      ];
      combat.index = 0;
      combat.turn = newTurnState(st, first, s.content);
      delete combat.groupTurns;
      delete combat.groupDone;
      s.debug.load(st);

      // ownsCommand разрешает switchTurnActor владельцу
      expect(
        ownsCommand(s.getState(), { t: 'switchTurnActor', actor: second }, required(st.entities[second]).controller),
      ).toBe(true);

      // ViewModels: оба в блоке, на second можно переключиться
      const p1 = s.vm.portrait(first);
      const p2 = s.vm.portrait(second);
      expect(p1?.inTurnGroup).toBe(true);
      expect(p1?.canSwitchTurn).toBeUndefined();
      expect(p2?.inTurnGroup).toBe(true);
      expect(p2?.canSwitchTurn).toBe(true);

      const ini = s.vm.initiative().entries;
      expect(ini.find((e) => e.entityId === second)?.canSwitchTurn).toBe(true);

      // Клик по портрету (selectEntity / select) переключает ход на second
      const shots: string[] = [];
      s.onEvents((events) => {
        for (const e of events) if (e.t === 'turnStarted') shots.push(e.actor);
      });
      s.input.selectEntity?.(second);
      expect(s.getState().combat?.turn.actorId).toBe(second);
      expect(shots).toEqual([second]);

      // Клик по фигурке союзника в 3D-мире (pointerDown вне targeting) возвращает ход на first
      const pos1 = required(s.getState().entities[first]).pos;
      s.input.pointerDown({ entity: first, point: pos1 }, 'left');
      expect(s.getState().combat?.turn.actorId).toBe(first);

      // Restoring a saved turn also emits exactly one presenter focus beat.
      expect(shots).toEqual([second, first]);

      // Завершаем ход first → turnDone = true для first, ход у second
      s.input.endTurn();
      expect(s.getState().combat?.turn.actorId).toBe(second);
      expect(s.vm.portrait(first)?.turnDone).toBe(true);
      expect(s.vm.portrait(first)?.canSwitchTurn).toBeUndefined();
      expect(s.vm.initiative().entries.find((e) => e.entityId === first)?.turnDone).toBe(true);
    } finally {
      s.dispose();
    }
  });

  it('реальные действия jump и jumpBonus из паков контента имеют эффект move с kind: "jump"', () => {
    expect(bundle.actions.jump?.outcomes.once?.[0]).toMatchObject({ e: 'move', kind: 'jump' });
    expect(bundle.actions.jumpBonus?.outcomes.once?.[0]).toMatchObject({ e: 'move', kind: 'jump' });

    const { state, map } = arenaState(false, true);
    const combat = required(state.combat);
    combat.index = 2;
    combat.turn = newTurnState(state, 'fighter', bundle);
    const dest = v(7.5, 0, 6.5);
    const res = applyCommand(
      state,
      { t: 'useAction', actor: 'fighter', action: 'jumpBonus', targets: { point: dest } },
      bundle,
      map,
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      const moved = res.events.filter((e) => e.t === 'moved');
      expect(moved[0]?.kind).toBe('jump');
    }
  });
});
