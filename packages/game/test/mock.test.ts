import { trialCourtyard } from '@luprodo/content/packs/campaign-stage0/maps/trialCourtyard';
import type { Command } from '@luprodo/rules';
import { compileMap, groundHeightAt, inArea, isGameState, queries } from '@luprodo/rules';
import { describe, expect, it, vi } from 'vitest';
import { createPresentationQueue } from '../src/client/presentation';
import { createMockContent } from '../src/mock/content';
import { FIXTURE_FILES, loadFixture } from '../src/mock/fixtures';
import { createMockSession } from '../src/mock/mockSession';
import { CHECKPOINT_IDS, type PresentationSink, type RecordedFixture, type UiIntent } from '../src/types';
import { buildFixture } from './fixtures/build';

const content = createMockContent();
const HEROES = ['kairen', 'ilvera', 'tamir', 'pim'];
const ENEMIES = ['corvin', 'bandit1', 'bandit2', 'wolf', 'lissa', 'skeleton1', 'skeleton2'];
const AMBUSH = ['skeleton1', 'skeleton2'];

/** Фейковые часы: сессия читает время только через них. */
function fakeClock(start = 0) {
  let now = start;
  return { now: () => now, advance: (ms: number) => (now += ms) };
}

describe('фикстуры контрольных точек', () => {
  it('есть все 7 точек, файл exploration.json — это точка start', () => {
    expect(Object.keys(FIXTURE_FILES).sort()).toEqual([...CHECKPOINT_IDS].sort());
    expect(FIXTURE_FILES.start).toBe('exploration');
  });

  it.each(CHECKPOINT_IDS)('%s: валидный GameState карты trialCourtyard', (cp) => {
    const fx = loadFixture(cp);
    expect(fx.cp).toBe(cp);
    expect(isGameState(fx.state)).toBe(true);
    expect(fx.state.mapId).toBe('trialCourtyard');
    for (const id of [...HEROES, 'horven']) expect(fx.state.entities[id]).toBeDefined();
    const present = ENEMIES.filter((id) => fx.state.entities[id]);
    const ambushed = ['combat', 'aoe', 'inventory', 'end'].includes(cp);
    expect(present).toEqual(ambushed ? ENEMIES : ENEMIES.filter((id) => !AMBUSH.includes(id)));
    expect(fx.state.party.members).toEqual(HEROES);
  });

  it.each(CHECKPOINT_IDS)('%s: файл совпадает с генератором test/fixtures/build.ts', (cp) => {
    expect(loadFixture(cp)).toEqual(buildFixture(cp));
  });

  it.each(CHECKPOINT_IDS)('%s: все стоят на поверхности карты, в проходимых клетках', (cp) => {
    const { state } = loadFixture(cp);
    const map = compileMap(trialCourtyard);
    for (const c of Object.values(state.entities)) {
      expect(c.pos.y, c.id).toBeCloseTo(groundHeightAt(map, c.pos.x, c.pos.z), 5);
      const cell = Math.floor(c.pos.z / 0.5) * map.cols + Math.floor(c.pos.x / 0.5);
      expect(map.walkable[cell], c.id).toBe(1);
    }
  });

  it('inventory и end — синтетические (правка состояния): note говорит это и называет пропущенное', () => {
    const synthetic = ['inventory', 'end'];
    for (const cp of CHECKPOINT_IDS) {
      const note = loadFixture(cp).note;
      if (synthetic.includes(cp)) expect(note, cp).toMatch(/^Синтетическая точка[\s\S]*Пропущено: \S/);
      else expect(note, cp).not.toMatch(/Синтетическ/);
    }
  });

  it('inventory: опыт за бой — сумма XP стат-блоков врагов поровну на отряд', () => {
    const fx = loadFixture('inventory');
    const xpOf = (id: string) => content.creatures[fx.state.entities[id]?.templateId ?? '']?.xp ?? 0;
    const share = Math.floor(ENEMIES.reduce((sum, id) => sum + xpOf(id), 0) / HEROES.length);
    expect(share).toBeGreaterThan(0);
    expect(fx.log.filter((e) => e.t === 'xp')).toEqual([expect.objectContaining({ amount: share })]);
    expect(fx.state.xp).toBe(loadFixture('aoe').state.xp + share);
  });

  it('стат-блоки 2024 и персонажи 3-го уровня — по правилам (rules/queries)', () => {
    const { state } = loadFixture('start');
    const ac = (id: string) => queries.ac(state, id, content);
    expect([ac('kairen'), ac('ilvera'), ac('tamir'), ac('pim')]).toEqual([19, 14, 15, 11]);
    const hp = (id: string) => state.entities[id]?.hp.max;
    expect([hp('kairen'), hp('ilvera'), hp('tamir'), hp('pim')]).toEqual([28, 24, 21, 20]);
    expect(queries.attackBonus(state, 'kairen', content, { kind: 'meleeWeapon' })).toBe(5);
    expect(queries.attackBonus(state, 'ilvera', content, { kind: 'meleeWeapon' })).toBe(5);
    expect(queries.spellSaveDc(state, 'pim', content)).toBe(13);
    expect(queries.spellSaveDc(state, 'tamir', content)).toBe(13);
    expect(queries.attackBonus(state, 'pim', content, { kind: 'rangedSpell' })).toBe(5);
    expect(state.entities.pim?.resources.spellSlot).toEqual({ current: 6, max: 6, byLevel: [4, 2] });
    expect(state.entities.kairen?.resources.superiorityDice).toEqual({ current: 4, max: 4 });
    expect(queries.speed(state, 'pim', content)).toBe(9);

    const combat = loadFixture('combat').state;
    const mac = (id: string) => queries.ac(combat, id, content);
    expect([mac('corvin'), mac('bandit1'), mac('lissa'), mac('skeleton1'), mac('wolf')]).toEqual([15, 12, 13, 14, 12]);
    const mhp = (id: string) => combat.entities[id]?.hp.max;
    expect([mhp('corvin'), mhp('bandit1'), mhp('lissa'), mhp('skeleton1'), mhp('wolf')]).toEqual([52, 11, 16, 13, 11]);
    expect(queries.attackBonus(combat, 'corvin', content, { kind: 'meleeWeapon' })).toBe(5);
    expect(queries.attackBonus(combat, 'bandit1', content, { kind: 'meleeWeapon' })).toBe(3);
    expect(queries.attackBonus(combat, 'lissa', content, { kind: 'rangedWeapon' })).toBe(4);
    expect(queries.attackBonus(combat, 'skeleton1', content, { kind: 'meleeWeapon' })).toBe(5);
    expect(queries.attackBonus(combat, 'wolf', content, { kind: 'meleeWeapon' })).toBe(4);
    expect(queries.speed(combat, 'wolf', content)).toBe(12);

    const end = loadFixture('end').state;
    expect(queries.ac(end, 'kairen', content)).toBe(20); // Щит наставника: +1
  });

  it('бой: раунд 1, ход волшебника, разведчица на галерее выше порога высоты', () => {
    const { state } = loadFixture('combat');
    expect(state.mode).toBe('combat');
    expect(state.combat?.round).toBe(1);
    expect(state.combat?.order[state.combat.index]?.entityId).toBe('pim');
    expect(state.combat?.turn.actorId).toBe('pim');
    expect(state.combat?.order).toHaveLength(11);
    expect(state.entities.lissa?.pos.y).toBe(3);
  });

  it('aoe: два врага в конусе Burning Hands, союзников нет', () => {
    const fx = loadFixture('aoe');
    const pim = fx.state.entities.pim;
    const point = fx.input?.hover?.point;
    expect(pim && point).toBeTruthy();
    if (!pim || !point) return;
    const dir = { x: point.x - pim.pos.x, y: 0, z: point.z - pim.pos.z };
    const inside = Object.values(fx.state.entities)
      .filter((c) => c.id !== 'pim' && c.life.state !== 'dead')
      .filter((c) => inArea('cone', pim.pos, dir, 4.5, undefined, c.pos))
      .map((c) => c.id);
    expect(inside.sort()).toEqual(['bandit2', 'wolf']);
  });
});

describe('MockSession', () => {
  it('combat: хотбар волшебника не пуст, есть Fire Bolt и Burning Hands', () => {
    const s = createMockSession('combat');
    const bar = s.vm.hotbar('pim');
    const slots = bar.tabs.flatMap((t) => t.slots);
    expect(slots.length).toBeGreaterThan(0);
    const fireBolt = slots.find((x) => x.choice.action === 'fireBolt');
    expect(fireBolt?.enabled).toBe(true);
    expect(slots.find((x) => x.choice.action === 'burningHands')?.enabled).toBe(true);
    expect(bar.quick.length).toBeGreaterThan(0);
    expect(bar.endTurn.enabled).toBe(true);
  });

  it.each(CHECKPOINT_IDS)('%s: записанные команды воспроизводятся точно', (cp) => {
    const fx = loadFixture(cp);
    const s = createMockSession(cp);
    for (const step of fx.script) {
      const r = s.send(step.cmd);
      expect(r.ok, JSON.stringify(step.cmd)).toBe(true);
      if (r.ok) expect(r.events).toEqual(step.events);
    }
  });

  it('combat: в записи есть moveTo, Fire Bolt с попаданием и endTurn', () => {
    const fx: RecordedFixture = loadFixture('combat');
    expect(fx.script.map((x) => x.cmd.t)).toEqual(['moveTo', 'useAction', 'endTurn']);
    const bolt = fx.script[1]?.events ?? [];
    const roll = bolt.find((e) => e.t === 'roll');
    expect(roll?.t === 'roll' && roll.roll.outcome).toMatch(/success/);
    expect(bolt.some((e) => e.t === 'damage' && e.type === 'fire' && e.amount > 0)).toBe(true);
    const end = fx.script[2]?.events ?? [];
    expect(end.map((e) => e.t)).toEqual(['turnEnded', 'turnStarted']);
  });

  it('запись узнаёт команду при другом порядке ключей', () => {
    const fx = loadFixture('combat');
    const s = createMockSession('combat');
    const [move, bolt] = fx.script;
    if (!move || !bolt) throw new Error('combat: нет записи');
    s.send(move.cmd);
    const reordered = {
      targets: { entities: ['bandit2'] },
      action: 'fireBolt',
      actor: 'pim',
      t: 'useAction',
    } as Command;
    expect(reordered).toEqual(bolt.cmd);
    const r = s.send(reordered);
    expect(r.ok && r.events).toEqual(bolt.events);
  });

  it('createMockSession(inventory) открывает окна точки так же, как debug.jump(inventory)', () => {
    const created: UiIntent[] = [];
    createMockSession('inventory').input.onIntent((i) => created.push(i));
    expect(created).toEqual([{ t: 'toggleInventory', actor: 'kairen', container: { prop: 'chest_trial' } }]);

    const jumped: UiIntent[] = [];
    const s = createMockSession('combat');
    s.input.onIntent((i) => jumped.push(i));
    s.debug.jump('inventory');
    expect(jumped).toEqual(created);
  });

  it('отклоняет недопустимое: не свой ход, слишком далеко', () => {
    const s = createMockSession('combat');
    const notYours = s.send({ t: 'endTurn', actor: 'kairen' });
    expect(notYours.ok).toBe(false);
    const far = s.send({ t: 'moveTo', actor: 'pim', dest: { x: 16.25, y: 3, z: 30.75 } });
    expect(far.ok).toBe(false);
    if (!far.ok) expect(far.reasons[0]?.code).toBe('notEnoughMovement');
  });

  it('subscribe и onEvents получают обновления; debug.jump меняет точку', () => {
    const s = createMockSession('combat');
    let states = 0;
    let batches = 0;
    s.subscribe(() => states++);
    s.onEvents(() => batches++);
    s.send({ t: 'endTurn', actor: 'pim' });
    expect([states, batches]).toEqual([1, 1]);
    s.debug.jump('end');
    expect(s.getState().mode).toBe('ended');
    expect(s.debug.checkpoint).toBe('end');
    expect(s.debug.mock).toBe(true);
  });

  it('live: движение интерполируется со скоростью 4,5 м/с и завершается', () => {
    const clock = fakeClock();
    const s = createMockSession('start', { clock: clock.now });
    const from = s.getState().entities.kairen?.pos;
    s.live.setNpcSpeed(2);
    const r = s.send({ t: 'moveTo', actor: 'kairen', dest: { x: 16.25, y: 0, z: 10.25 } });
    expect(r.ok).toBe(true);
    if (!r.ok || !from) return;
    const moved = r.events.find((e) => e.t === 'moved' && e.actor === 'kairen');
    expect(moved?.t).toBe('moved');
    if (moved?.t !== 'moved') return;
    expect(s.live.isMoving('kairen')).toBe(true);
    clock.advance(500);
    const mid = s.live.get('kairen');
    expect(mid?.moving).toBe(true);
    expect(mid?.pos.z).toBeCloseTo(from.z + 2.25, 1);
    clock.advance(10_000);
    s.live.tick();
    expect(s.live.get('kairen')).toMatchObject({ moving: false, pos: s.getState().entities.kairen?.pos });
    // группа идёт строем
    expect(r.events.filter((e) => e.t === 'moved').length).toBe(4);
  });

  it('live: вход в зону-триггер запускает диалог главаря', () => {
    const clock = fakeClock();
    const s = createMockSession('start', { clock: clock.now });
    const r = s.send({ t: 'moveTo', actor: 'kairen', dest: { x: 16.25, y: 0, z: 15.25 }, group: false });
    expect(r.ok).toBe(true);
    clock.advance(60_000);
    s.live.tick();
    expect(s.getState().mode).toBe('dialogue');
    expect(s.getState().dialogue?.dialogueId).toBe('deserter_leader');
    expect(s.input.mode.kind).toBe('dialogue');
  });

  it('input: путь по наведению, клик — moveTo, действие — таргетинг, Esc — отмена', () => {
    const s = createMockSession('combat');
    const dest = { x: 18.75, y: 0, z: 13.25 }; // свободно: Тамир стоит в (17.75, 14.25)
    s.input.pointerMove({ point: dest });
    const path = s.input.overlay.path;
    expect(path?.total).toBeGreaterThan(0);
    expect(path?.reachableUpTo).toBe((path?.points.length ?? 0) - 1);
    expect(s.input.overlay.rangeRings.some((r) => r.kind === 'move')).toBe(true);
    const hover = s.vm.hoverInfo();
    expect(hover?.path?.remaining).toBeCloseTo(9 - (path?.total ?? 0), 5);
    expect(hover?.preview.length).toBeGreaterThan(0);

    s.input.key('Digit1');
    expect(s.input.mode.kind).toBe('targeting');
    s.input.key('Escape');
    expect(s.input.mode.kind).toBe('select');

    s.input.pointerDown({ point: dest }, 'left');
    expect(s.getState().entities.pim?.pos).toMatchObject({ x: dest.x, z: dest.z });
    expect(s.getState().combat?.turn.movementLeft).toBeLessThan(9);
  });

  it('input + hoverInfo: Fire Bolt по бандиту — шанс, урон и строка-превью', () => {
    const s = createMockSession('combat');
    s.input.beginAction({ action: 'fireBolt' });
    expect(s.input.mode).toMatchObject({ kind: 'targeting', actor: 'pim' });
    s.input.pointerMove({ entity: 'bandit2' });
    const h = s.vm.hoverInfo();
    expect(h?.hitChance).toBeGreaterThan(0.05);
    expect(h?.hitChance).toBeLessThan(0.95);
    expect(h?.expectedDamage).toMatchObject({ dice: '1d10', type: 'fire', min: 1, max: 10, avg: 5.5 });
    if (h?.hitChance === undefined) throw new Error('Missing Fire Bolt preview');
    expect(h.expectedDamage?.expected).toBeCloseTo(5.5 * (h.hitChance + 0.05));
    expect(h?.valid).toBe(true);
    expect(h?.preview.length).toBeGreaterThan(0);
    expect(s.input.overlay.highlights.some((x) => x.entity === 'bandit2' && x.kind === 'target')).toBe(true);
    s.input.pointerDown({ entity: 'bandit2' }, 'left');
    expect(s.getState().combat?.turn.actionUsed).toBe(1);
    expect(s.input.mode.kind).toBe('select');
  });

  it('aoe: таргетинг Burning Hands с двумя врагами в шаблоне', () => {
    const s = createMockSession('aoe');
    expect(s.input.mode).toMatchObject({ kind: 'targeting', actor: 'pim', choice: { action: 'burningHands' } });
    const aoe = s.input.overlay.aoe;
    expect(aoe).toMatchObject({ shape: 'cone', size: 4.5, valid: true });
    expect([...(aoe?.affected ?? [])].sort()).toEqual(['bandit2', 'wolf']);
    expect(s.vm.hoverInfo()?.save).toMatchObject({ ability: 'dex', dc: 13 });
  });

  it('vm: отряд, портрет, ресурсы, инициатива, журнал, тултип, лист', () => {
    const s = createMockSession('aoe');
    const party = s.vm.party();
    expect(party.members.map((m) => m.id)).toEqual(HEROES);
    const tamir = s.vm.portrait('tamir');
    expect(tamir?.concentration?.actionId).toBe('bless');
    expect(s.vm.portrait('kairen')?.statuses.some((x) => x.statusId === 'bless')).toBe(true);
    const r = s.vm.resources('pim');
    expect(r).toMatchObject({ inCombat: true, isTurn: true, action: { left: 1, total: 1 } });
    expect(r.spellSlots).toEqual([
      { level: 1, current: 4, max: 4 },
      { level: 2, current: 2, max: 2 },
    ]);
    const ini = s.vm.initiative();
    expect(ini.entries).toHaveLength(11);
    expect(ini.entries[ini.currentIndex]?.entityId).toBe('pim');
    const log = s.vm.combatLog();
    expect(log.some((l) => l.roll?.kind === 'initiative')).toBe(true);
    expect(log.some((l) => l.kind === 'damage' && l.damage?.type === 'fire')).toBe(true);
    const tip = s.vm.tooltip({ kind: 'action', id: 'burningHands', actor: 'pim' });
    expect(tip?.facts.length).toBeGreaterThan(0);
    expect(tip?.keywords).toContainEqual({ kind: 'rule', id: 'damage.fire' });
    expect(s.vm.tooltip({ kind: 'status', id: 'prone' })?.title).toEqual({
      key: 'content.core-srd521.status.prone.name',
    });
    const sheet = s.vm.characterSheet('kairen');
    expect(sheet).toMatchObject({ ac: 19, proficiencyBonus: 2, level: 3 });
    expect(sheet?.skills.find((x) => x.skill === 'athletics')).toMatchObject({ bonus: 5, rank: 1 });
  });

  it('vm: диалог, бросок с вдохновением, инвентарь с сундуком, итоги', () => {
    const d = createMockSession('dialogue').vm.dialogue();
    expect(d?.options.map((o) => o.check?.dc)).toEqual([15, 14, 13, undefined]);
    expect(d?.options[0]?.check).toMatchObject({ skill: 'persuasion', bonus: 1 });

    const roll = createMockSession('roll').vm.pendingRoll();
    expect(roll).toMatchObject({ dc: 15, success: false, canUseInspiration: true, rerolled: false });

    const inv = createMockSession('inventory');
    const vm = inv.vm.inventory('kairen', { prop: 'chest_trial' });
    expect(vm?.container?.items.map((x) => x.defId)).toContain('mentorShield');
    expect(vm?.equipment.find((x) => x.slot === 'offHand')?.item?.defId).toBe('shield');
    expect(vm?.container?.items.map((x) => x.defId)).toContain('coinPouch');
    expect(vm?.container?.locked).toBe(false);
    expect(vm?.gold).toBe(18);

    const end = createMockSession('end').vm.endScreen();
    expect(end?.levelUps.map((x) => [x.who, x.level])).toEqual(HEROES.map((h) => [h, 4]));
    expect(end?.xp.total).toBeGreaterThanOrEqual(2700);
  });

  it('presentation: HP на портрете меняется только после показа события', async () => {
    const s = createMockSession('combat');
    let release: () => void = () => {};
    const sink: PresentationSink = { present: () => new Promise<void>((r) => (release = r)) };
    s.presentation.attach(sink);
    const before = s.getState().entities.bandit2?.hp.current ?? 0;
    const fx = loadFixture('combat');
    for (const step of fx.script.slice(0, 2)) s.send(step.cmd);
    const after = s.getState().entities.bandit2?.hp.current ?? 0;
    expect(after).toBeLessThan(before);
    expect(s.presentation.isIdle()).toBe(false);
    expect(s.vm.portrait('bandit2')?.hp.shown).toBe(before);
    for (let i = 0; i < 4 && !s.presentation.isIdle(); i++) {
      release();
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 0));
    }
    await s.presentation.idle();
    expect(s.vm.portrait('bandit2')?.hp.shown).toBe(after);
    expect(s.presentation.presentedSeq).toBe(s.getState().seq);
  });

  it('presentation: незавершённый длинный пакет отпускает очередь через 24 секунды', async () => {
    vi.useFakeTimers();
    try {
      const q = createPresentationQueue(0);
      const batch = loadFixture('combat').log.slice(-10);
      expect(batch.length).toBeGreaterThan(6);
      q.attach({ present: () => new Promise<void>(() => {}) });
      q.enqueue(batch);
      await vi.advanceTimersByTimeAsync(23999);
      expect(q.isIdle()).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(q.isIdle()).toBe(true);
      expect(q.presentedSeq).toBe(batch.at(-1)?.seq);
    } finally {
      vi.useRealTimers();
    }
  });

  it('presentation: синхронное исключение приёмника не вешает очередь', async () => {
    const log = loadFixture('combat').log;
    const [a, b] = log.slice(-2);
    if (!a || !b) throw new Error('combat: пустой журнал');
    const q = createPresentationQueue(a.seq - 1, 50);
    const phases: string[] = [];
    q.subscribe((p) => phases.push(p.phase));
    q.attach({
      present: () => {
        throw new Error('sink');
      },
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      q.enqueue([a]);
      q.enqueue([b]);
      await q.idle();
      expect(warn).toHaveBeenCalledWith('presentation rejected', expect.any(Error));
    } finally {
      warn.mockRestore();
    }
    expect(q.isIdle()).toBe(true);
    expect(q.presentedSeq).toBe(b.seq);
    expect(phases).toEqual(['start', 'impact', 'done', 'start', 'impact', 'done']);
  });

  it('presentation: notifyImpact доставляет события ровно один раз и досылает остаток на done', async () => {
    const log = loadFixture('combat').log;
    const [a, b] = log.slice(-2);
    if (!a || !b) throw new Error('combat: пустой журнал');
    const q = createPresentationQueue(a.seq - 1, 100);
    const impacted: number[] = [];
    q.subscribe((p) => {
      if (p.phase === 'impact') impacted.push(...p.events.map((e) => e.seq));
    });
    q.attach({
      present: async (batch) => {
        const first = batch[0];
        if (!first) throw Error('Empty impact batch');
        q.notifyImpact([first]);
        q.notifyImpact([first]); // повтор должен игнорироваться
      },
    });
    q.enqueue([a, b]);
    await q.idle();
    expect(impacted).toEqual([a.seq, b.seq]);
  });
});
