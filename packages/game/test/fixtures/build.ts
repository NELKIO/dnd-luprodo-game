/**
 * Генератор контрольных точек среза (`src/mock/recorded/*.json`): сюжет проигрывается временным движком
 * MockSession с заданными d20 (остальные кости — из RNG состояния). Обновить файлы:
 * `UPDATE_FIXTURES=1 pnpm --filter @luprodo/game exec vitest run test/fixtures/generate.test.ts`.
 *
 * Сюжет: отряд у ворот → Хорвен даёт задание (Проницательность — намёк на засаду) → двор → главарь Корвин
 * у арки → Убеждение (провал, переброс вдохновением — провал) → засада: скелеты из оссуария → раунд 1 →
 * Burning Hands в раунде 2 → бой доигран (сокращено правкой состояния) → Ильвера вскрывает сундук →
 * Щит наставника Кайрену → итоги и повышение до 4-го уровня.
 *
 * Точки `inventory` и `end` — **синтетические** (контракты §10 требуют воспроизведения командами): конец боя
 * и финал сцены заданы правкой состояния (`Story.edit`), `note` называет пропущенные шаги. A7 перезапишет их
 * настоящим проигрыванием.
 */
import { trialCourtyard } from '@luprodo/content/packs/campaign-stage0/maps/trialCourtyard';
import type { Command, EntityId, GameEvent, GameState, TargetSpec } from '@luprodo/rules';
import { compileMap, createRng, DEFAULT_HOUSE_RULES } from '@luprodo/rules';
import { levelUpTo } from '../../src/client/common';
import { createMockContent } from '../../src/mock/content';
import { Draft, endConcentration, type MockCtx, mustApply, removeStatus } from '../../src/mock/engine';
import { addItem, spawnCreature } from '../../src/mock/world';
import type { CheckpointId, RecordedFixture } from '../../src/types';

export const FIXTURE_SEED = 'luprodo-stage0-9';
/** Локальный игрок (этап 0 — один). */
export const PLAYER = 'p1';
const HEROES = ['kairen', 'ilvera', 'tamir', 'pim'];
/** Опыт отряда до испытания: середина 3-го уровня (2024: 4-й — с 2700). */
const START_XP = 2480;
const START_GOLD = 18;
const CHEST_LOOT = ['mentorShield', 'ringOfResolve', 'potionOfHealing', 'potionOfHealing', 'trialSeal', 'coinPouch'];
/** Награда экзаменатора за пройденное испытание (сцены финала в контенте ещё нет — её проигрывает A7). */
const TRIAL_REWARD_XP = 50;

const v = (x: number, y: number, z: number) => ({ x, y, z });
const json = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

function initialState(ctx: MockCtx, seed: string): GameState {
  const s: GameState = {
    version: 1,
    rng: createRng(seed),
    seq: 0,
    mode: 'exploration',
    houseRules: { ...DEFAULT_HOUSE_RULES },
    mapId: trialCourtyard.id,
    props: {},
    hazards: [],
    entities: {},
    party: { members: [...HEROES], leader: 'kairen', groups: [[...HEROES]] },
    items: {},
    flags: { 'party.gold': START_GOLD },
    xp: START_XP,
  };
  for (const sp of trialCourtyard.spawns.filter((x) => !x.hidden)) {
    s.entities[sp.id] = spawnCreature(s, ctx.content, sp, sp.faction === 'party' ? PLAYER : 'ai');
  }
  const chest = trialCourtyard.props.find((p) => p.id === 'chest_trial');
  s.props.chest_trial = { ...chest?.state, lootIds: CHEST_LOOT.map((defId) => addItem(s, 'chest_trial', defId)) };
  return s;
}

type Step = RecordedFixture['script'][number];

class Story {
  state: GameState;
  log: GameEvent[] = [];
  constructor(
    readonly ctx: MockCtx,
    readonly seed: string,
  ) {
    this.state = initialState(ctx, seed);
  }

  /** Команда сюжета; `d20` — значения d20 по порядку бросков (все должны быть израсходованы). */
  run(cmd: Command, d20?: number[]): GameEvent[] {
    const queue = d20 ? [...d20] : undefined;
    const r = mustApply(this.state, cmd, { ...this.ctx, ...(queue ? { forceD20: queue } : {}) });
    if (queue && queue.length > 0) throw new Error(`build: лишние d20 [${queue.join(', ')}] в ${JSON.stringify(cmd)}`);
    this.state = r.state;
    this.log.push(...r.events);
    return r.events;
  }

  /** Шаг сценария контрольной точки (история продолжается после него). */
  record(script: Step[], cmd: Command, d20?: number[]): void {
    script.push({ cmd: structuredClone(cmd), events: structuredClone(this.run(cmd, d20)) });
  }

  /** Сокращение сюжета правкой состояния (события — через черновик движка). */
  edit(fn: (d: Draft) => void): void {
    const d = new Draft(structuredClone(this.state), this.ctx);
    fn(d);
    this.state = d.s;
    this.log.push(...d.events);
  }

  snapshot(cp: CheckpointId, note: string, extra: Pick<RecordedFixture, 'input' | 'ui'> = {}): RecordedFixture {
    return {
      cp,
      note,
      seed: this.seed,
      state: structuredClone(this.state),
      log: structuredClone(this.log),
      ...extra,
      script: [],
    };
  }

  /** Ход существа в бою: команды по порядку, затем конец хода. */
  turn(actor: EntityId, steps: [Command, number[]?][]): void {
    for (const [cmd, d20] of steps) this.run(cmd, d20);
    this.run({ t: 'endTurn', actor });
  }
}

const move = (actor: EntityId, x: number, z: number, y = 0): Command => ({ t: 'moveTo', actor, dest: v(x, y, z) });
const act = (actor: EntityId, action: string, targets: TargetSpec): Command => ({
  t: 'useAction',
  actor,
  action,
  targets,
});
const at = (...entities: EntityId[]): TargetSpec => ({ entities });

/** Весь сюжет с данным сидом (сид подобран так, чтобы кости урона смотрелись естественно). */
export function buildAll(seed = FIXTURE_SEED): Record<CheckpointId, RecordedFixture> {
  const content = createMockContent();
  const ctx: MockCtx = { content, map: compileMap(trialCourtyard) };
  const s = new Story(ctx, seed);
  const out = {} as Record<CheckpointId, RecordedFixture>;

  // ─── start: задание у ворот, отряд вошёл во двор ───────────────────────────
  s.run({ t: 'interact', actor: 'kairen', target: { entity: 'horven' }, verb: 'talk' });
  s.run({ t: 'dialogueContinue' });
  s.run({ t: 'dialogueContinue' });
  s.run({ t: 'dialogueChoose', optionId: 'read' }, [14]); // Проницательность Кайрена: 14 + 1 = 15 ≥ 12
  s.run({ t: 'dialogueContinue' });
  s.run({ t: 'dialogueContinue' });
  s.run(move('kairen', 16.25, 6.25));
  const start = s.snapshot(
    'start',
    'Задание получено (намёк на засаду), отряд прошёл ворота и стоит во дворе строем.',
    {
      input: { selection: ['kairen'] },
    },
  );
  s.record(start.script, move('kairen', 16.25, 10.25));
  out.start = start;

  // ─── dialogue: главарь у арки, выбор подхода ───────────────────────────────
  s.run(move('kairen', 16.25, 15.25));
  s.run({ t: 'triggerZone', zoneId: 'leaderConfrontation', actor: 'kairen' });
  s.run({ t: 'dialogueContinue' });
  s.run({ t: 'dialogueContinue' });
  const dialogue = s.snapshot(
    'dialogue',
    'Корвин Гаст в проёме арки; выбор: убедить, запугать, обмануть или драться.',
    {
      input: { selection: ['kairen'] },
    },
  );
  s.record(dialogue.script, { t: 'dialogueChoose', optionId: 'persuade' }, [9]); // 9 + 1 = 10 < 15
  out.dialogue = dialogue;

  // ─── roll: проверка Убеждения провалена, доступен переброс вдохновением ─────
  const roll = s.snapshot(
    'roll',
    'Убеждение Сл 15 провалено (10); у Кайрена есть героическое вдохновение для переброса.',
    {
      input: { selection: ['kairen'] },
    },
  );
  s.record(roll.script, { t: 'useInspiration' }, [6]); // переброс: 6 + 1 = 7 — снова провал
  s.record(roll.script, { t: 'dialogueContinue' });
  out.roll = roll;

  // ─── combat: засада, раунд 1, ход волшебника ───────────────────────────────
  // Инициатива: отряд — kairen, ilvera, tamir, pim; враги в засаде бросают с преимуществом (по 2 d20).
  s.run({ t: 'dialogueContinue' }, [11, 9, 8, 17, 14, 9, 9, 3, 9, 7, 13, 8, 11, 4, 3, 2, 2, 1]);
  const combat = s.snapshot(
    'combat',
    'Засада: скелеты поднялись из оссуария. Раунд 1, ход Пима (инициатива 18); разведчица на галерее.',
    {
      input: { selection: ['pim'], actor: 'pim' },
    },
  );
  s.record(combat.script, move('pim', 18.75, 13.25));
  s.record(combat.script, act('pim', 'fireBolt', at('bandit2')), [14]);
  s.record(combat.script, { t: 'endTurn', actor: 'pim' });
  out.combat = combat;

  // ─── aoe: раунд 2, волшебник целится Burning Hands ─────────────────────────
  s.turn('corvin', [[move('corvin', 16.25, 16.75)], [act('corvin', 'multiattack', at('kairen')), [12, 16]]]);
  s.turn('wolf', [[move('wolf', 19.25, 14.75)], [act('wolf', 'bite', at('pim')), [6]]]);
  s.turn('ilvera', [[act('ilvera', 'rangedAttack', at('lissa')), [15]]]);
  s.turn('lissa', [[act('lissa', 'multiattack', at('tamir')), [13, 5, 4, 9]]]); // с галереи — преимущество
  s.turn('kairen', [[act('kairen', 'meleeAttack', at('corvin')), [15]]]);
  s.turn('bandit1', [[move('bandit1', 13.75, 15.75)], [act('bandit1', 'meleeAttack', at('ilvera')), [8]]]);
  s.turn('bandit2', [[move('bandit2', 20.25, 14.25)], [act('bandit2', 'meleeAttack', at('pim')), [13]]]);
  s.turn('tamir', [[act('tamir', 'bless', at('kairen', 'ilvera', 'pim'))]]);
  s.turn('skeleton1', [[act('skeleton1', 'rangedAttack', at('tamir')), [7]]]);
  s.turn('skeleton2', [[move('skeleton2', 17.75, 16.75)], [act('skeleton2', 'meleeAttack', at('kairen')), [3]]]);
  const cone = v(20.5, 0, 15.75);
  const aoe = s.snapshot(
    'aoe',
    'Раунд 2, ход Пима: таргетинг Burning Hands — в конусе бандит и волк, союзники вне шаблона.',
    {
      input: { selection: ['pim'], actor: 'pim', action: { action: 'burningHands' }, hover: { point: cone } },
    },
  );
  s.record(aoe.script, act('pim', 'burningHands', { point: cone }));
  s.record(aoe.script, { t: 'endTurn', actor: 'pim' });
  out.aoe = aoe;

  // ─── inventory: бой окончен, сундук вскрыт ─────────────────────────────────
  s.edit((d) => {
    // Синтетика: оставшиеся враги побеждены (журнал — без промежуточных раундов).
    const enemies = Object.values(d.s.entities).filter((c) => c.faction === 'hostile');
    for (const c of enemies) {
      if (c.life.state === 'dead') continue;
      c.hp.current = 0;
      c.life.state = 'dead';
      d.emit({ t: 'life', who: c.id, state: 'dead' });
    }
    for (const id of d.s.party.members) endConcentration(d, id);
    for (const c of Object.values(d.s.entities)) for (const st of [...c.statuses]) removeStatus(d, c.id, st.id);
    d.s.mode = 'exploration';
    delete d.s.combat;
    d.emit({ t: 'combatEnded', result: 'victory' });
    // Опыт за бой — XP стат-блоков всех врагов поровну на отряд (2024).
    const enemyXp = enemies.reduce((sum, c) => sum + (content.creatures[c.templateId]?.xp ?? 0), 0);
    const xp = Math.floor(enemyXp / d.s.party.members.length);
    d.s.xp += xp;
    d.emit({ t: 'xp', amount: xp, total: d.s.xp });
  });
  s.run(move('ilvera', 17.25, 25.25));
  s.run({ t: 'interact', actor: 'ilvera', target: { prop: 'chest_trial' }, verb: 'pickLock' }, [12]); // 12 + 7 = 19 ≥ 13
  const inventory = s.snapshot(
    'inventory',
    'Синтетическая точка: конец боя задан правкой состояния. Пропущено: остаток боя после хода Пима в раунде 2 — ' +
      'гибель оставшихся врагов, снятие концентрации и состояний, конец боя, опыт (XP стат-блоков врагов поровну ' +
      'на отряд). Дальше по движку: Ильвера вскрыла сундук испытания; открыт инвентарь Кайрена с сундуком.',
    {
      input: { selection: ['kairen'] },
      ui: { inventory: { owner: 'kairen', container: { prop: 'chest_trial' } } },
    },
  );
  s.record(inventory.script, {
    t: 'transferItem',
    itemId: 'chest_trial.mentorShield',
    from: { prop: 'chest_trial' },
    to: 'kairen',
  });
  s.record(inventory.script, { t: 'equip', actor: 'kairen', itemId: 'chest_trial.mentorShield', slot: 'offHand' });
  out.inventory = inventory;

  // ─── end: добыча разобрана, испытание пройдено ─────────────────────────────
  const chest = { prop: 'chest_trial' };
  s.run({ t: 'transferItem', itemId: 'chest_trial.ringOfResolve', from: chest, to: 'tamir' });
  s.run({ t: 'equip', actor: 'tamir', itemId: 'chest_trial.ringOfResolve', slot: 'ring1' });
  s.run({ t: 'transferItem', itemId: 'chest_trial.potionOfHealing', from: chest, to: 'pim' });
  s.run({ t: 'transferItem', itemId: 'chest_trial.potionOfHealing.2', from: chest, to: 'ilvera' });
  s.run({ t: 'transferItem', itemId: 'chest_trial.trialSeal', from: chest, to: 'kairen' });
  s.run({ t: 'transferItem', itemId: 'chest_trial.coinPouch', from: chest, to: 'kairen' });
  s.edit((d) => {
    d.s.flags.trialPassed = true;
    d.emit({ t: 'flag', key: 'trialPassed', value: true });
    d.s.xp += TRIAL_REWARD_XP;
    d.emit({ t: 'xp', amount: TRIAL_REWARD_XP, total: d.s.xp });
    for (const id of d.s.party.members) {
      const c = d.s.entities[id];
      const level = c && levelUpTo(d.s, c);
      if (level) d.emit({ t: 'levelUpAvailable', who: id, level });
    }
    d.s.mode = 'ended';
    d.emit({ t: 'sceneEnded', outcome: 'trialPassed' });
  });
  out.end = s.snapshot(
    'end',
    'Синтетическая точка: финал сцены задан правкой состояния. Пропущено: разговор с Хорвеном об итогах ' +
      '(диалога ещё нет) — флаг trialPassed, награда за испытание, предложения повышения по порогу опыта, конец ' +
      'сцены. До этого по движку: добыча разобрана, Щит наставника на Кайрене.',
    {
      input: { selection: ['kairen'] },
      ui: { endScreen: true },
    },
  );

  return json(out);
}

let cache: Record<CheckpointId, RecordedFixture> | undefined;

/** Контрольная точка, как её записывает генератор (JSON-нормализованная копия). */
export function buildFixture(cp: CheckpointId): RecordedFixture {
  cache ??= buildAll();
  return structuredClone(cache[cp]);
}
