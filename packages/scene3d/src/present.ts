/**
 * Подача событий (контракты §4, §5.4): пакет событий команды → анимации, снаряды, вспышки, ауры, поверхности.
 *
 * Действие (`actionDeclared` + следующие события до следующего действия/хода) ставится как постановка:
 * поворот к цели → анимация (ближняя/дальняя атака, заклинание) → в момент «удара» — снаряд или область →
 * для каждого броска атаки: попадание (реакция, вспышка по типу урона) или промах (уклонение, пыль) →
 * смерть/падение, статусы, поверхности. Прочие события — по одному (`presentEvent`).
 *
 * Скин может перехватить любое событие: `hooks.presentOverride(event, api)` — Promise (ждём его, своё не играем),
 * `true` (обработано синхронно), иначе — подача по умолчанию. Перехват `actionDeclared` отменяет постановку
 * действия: события группы подаются по одному (тоже через перехват).
 */
import type { GameSession } from '@luprodo/game';
import type {
  ActionDef,
  DamageType,
  EntityId,
  GameEvent,
  HazardInstance,
  PropId,
  RollBreakdown,
  Vec3,
} from '@luprodo/rules';
import { toMeters } from '@luprodo/rules';
import * as THREE from 'three';
import type { AnimState } from './characters/animator';
import type { CharacterView } from './characters/loadCharacter';
import type { PropView } from './props';
import type { AuraSet } from './vfx/buff';
import { fireball, flameCone } from './vfx/fire';
import { healBurst } from './vfx/heal';
import { dustRing, impactBurst, missPuff } from './vfx/impact';
import type { ParticleSystem } from './vfx/particles';
import type { ProjectileKind, ProjectileSystem } from './vfx/projectile';

// ─── Появление и уход существ (одно место для будущих событий A5) ───────────

export interface SpawnChange {
  id: EntityId;
  op: 'spawn' | 'despawn';
}

/**
 * Событие появления/ухода существа. Сейчас — флаги `spawned.<id>` / `left.<id>`; когда A5 добавит настоящие
 * события `spawned` / `despawned`, они распознаются здесь же (поле `who`/`entity`/`id`).
 */
export function spawnChangeOf(e: GameEvent): SpawnChange | null {
  if (e.t === 'flag' && e.value) {
    if (e.key.startsWith('spawned.')) return { id: e.key.slice(8), op: 'spawn' };
    if (e.key.startsWith('left.')) return { id: e.key.slice(5), op: 'despawn' };
    return null;
  }
  const any = e as unknown as { t: string; who?: string; entity?: string; id?: string };
  if (any.t === 'spawned' || any.t === 'despawned') {
    const id = any.who ?? any.entity ?? any.id;
    return id ? { id, op: any.t === 'spawned' ? 'spawn' : 'despawn' } : null;
  }
  return null;
}

// ─── API для подачи (даёт сцена) ─────────────────────────────────────────────

export interface SurfaceApi {
  create(h: HazardInstance): void;
  change(h: HazardInstance): void;
  remove(h: HazardInstance): Promise<void>;
}

export interface PresentApi {
  readonly session: GameSession;
  character(id: EntityId): CharacterView | undefined;
  prop(id: PropId): PropView | undefined;
  readonly particles: ParticleSystem;
  readonly projectiles: ProjectileSystem;
  readonly auras: AuraSet;
  readonly surfaces: SurfaceApi;
  /** Повернуть существо к точке (визуально, до следующего движения). */
  faceToward(id: EntityId, p: Vec3 | THREE.Vector3): void;
  /** Точка на теле: `chest` — центр груди, `hand` — откуда летит снаряд, `feet`. */
  point(id: EntityId, where: 'chest' | 'hand' | 'feet' | 'head'): THREE.Vector3 | null;
  /** Показать/скрыть существо (появление). */
  setVisible(id: EntityId, v: boolean): void;
  /** Освежить снаряжение по состоянию. */
  refreshEquipment(id: EntityId): void;
  shake(strength: number): void;
  /** Короткая вспышка света в точке (попадание, взрыв): из пула источников сцены. */
  flash(at: THREE.Vector3, color: string, intensity?: number, seconds?: number): void;
  wait(ms: number): Promise<void>;
  /** Мягко навести камеру. */
  focus(id: EntityId): void;
}

export type PresentOverride = (e: GameEvent, api: PresentApi) => Promise<void> | boolean | undefined | void;

export interface PresenterOptions {
  /** Следить камерой за тем, чей ход (как в BG3). */
  followTurns: boolean;
  /** Множитель скорости подачи (1 — норма). */
  speed: number;
}

const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T | undefined> =>
  Promise.race([p, new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))]);

/** Вид постановки действия по определению из контента. */
export type ActionStyle = 'melee' | 'ranged' | 'spellAttack' | 'area' | 'spellTarget' | 'buff' | 'heal' | 'self';

export function actionStyle(def: ActionDef | undefined, hasRanged: boolean, distance: number): ActionStyle {
  if (!def) return distance > 2.5 && hasRanged ? 'ranged' : 'melee';
  const r = def.resolution;
  if (r.kind === 'attack') {
    if (r.attack === 'rangedWeapon') return 'ranged';
    if (r.attack === 'rangedSpell') return 'spellAttack';
    return 'melee';
  }
  if (def.targeting.type === 'area') return 'area';
  const always = def.outcomes.always ?? [];
  if (always.some((o) => (o as { e: string }).e === 'attack')) return distance > 2.5 && hasRanged ? 'ranged' : 'melee';
  if (always.some((o) => (o as { e: string }).e === 'heal')) return 'heal';
  if (def.targeting.type === 'self') return 'self';
  if (def.tags.includes('harmful')) return 'spellTarget';
  return 'buff';
}

/** Тип урона, который наносит действие (для снаряда и вспышки). */
export function actionDamageType(def: ActionDef | undefined): DamageType | undefined {
  if (!def) return undefined;
  const all = [
    ...(def.outcomes.onHit ?? []),
    ...(def.outcomes.always ?? []),
    ...(def.outcomes.onSaveFail ?? []),
  ] as unknown as { e: string; type?: string }[];
  const d = all.find((o) => o.e === 'damage' && o.type && o.type !== 'weapon');
  return d?.type as DamageType | undefined;
}

export function projectileFor(dt: DamageType | undefined): ProjectileKind {
  switch (dt) {
    case 'fire':
      return 'fireBolt';
    case 'cold':
      return 'frost';
    case 'radiant':
      return 'radiant';
    case 'force':
    case 'psychic':
    case 'necrotic':
      return 'force';
    default:
      return 'fireBolt';
  }
}

/** Разбить события после `actionDeclared` на группу действия (до следующего действия/хода/движения). */
export function splitActionGroup(events: readonly GameEvent[], start: number): number {
  let j = start + 1;
  for (; j < events.length; j++) {
    const t = (events[j] as GameEvent).t;
    if (t === 'actionDeclared' || t === 'turnEnded' || t === 'turnStarted' || t === 'moved' || t === 'combatEnded')
      break;
  }
  return j;
}

export interface Presenter {
  present(events: GameEvent[]): Promise<void>;
}

export function createPresenter(
  api: PresentApi,
  hooks: { presentOverride?: PresentOverride | undefined },
  opts: PresenterOptions,
): Presenter {
  const sp = (ms: number) => ms / Math.max(0.1, opts.speed);

  const offer = (e: GameEvent): Promise<void> | true | null => {
    const h = hooks.presentOverride;
    if (!h) return null;
    const r = h(e, api);
    if (r === true) return true;
    if (r && typeof (r as Promise<void>).then === 'function') return r as Promise<void>;
    return null;
  };

  const play = (c: CharacterView | undefined, s: AnimState, variant?: number) =>
    c
      ? c.animator.play(s, variant === undefined ? {} : { variant })
      : { impact: Promise.resolve(), done: Promise.resolve() };

  // ─── Попадание и промах ────────────────────────────────────────────────────

  /** Какие попадания подсвечивают цель (огонь, сила, свет, холод, молния). */
  const FLASH_OF: Record<string, string> = {
    fire: '#ff7a24',
    force: '#b48cff',
    radiant: '#ffd770',
    cold: '#8fd8ff',
    lightning: '#b8d8ff',
  };

  async function hit(
    target: EntityId,
    type: DamageType | string,
    from: THREE.Vector3 | null,
    crit: boolean,
    lethal: boolean,
  ) {
    const tc = api.character(target);
    const chest = api.point(target, 'chest');
    if (chest) {
      impactBurst(api.particles, chest, type, from ?? undefined, crit);
      const glow = FLASH_OF[type];
      if (glow) api.flash(chest, glow, crit ? 10 : 6, 0.35);
    }
    if (crit) api.shake(0.25);
    if (tc && !lethal && tc.animator.baseState !== 'dead' && tc.animator.baseState !== 'downed') play(tc, 'hit');
    await api.wait(sp(120));
  }

  async function miss(target: EntityId, from: THREE.Vector3 | null) {
    const tc = api.character(target);
    if (tc && tc.animator.baseState !== 'dead') play(tc, 'dodge');
    const feet = api.point(target, 'feet');
    if (feet) {
      const off = from ? feet.clone().sub(from).setY(0).normalize().multiplyScalar(0.7) : new THREE.Vector3(0.5, 0, 0);
      missPuff(api.particles, feet.clone().add(off));
    }
    await api.wait(sp(120));
  }

  // ─── Отдельные события ─────────────────────────────────────────────────────

  async function presentEvent(e: GameEvent): Promise<void> {
    const o = offer(e);
    if (o === true) return;
    if (o) return void (await withTimeout(o, 6000));
    switch (e.t) {
      case 'moved': {
        const c = api.character(e.actor);
        if (e.kind === 'teleport') {
          const from = e.path[0];
          const to = e.path[e.path.length - 1];
          if (from) dustRing(api.particles, new THREE.Vector3(from.x, from.y, from.z), 0.4, 20);
          if (to) dustRing(api.particles, new THREE.Vector3(to.x, to.y, to.z), 0.4, 20);
          return;
        }
        if (e.kind === 'jump' && c) play(c, 'jump');
        const len = e.path.reduce(
          (acc, p, i) =>
            i === 0 ? 0 : acc + Math.hypot(p.x - (e.path[i - 1] as Vec3).x, p.z - (e.path[i - 1] as Vec3).z),
          0,
        );
        await withTimeout(
          api.session.live.arrival(e.actor),
          (len / Math.max(0.5, api.session.live.speed)) * 1000 + 1500,
        );
        return;
      }
      case 'damage': {
        const from = e.source ? api.point(e.source, 'chest') : null;
        await hit(e.target, e.type, from, e.crit, false);
        return;
      }
      case 'healed':
      case 'tempHp': {
        const feet = api.point(e.target, 'feet');
        const c = api.character(e.target);
        if (feet) healBurst(api.particles, feet, c?.height ?? 1.7, e.t === 'tempHp');
        await api.wait(sp(250));
        return;
      }
      case 'statusApplied': {
        const c = api.character(e.target);
        if (!c) return;
        if (e.statusId === 'prone' && c.animator.baseState !== 'dead') c.animator.play('downed');
        api.auras.add(`${e.target}:${e.instanceId}`, e.statusId, c.root, c.height);
        return;
      }
      case 'statusRemoved': {
        api.auras.remove(`${e.target}:${e.instanceId}`);
        const c = api.character(e.target);
        if (e.statusId === 'prone' && c && c.animator.baseState === 'downed') {
          const life = api.session.getState().entities[e.target]?.life.state;
          if (life === 'alive') c.animator.setBase('idle');
        }
        return;
      }
      case 'concentration': {
        const c = api.character(e.who);
        if (!c) return;
        if (e.op === 'start') api.auras.add(`${e.who}:conc`, 'concentration', c.root, c.height);
        else api.auras.remove(`${e.who}:conc`);
        return;
      }
      case 'hazard': {
        if (e.op === 'created') api.surfaces.create(e.hazard);
        else if (e.op === 'changed') api.surfaces.change(e.hazard);
        else await api.surfaces.remove(e.hazard);
        return;
      }
      case 'prop': {
        const p = api.prop(e.prop);
        if (!p) return;
        if (e.fx === 'explode') {
          const at = p.root.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.5, 0));
          fireball(api.particles, at, 1.2);
          api.flash(at, '#ff8a2a', 16, 0.8);
          api.shake(0.6);
          p.setState({ ...e.change, destroyed: true });
          await api.wait(sp(450));
          return;
        }
        if (e.fx === 'break') {
          dustRing(api.particles, p.root.getWorldPosition(new THREE.Vector3()), 0.5, 24);
        }
        if (e.fx === 'unlock') {
          const at = p.root.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.6, 0));
          impactBurst(api.particles, at, 'radiant');
        }
        p.setState(e.change);
        await api.wait(sp(e.change.open !== undefined ? 500 : 150));
        return;
      }
      case 'life': {
        const c = api.character(e.who);
        if (!c) return;
        if (e.state === 'dead') {
          if (c.animator.baseState !== 'dead') {
            const h = play(c, 'death');
            await withTimeout(h.impact, sp(500));
            const feet = api.point(e.who, 'feet');
            if (feet) dustRing(api.particles, feet, 0.5, 16);
          }
          api.auras.removeAll(`${e.who}:`);
        } else if (e.state === 'downed') {
          play(c, 'downed');
          await api.wait(sp(300));
        } else if (e.state === 'alive') {
          if (c.animator.baseState === 'downed' || c.animator.baseState === 'dead') c.animator.setBase('idle');
        } else if (e.state === 'stable') {
          const feet = api.point(e.who, 'feet');
          if (feet) healBurst(api.particles, feet, 0.6, true);
        }
        return;
      }
      case 'deathSaves': {
        const chest = api.point(e.who, 'chest');
        if (chest) impactBurst(api.particles, chest, e.f > 0 ? 'necrotic' : 'radiant');
        await api.wait(sp(150));
        return;
      }
      case 'flag': {
        const sc = spawnChangeOf(e);
        if (!sc) return;
        if (sc.op === 'spawn') {
          api.setVisible(sc.id, true);
          const c = api.character(sc.id);
          const feet = api.point(sc.id, 'feet');
          if (feet) dustRing(api.particles, feet, 0.7, 36);
          if (c) {
            const h = play(c, 'spawn');
            await withTimeout(h.impact, sp(700));
          }
        } else {
          const feet = api.point(sc.id, 'feet');
          if (feet) dustRing(api.particles, feet, 0.5, 20);
          api.setVisible(sc.id, false);
        }
        return;
      }
      case 'item': {
        if (e.op === 'equipped' || e.op === 'unequipped') api.refreshEquipment(e.who);
        return;
      }
      case 'turnStarted': {
        if (opts.followTurns) api.focus(e.actor);
        return;
      }
      case 'combatStarted':
        await api.wait(sp(150));
        return;
      default: {
        // Не рисуются в 3D (их показывает UI): roll, resource, dialogue, xp, actionGranted/Revoked, reaction*, …
        const t = (e as { t: string }).t;
        if (t === 'spawned' || t === 'despawned') {
          const sc = spawnChangeOf(e);
          if (sc) api.setVisible(sc.id, sc.op === 'spawn');
        }
        return;
      }
    }
  }

  // ─── Действие ──────────────────────────────────────────────────────────────

  async function presentAction(decl: Extract<GameEvent, { t: 'actionDeclared' }>, group: GameEvent[]): Promise<void> {
    const def = api.session.content.actions[decl.action];
    const actor = api.character(decl.actor);
    const targetIds = decl.targets.entities ?? [];
    const firstTarget = targetIds[0];
    const targetPoint: THREE.Vector3 | null = firstTarget
      ? api.point(firstTarget, 'chest')
      : decl.targets.point
        ? new THREE.Vector3(decl.targets.point.x, decl.targets.point.y, decl.targets.point.z)
        : null;
    if (targetPoint) api.faceToward(decl.actor, targetPoint);
    const origin = api.point(decl.actor, 'chest');
    const dist = origin && targetPoint ? origin.distanceTo(targetPoint) : 0;
    const style = actionStyle(def, !!actor?.equipment?.hasRanged, dist);
    const dtype = actionDamageType(def);
    await api.wait(sp(160)); // поворот

    const attackRolls = group.filter(
      (e): e is Extract<GameEvent, { t: 'roll' }> =>
        e.t === 'roll' && e.roll.kind === 'attack' && e.roll.who === decl.actor,
    );
    const handled = new Set<GameEvent>();

    if (attackRolls.length) {
      for (const [ri, rollEv] of attackRolls.entries()) {
        const r: RollBreakdown = rollEv.roll;
        const target = r.against ?? firstTarget;
        const start = group.indexOf(rollEv);
        const nextRoll = attackRolls[ri + 1];
        const end = nextRoll ? group.indexOf(nextRoll) : group.length;
        const chunk = group.slice(start + 1, end);
        handled.add(rollEv);
        for (const c of chunk) handled.add(c);
        if (target) {
          const tp = api.point(target, 'chest');
          if (tp) api.faceToward(decl.actor, tp);
        }
        const ranged = style === 'ranged' || style === 'spellAttack';
        if (style === 'ranged') actor?.equipment?.wield('ranged');
        const anim: AnimState =
          style === 'spellAttack' ? 'cast' : style === 'ranged' ? 'attack_ranged' : 'attack_melee';
        const h = play(actor, anim, style === 'spellAttack' ? 0 : ri);
        await withTimeout(h.impact, sp(1400));
        const hitRoll = r.outcome === 'success' || r.outcome === 'critSuccess';
        const crit = r.outcome === 'critSuccess';
        const from = api.point(decl.actor, ranged ? 'hand' : 'chest');
        if (ranged && target && from) {
          const to = api.point(target, 'chest') ?? from;
          // Промах — мимо, чуть в сторону и дальше.
          const aim = hitRoll
            ? to
            : to
                .clone()
                .add(to.clone().sub(from).setY(0).normalize().multiplyScalar(1.6))
                .add(new THREE.Vector3(0.5, -0.6, 0));
          const kind: ProjectileKind =
            style === 'spellAttack'
              ? projectileFor(dtype)
              : actor?.equipment?.rangedKind === 'crossbow'
                ? 'bolt'
                : 'arrow';
          await withTimeout(api.projectiles.fire(kind, from, aim), 2500);
        }
        if (target) {
          const dmg = chunk.filter(
            (e): e is Extract<GameEvent, { t: 'damage' }> => e.t === 'damage' && e.target === target,
          );
          const lethal = chunk.some(
            (e) => e.t === 'life' && e.who === target && (e.state === 'dead' || e.state === 'downed'),
          );
          if (dmg.length) for (const d of dmg) await hit(d.target, d.type, from, d.crit || crit, lethal);
          else if (!hitRoll) await miss(target, from);
        }
        for (const e of chunk) if (e.t !== 'damage') await presentEvent(e);
        await withTimeout(h.done, sp(ranged ? 350 : 500));
        if (style === 'ranged') actor?.equipment?.wield('melee');
      }
    } else {
      const anim: AnimState = style === 'melee' ? 'attack_melee' : style === 'self' ? 'interact' : 'cast';
      const variant = style === 'buff' || style === 'heal' ? 1 : style === 'area' ? 2 : 0;
      const h = play(actor, anim, variant);
      await withTimeout(h.impact, sp(1400));
      const hand = api.point(decl.actor, 'hand');
      if (style === 'area' && hand && targetPoint) {
        const ta = def?.targeting.type === 'area' ? def.targeting : null;
        const len = ta && 'size' in ta ? toMeters(ta.size) : 4.5;
        if (ta?.shape === 'cone' || ta?.shape === 'line') {
          const dir = targetPoint.clone().sub(hand).setY(0).normalize();
          if (dtype === 'fire' || !dtype) {
            flameCone(api.particles, hand, dir, len);
            api.flash(hand.clone().addScaledVector(dir, len * 0.45), '#ff7a24', 12, 0.9);
          } else impactBurst(api.particles, hand.clone().addScaledVector(dir, len / 2), dtype);
        } else {
          const at = targetPoint.clone();
          if (dtype === 'fire') {
            fireball(api.particles, at, len / 4);
            api.flash(at, '#ff8a2a', 14, 0.7);
          } else impactBurst(api.particles, at.add(new THREE.Vector3(0, 0.5, 0)), dtype ?? 'force', undefined, true);
        }
        await api.wait(sp(320));
      } else if (style === 'spellTarget' && hand) {
        await Promise.all(
          targetIds.map((t, i) => {
            const to = api.point(t, 'chest');
            return to
              ? api
                  .wait(sp(i * 120))
                  .then(() => withTimeout(api.projectiles.fire(projectileFor(dtype), hand, to), 2500))
              : Promise.resolve();
          }),
        );
      } else if (style === 'buff') {
        for (const t of targetIds) {
          const feet = api.point(t, 'feet');
          if (feet) impactBurst(api.particles, feet.add(new THREE.Vector3(0, 1, 0)), 'radiant');
        }
      } else if (style === 'heal') {
        for (const t of targetIds) {
          const feet = api.point(t, 'feet');
          const c = api.character(t);
          if (feet) healBurst(api.particles, feet, c?.height ?? 1.7);
        }
      }
      // Урон по всем целям области почти одновременно.
      for (const e of group) {
        if (e.t === 'damage') {
          handled.add(e);
          const lethal = group.some(
            (x) => x.t === 'life' && x.who === e.target && (x.state === 'dead' || x.state === 'downed'),
          );
          void hit(e.target, e.type, hand, e.crit, lethal);
        }
      }
      await api.wait(sp(180));
      for (const e of group) if (!handled.has(e)) await presentEvent(e);
      await withTimeout(h.done, sp(400));
      return;
    }
    for (const e of group) if (!handled.has(e)) await presentEvent(e);
  }

  return {
    async present(events) {
      let i = 0;
      while (i < events.length) {
        const e = events[i] as GameEvent;
        if (e.t === 'actionDeclared') {
          const end = splitActionGroup(events, i);
          const group = events.slice(i + 1, end);
          const o = offer(e);
          if (o === true || o) {
            if (o !== true) await withTimeout(o, 6000);
            for (const g of group) await presentEvent(g);
          } else await presentAction(e, group);
          i = end;
        } else {
          await presentEvent(e);
          i++;
        }
      }
    },
  };
}
