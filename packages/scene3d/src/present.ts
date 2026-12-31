/**
 * Подача событий (контракты §4, §5.4): пакет событий команды → анимации, снаряды, вспышки, ауры, поверхности.
 *
 * Действие (`actionDeclared` + следующие события до следующего действия/хода) ставится как постановка:
 * поворот к цели → анимация (ближняя/дальняя атака, заклинание) → в момент «удара» — снаряд или область →
 * для каждого броска атаки: попадание (реакция, вспышка по типу урона) или промах (уклонение, пыль) →
 * смерть/падение, статусы, поверхности. Прочие события — по одному (`presentEvent`).
 *
 * Скин может перехватить любое событие: `hooks.presentOverride(event, api)` — Promise (ждём его, но не дольше
 * `OVERRIDE_TIMEOUT_PER_EVENT_MS` на событие, своё не играем), `true` (обработано синхронно), иначе — подача по
 * умолчанию. `api.default(event)` внутри перехвата запускает стандартную подачу (скин украшает её: стоп-кадр удара,
 * свой звук, и т. п.). Перехват `actionDeclared` без `api.default` отменяет постановку действия: события группы
 * подаются по одному (тоже через перехват); с `api.default` — вся постановка группы идёт штатно.
 *
 * Отмена: каждый пакет получает свой жетон. `cancel()` (таймаут очереди, `skipAll`, `dispose` рендера) или новый
 * пакет прерывают прежние — после отмены подача не вызывает ни одного метода `api` (и не трогает аниматоры).
 */
import { type BeatPlan, finalRolls, type GameSession, planBeats, splitActionGroup } from '@luprodo/game';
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
import {
  areaPoints,
  creatureDistance,
  distanceToPoint,
  featuresOf,
  isAttackActionPart,
  toMeters,
} from '@luprodo/rules';
import * as THREE from 'three';
import type { AnimState } from './characters/animator';
import type { CharacterView } from './characters/loadCharacter';
import { createDirector } from './combatCamera';
import type { PropView } from './props';
import type { AuraSet } from './vfx/buff';
import { fireball, flameCone } from './vfx/fire';
import { healBurst, potionSplash } from './vfx/heal';
import { HIGH_SPELLS } from './vfx/highSpells';
import { dustRing, impactBurst, missFizzle, saveDeflect } from './vfx/impact';
import type { ParticleSystem } from './vfx/particles';
import {
  defaultProjectileSpeed,
  type FlightOptions,
  flightDuration,
  type ProjectileKind,
  type ProjectileSystem,
} from './vfx/projectile';
import { accent, bossBlast } from './vfx/spectacle';
import { meteorImpact } from './vfx/wave4aSpells';
import { CAPSTONES, motifOf, WAVE4B_CAPSTONES } from './vfx/wave4bCapstones';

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
    if (e.key.startsWith('spawn:spawn:')) return { id: e.key.slice(12), op: 'spawn' };
    if (e.key.startsWith('spawn:despawn:')) return { id: e.key.slice(14), op: 'despawn' };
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
  center?(id: string): THREE.Vector3 | undefined;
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
  /** 3D-прыжок по параболической дуге (присед → полёт → мягкое приземление). */
  jump?(id: EntityId, from: Vec3, to: Vec3, opts?: { speed?: number; onLand?: () => void }): Promise<void>;
  /** Показать/скрыть существо (появление). */
  setVisible(id: EntityId, v: boolean): void;
  /** Синхронизировать 3D-сущности с текущим `state.entities` (динамический спавн/деспавн, `wildShape`). */
  syncEntities?(): void;
  /** Освежить снаряжение по состоянию. */
  refreshEquipment(id: EntityId): void;
  hitStop?(seconds: number): void;
  killBeat?(plan: BeatPlan): (() => void) | undefined;
  /** Read live: the player can change the setting during a packet. */
  reducedMotion?(): boolean;
  /** The stock scene routes shake through its controller. Alternate hosts may expose a timed camera directly. */
  readonly camera?: { shake?: (intensity: number, durationSec: number) => void };
  shake(strength: number, durationSec?: number): void;
  /** Короткая вспышка света в точке (попадание, взрыв): из пула источников сцены. */
  flash(at: THREE.Vector3, color: string, intensity?: number, seconds?: number): void;
  wait(ms: number): Promise<void>;
  /** Мягко навести камеру. */
  focus(id: EntityId): void;
  /** Optional director bindings. Follow and pan subscriptions return scoped releases. */
  focusPoint?(point: Vec3): void;
  isInSafeFrame?(point: Vec3, margin?: number): boolean;
  isOnScreen?(point: Vec3): boolean;
  followEntity?(id: EntityId, opts?: { onlyIfOffCenter?: boolean }): () => void;
  followPoint?(source: () => Vec3 | null | undefined, damping: number): () => void;
  onCameraPan?(listener: () => void): () => void;
}

/** API перехвата: всё из `PresentApi` + стандартная подача события. */
export interface PresentOverrideApi extends PresentApi {
  /**
   * Подача по умолчанию. Для перехваченного события — штатная постановка (для `actionDeclared` — всё действие с
   * группой событий; группа потом не подаётся повторно), для другого события — его подача без перехвата.
   */
  default(e: GameEvent): Promise<void>;
}

export type PresentOverride = (e: GameEvent, api: PresentOverrideApi) => Promise<void> | boolean | undefined | void;

/** Предел ожидания промиса перехвата на одно событие (контракты: 4 с на событие очереди подачи). */
export const OVERRIDE_TIMEOUT_PER_EVENT_MS = 4000;

/** Подача прервана (`Presenter.cancel`): поднимается из любого вызова `api` отменённого пакета. */
export class PresentCancelled extends Error {
  constructor() {
    super('scene3d: presentation cancelled');
    this.name = 'PresentCancelled';
  }
}

export interface PresenterOptions {
  /** Следить камерой за тем, чей ход (как в BG3). */
  followTurns: boolean;
  /** Множитель скорости подачи (1 — норма). */
  speed: number;
  /** Геттер текущего множителя скорости ходов ИИ (`1 | 1.5 | 2`). */
  getNpcSpeed?: () => 1 | 1.5 | 2;
  /** Коллбэк момента контакта (попадание, промах, взрыв, смерть) — синхронизирует FloatingText и SFX. */
  onImpact?: (events: GameEvent[]) => void;
}

/** Дождаться промиса, но не дольше `ms` (таймер снимается, когда промис успел). */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  let id: ReturnType<typeof setTimeout> | undefined;
  const timer = new Promise<undefined>((r) => {
    id = setTimeout(() => r(undefined), ms);
  });
  return Promise.race([p, timer]).finally(() => clearTimeout(id));
}

/** Отменённая подача — не ошибка; прочие ошибки фоновых веток — в консоль (не необработанный промис). */
function swallow(err: unknown): void {
  if (!(err instanceof PresentCancelled)) console.warn('scene3d.present', err);
}

const GUARDED_PARTS = new Set<PropertyKey>(['particles', 'projectiles', 'auras', 'surfaces']);

/** Обёртка: каждый метод объекта сначала проверяет жетон отмены. */
function guardObject<T extends object>(obj: T, check: () => void): T {
  return new Proxy(obj, {
    get(t, p) {
      const v = Reflect.get(t, p, t) as unknown;
      if (typeof v !== 'function') return v;
      return (...args: unknown[]) => {
        check();
        return (v as (...a: unknown[]) => unknown).apply(t, args);
      };
    },
  });
}

/** `PresentApi` отменяемого пакета: методы и методы частей (частицы, снаряды, ауры, поверхности) проверяют жетон. */
export function guardPresentApi(api: PresentApi, check: () => void): PresentApi {
  const parts = new Map<PropertyKey, object>();
  return new Proxy(api, {
    get(t, p) {
      const v = Reflect.get(t, p, t) as unknown;
      if (GUARDED_PARTS.has(p) && v && typeof v === 'object') {
        let g = parts.get(p);
        if (!g) {
          g = guardObject(v, check);
          parts.set(p, g);
        }
        return g;
      }
      if (typeof v !== 'function') return v;
      return (...args: unknown[]) => {
        check();
        if ((p === 'shake' || p === 'hitStop') && t.reducedMotion?.()) return;
        if (p === 'shake' && t.camera?.shake) return t.camera.shake?.(Number(args[0]), Number(args[1] ?? 0.26));
        return (v as (...a: unknown[]) => unknown).apply(t, args);
      };
    },
  });
}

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

/** Подмешать выбранный вариант действия (`decl.variant`) поверх базового определения. */
export function resolveVariantDef(def: ActionDef | undefined, variant?: string): ActionDef | undefined {
  if (!def || !variant || !def.variants) return def;
  const found = def.variants.find((v) => v.id === variant);
  if (!found) return def;
  return {
    ...def,
    ...found.patch,
    outcomes: found.patch.outcomes ? { ...found.patch.outcomes } : def.outcomes,
    tags: found.patch.tags ?? def.tags,
    resolution: found.patch.resolution ?? def.resolution,
    targeting: found.patch.targeting ?? def.targeting,
  };
}

/** Рекурсивно найти тип урона в списке эффектов (включая ветки `{ e: 'if', then, else }`). */
function findDamageTypeInEffects(effects: readonly unknown[] | undefined): DamageType | undefined {
  if (!effects) return undefined;
  for (const item of effects) {
    if (!item || typeof item !== 'object') continue;
    const o = item as { e?: string; type?: string; then?: readonly unknown[]; else?: readonly unknown[] };
    if (o.e === 'damage' && o.type && o.type !== 'weapon') return o.type as DamageType;
    if (o.e === 'if') {
      const fromThen = findDamageTypeInEffects(o.then);
      if (fromThen) return fromThen;
      const fromElse = findDamageTypeInEffects(o.else);
      if (fromElse) return fromElse;
    }
  }
  return undefined;
}

/** Тип урона, который наносит действие (для снаряда и вспышки). */
export function actionDamageType(def: ActionDef | undefined, variant?: string): DamageType | undefined {
  const effective = resolveVariantDef(def, variant);
  if (!effective) return undefined;
  return (
    findDamageTypeInEffects(effective.outcomes.onHit) ??
    findDamageTypeInEffects(effective.outcomes.always) ??
    findDamageTypeInEffects(effective.outcomes.onSaveFail) ??
    findDamageTypeInEffects(effective.outcomes.once)
  );
}

export function projectileFor(dt: DamageType | undefined, actionId?: string): ProjectileKind {
  if (actionId === 'giantApeRock' || actionId === 'giantBoulder') return 'boulder';
  if (actionId === 'eldritchBlast') return 'eldritch';
  if (actionId === 'tollTheDead') return 'necrotic';
  switch (dt) {
    case 'fire':
      return 'fireBolt';
    case 'cold':
      return 'frost';
    case 'radiant':
      return 'radiant';
    case 'lightning':
      return 'lightning';
    case 'thunder':
      return 'thunder';
    case 'necrotic':
      return 'necrotic';
    case 'acid':
      return 'acid';
    case 'poison':
      return 'poison';
    case 'psychic':
      return 'psychic';
    case 'force':
      return 'force';
    default:
      return 'fireBolt';
  }
}

export { splitActionGroup };

export interface Presenter {
  /** Подать пакет. Новый пакет прерывает недоигранные прежние. */
  present(events: GameEvent[]): Promise<void>;
  /** Прервать все идущие пакеты: больше ни одного вызова `api` из них. */
  cancel(): void;
  /** Идёт ли (неотменённый) пакет. */
  readonly active: boolean;
}

/** Тип события `actionDeclared`. */
type Declared = Extract<GameEvent, { t: 'actionDeclared' }>;
type Hooks = { presentOverride?: PresentOverride | undefined };

export function createPresenter(api: PresentApi, hooks: Hooks, opts: PresenterOptions): Presenter {
  const runs = new Set<{ cancelled: boolean; camera: ReturnType<typeof createDirector> | undefined }>();
  // Player Counterspell prompts split the declaration and its resolution across two packets.
  let pending: { decl: Declared; nextSeq: number } | undefined;
  let pannedTurnKey: string | null = null;
  let generation: number | undefined;
  const currentTurnKey = (): string | null => {
    const c = api.session?.getState?.()?.combat;
    return c ? `${c.round}:${c.index}:${c.turn.actorId}` : null;
  };
  // Keep listening in the gaps between packets (AI thinking, reaction prompts).
  let offPan: (() => void) | undefined;
  const yieldCamera = () => {
    pannedTurnKey = currentTurnKey();
    for (const run of runs) run.camera?.dispose();
  };
  const clearEffects = () => {
    api.projectiles?.cancel?.();
    api.particles?.combat?.cancel?.();
  };
  const cancelAll = () => {
    for (const r of runs) {
      r.cancelled = true;
      r.camera?.dispose();
    }
    runs.clear();
  };
  return {
    get active() {
      return runs.size > 0;
    },
    cancel() {
      offPan?.();
      offPan = undefined;
      pending = undefined;
      pannedTurnKey = null;
      cancelAll();
      clearEffects();
    },
    async present(events) {
      if (runs.size) clearEffects();
      cancelAll();
      const queue = api.session?.presentation;
      const gen = queue && 'generation' in queue ? Number(queue.generation) : undefined;
      if (generation !== gen) {
        if (generation !== undefined) clearEffects();
        pending = undefined;
      }
      generation = gen;
      if (opts.followTurns) offPan ??= api.onCameraPan?.(yieldCamera);
      // A new local command reclaims the shot, not a continuation after a reaction.
      const local = opts.followTurns ? api.session?.input?.actor : undefined;
      if (local && events.some((e) => e.t === 'actionDeclared' && e.actor === local)) pannedTurnKey = null;
      if (pending && events[0]?.seq === pending.nextSeq) events = [pending.decl, ...events];
      pending = undefined;
      // Summons currently emit the typed event AND a legacy flag. Play one reveal.
      events = events.filter((e, i) => {
        if (e.t !== 'flag') return true;
        const prev = events[i - 1];
        if (prev?.t !== 'spawned' && prev?.t !== 'despawned') return true;
        const sc = spawnChangeOf(e);
        return sc?.id !== prev.who || sc.op !== (prev.t === 'spawned' ? 'spawn' : 'despawn');
      });
      const last = events.at(-1);
      if (last?.t === 'reactionPrompt' && last.prompt.reaction === 'counterspell') {
        const decl = events.findLast((e): e is Declared => e.t === 'actionDeclared');
        if (decl && decl.actor === last.prompt.trigger.actor && decl.action === last.prompt.trigger.action) {
          pending = { decl, nextSeq: last.seq + 1 };
          events = events.filter((e) => e !== decl);
        }
      }
      const turnKey = currentTurnKey();
      if (turnKey !== pannedTurnKey) pannedTurnKey = null;
      const run = {
        cancelled: false,
        camera: opts.followTurns
          ? createDirector(api, {
              initiallySuppressed: turnKey !== null && turnKey === pannedTurnKey,
              onTurn: () => {
                pannedTurnKey = null;
              },
            })
          : undefined,
      };
      runs.add(run);
      const check = () => {
        if (run.cancelled || (queue && 'generation' in queue && queue.generation !== gen)) throw new PresentCancelled();
      };
      try {
        await createRun(guardPresentApi(api, check), hooks, opts, check, run.camera)(events);
      } catch (err) {
        if (!(err instanceof PresentCancelled)) throw err;
        if (!run.cancelled) clearEffects();
      } finally {
        if (runs.delete(run)) run.camera?.dispose();
      }
    },
  };
}

const BATTLE_CRY = new Set(['rage', 'actionSurge', 'secondWind', 'recklessAttack', 'bardicInspiration']);
const BRACE = new Set(['dodge', 'patientDefense', 'stepOfTheWind', 'standUp', 'steadyAim', 'bladeWard']);
const INVOKE = new Set([
  'wildShape',
  'revertWildShape',
  'sacredWeapon',
  'innateSorcery',
  'bless',
  'haste',
  'shieldOfFaith',
  'mirrorImage',
  'barkskin',
  'frostArmor',
  'armorOfAgathys',
  'goodberry',
  'magic',
  'mistyStep',
  'channelDivinity',
  'quickenedSpell',
  'empoweredSpell',
  'shillelagh',
  'layOnHands',
  'preserveLife',
  'divineSpark',
  'turnUndead',
]);
const CHANNEL = new Set([
  'arcaneEye',
  'banishment',
  'blackTentacles',
  'blight',
  'charmMonster',
  'compulsion',
  'confusion',
  'conjureAnimals',
  'conjureMinorElementals',
  'conjureWoodlandBeings',
  'divination',
  'dominateBeast',
  'faithfulHound',
  'fountOfMoonlight',
  'giantInsect',
  'graspingVine',
  'guardianOfFaith',
  'hallucinatoryTerrain',
  'locateCreature',
  'moveConjureAnimals',
  'moveWaterySphere',
  'phantasmalKiller',
  'polymorph',
  'psychicLance',
  'redirectCompulsion',
  'resonantToll',
  'revertPolymorph',
  'shadowOfMoil',
  'sorceryIncarnate',
  'summonAberration',
  'summonBeast',
  'summonConstruct',
  'summonElemental',
  'summonFey',
  'summonUndead',
  // Wave 2A / 2B L9–12 channel spells
  'chainLightning',
  'disintegrate',
  'sunbeam',
  'sunbeamRay',
  'sunbeamRepeat',
  'repeatSunbeam',
  'harm',
  'circleOfDeath',
  'massSuggestion',
  'ottoIrresistibleDance',
  'eyebite',
  'eyebiteRepeat',
  'repeatEyebite',
  'mentalPrison',
  'fleshToStone',
  'tashaBubblingCauldron',
  'drawCauldron',
  'summonFiend',
  'conjureFey',
  'feyGuardianStrike',
  'arcaneGate',
  'bonesOfTheEarth',
  'dawn',
  'moveDawn',
  'bigbysHand',
  'dominatePerson',
  'holdMonster',
  'telekinesis',
  'telekineticPull',
  'summonDragon',
  'summonCelestial',
  // Wave 2C L13–14 channel spells
  'forcecage',
  'fingerOfDeath',
  'delayedBlastFireball',
  'reverseGravity',
  'mordenkainenSword',
  'crownOfStars',
  'conjureCelestial',
  'moveCelestial',
  'moveWhirlwind',
  'eyeRay',
  'eyeRayVolley',
  'eyeRayDisintegration',
  'eyeRayParalyzing',
  'eyeRayFear',
  'eyeRayTelekinetic',
  'eyeRayEnervation',
  'disintegrationRay',
  'paralyzingRay',
  'fearRay',
  'telekineticRay',
  'enervationRay',
  // Wave 2D L15–16 VIII-circle channel spells
  'powerWordStun',
  'befuddlement',
  'dominateMonster',
  'maze',
]);
const SMITE_CLEAVE = new Set([
  'staggeringSmite',
  'eldritchSmite',
  'branchesOfTheTree',
  'divineSmite',
  'searingSmite',
  'shiningSmite',
  'thunderousSmite',
  'wrathfulSmite',
  'banishingSmite',
  'abyssalFork',
  'barbedTail',
  'infernalFlurry',
  'radiantLance',
  'twinLances',
  'titanSlam',
  'titanBarrage',
  'strikeMordenkainenSword',
  'tempestGreatsword',
  'tempestFlurry',
  'crimsonRend',
  'crimsonRendCombo',
  'dreadClaw',
  'vampireCombo',
  'vampireClaw',
  'vampireBite',
]);
const WARD_GUARD = new Set([
  'projectedWard',
  'countercharm',
  'deathWard',
  'auraOfProtection',
  'auraOfLife',
  'auraOfPurity',
  'auraOfVitality',
  'vitalityPulse',
  'stoneskin',
  'bastionOfLaw',
  'wholenessOfBody',
  'fireShield',
  'freedomOfMovement',
  'resilientSphere',
  'privateSanctum',
  'globeOfInvulnerability',
  'trueSeeing',
  'heroesFeast',
  'heal',
  'resistDance',
  'breachPrison',
  'escapePillar',
  'circleOfPower',
  'greaterRestoration',
  'massCureWounds',
  'powerWordFortify',
  'regenerate',
  'escapeWhirlwind',
  // Wave 2D L15–16 VIII-circle ward spells
  'antimagicField',
  'holyAura',
  'mindBlank',
]);
const PHASE_BLINK = new Set([
  'dimensionDoor',
  'shadowStep',
  'trickstersTransposition',
  'mistyEscape',
  'feyStepSpirit',
  'feyStep',
  'greaterInvisibility',
  'blink',
  'scatter',
  'mislead',
  'shadowDash',
]);
const ELEMENTAL_BURST = new Set([
  'environmentalBurst',
  'wallOfFire',
  'iceStorm',
  'vitriolicSphere',
  'stormSphere',
  'sickeningRadiance',
  'controlWater',
  'waterySphere',
  'stoneShape',
  'bladeBarrier',
  'wallOfIce',
  'wallOfStone',
  'wallOfForce',
  'coneOfCold',
  'poisonBreath',
  'flameStrike',
  'cloudkill',
  'insectPlague',
  'conjureElemental',
  'destructiveWave',
  'synapticStatic',
  'wingGust',
  'prismaticSpray',
  'fireStorm',
  'whirlwind',
  'detonateFireball',
  'divineWord',
  'crimsonFireBreath',
  'fireBreath',
  'lightningStrike',
  'thunderclapWave',
  'frightfulPresence',
  'crimsonWingAttack',
  'wingAttack',
  'antimagicCone',
  'antimagicConeSweep',
  // Wave 2D L15–16 VIII-circle elemental/area bursts
  'sunburst',
  'incendiaryCloud',
  'earthquake',
  'maddeningDarkness',
  'horridWilting',
]);
const BEAST_ROAR = new Set([
  'giantApeFist',
  'giantCrocodileBite',
  'polarBearClaw',
  'constrictorBite',
  'trexBite',
  'faithfulHoundBite',
  'giantInsectPoisonJab',
  'bestialRend',
  'beastMaul',
  'beastMaulForce',
]);
const PRIMAL = new Set([
  'entangle',
  'hailOfThorns',
  'thornWhip',
  'barkskin',
  'shillelagh',
  'goodberry',
  'conjureWoodlandBeings',
  'fountOfMoonlight',
  'graspingVine',
  'lashGraspingVine',
  'giantInsect',
  'polymorph',
  'waterySphere',
  'controlWater',
  'conjureAnimals',
  'summonBeast',
  'summonFey',
  'branchesOfTheTree',
  'conjureFey',
  'feyGuardianStrike',
  'bonesOfTheEarth',
]);
const DIVINE = new Set([
  'wordOfRadiance',
  'turnUndead',
  'preserveLife',
  'divineSpark',
  'sacredWeapon',
  'bless',
  'shieldOfFaith',
  'spiritualWeaponStrike',
  'guardianOfFaith',
  'deathWard',
  'auraOfLife',
  'auraOfPurity',
  'auraOfVitality',
  'vitalityPulse',
  'divination',
  'staggeringSmite',
  'shiningSmite',
  'freedomOfMovement',
  'heal',
  'harm',
  'sunbeam',
  'sunbeamRepeat',
  'repeatSunbeam',
  'bladeBarrier',
  'heroesFeast',
  'dawn',
  'moveDawn',
  'radiantLance',
  'twinLances',
  'conjureCelestial',
  'moveCelestial',
  'powerWordFortify',
  'divineWord',
  'crownOfStars',
  'launchStar',
  'holyAura',
  'sunburst',
]);

const BEAST_BITES = new Set([
  'beastBite',
  'direBite',
  'direWolfBite',
  'giantApeFist',
  'giantCrocodileBite',
  'polarBearClaw',
  'constrictorBite',
  'trexBite',
  'faithfulHoundBite',
  'giantInsectPoisonJab',
  'bestialRend',
  'beastMaul',
  'beastMaulForce',
]);

const NON_PROJECTILE_TARGET_SPELLS = new Set([
  'forcefulHand',
  'graspingHand',
  'versatileTrickster',
  'viciousMockery',
  'hex',
  'hailOfThorns',
  'divineSmite',
  'searingSmite',
  'shiningSmite',
  'thunderousSmite',
  'wrathfulSmite',
  'staggeringSmite',
  'eldritchSmite',
  'holdPerson',
  'command',
  'bane',
  'blight',
  'banishment',
  'psychicLance',
  'charmMonster',
  'dominateBeast',
  'phantasmalKiller',
  'polymorph',
  'resilientSphere',
  'graspingVine',
  'lashGraspingVine',
  'redirectCompulsion',
  'resonantToll',
  'branchesOfTheTree',
  // Wave 2B non-projectile save/auto spells (routed to HighSpells VFX)
  'chainLightning',
  'disintegrate',
  'heal',
  'harm',
  'heroesFeast',
  'trueSeeing',
  'massSuggestion',
  'ottoIrresistibleDance',
  'eyebite',
  'eyebiteRepeat',
  'repeatEyebite',
  'mentalPrison',
  'fleshToStone',
  'scatter',
  'feyGuardianStrike',
  'dominatePerson',
  'holdMonster',
  'telekinesis',
  'greaterRestoration',
  // Wave 2C non-projectile save/auto spells (routed to HighSpells VFX)
  'fingerOfDeath',
  'powerWordFortify',
  'regenerate',
  'strikeMordenkainenSword',
  'eyeRay',
  'eyeRayVolley',
  'eyeRayDisintegration',
  'eyeRayParalyzing',
  'eyeRayFear',
  'eyeRayTelekinetic',
  'eyeRayEnervation',
  'disintegrationRay',
  'paralyzingRay',
  'fearRay',
  'telekineticRay',
  'enervationRay',
  'dreadClaw',
  'vampireCombo',
  'vampireBite',
  'vampireClaw',
  // Wave 2D non-projectile save/auto spells (routed to HighSpells VFX)
  'powerWordStun',
  'mindBlank',
  'dominateMonster',
  'befuddlement',
  'maze',
]);

const TELEPORT_PORTAL_STYLE: Readonly<Record<string, 'arcane' | 'shadow' | 'fey' | 'trickster'>> = {
  epicTeleport: 'shadow',
  fiendTeleport: 'shadow',
  moonlightStep: 'fey',
  arcaneCharge: 'arcane',
  dimensionDoor: 'arcane',
  shadowStep: 'shadow',
  mistyEscape: 'shadow',
  trickstersTransposition: 'trickster',
  feyStepSpirit: 'fey',
  feyStep: 'fey',
  mistyStep: 'fey',
};

export function safeNpcSpeed(mult = 1): number {
  return Number.isFinite(mult) ? Math.max(1, mult) : 1;
}

export function actionAnimation(id: string, style: ActionStyle, twoHanded = false): AnimState {
  if (CHANNEL.has(id) || id === 'timeStop' || id === 'wish' || id === 'greaterDivineIntervention') return 'channel';
  if (id === 'meteorSwarm' || id === 'constellationNova' || id === 'abyssalFirestorm') return 'elemental_burst';
  if (SMITE_CLEAVE.has(id)) return 'smite_cleave';
  if (WARD_GUARD.has(id)) return 'ward_guard';
  if (id === 'lichTouch') return 'cast';
  if (id === 'searingBurst' || id === 'eclipseWave' || id === 'disruptLife') return 'elemental_burst';
  if (PHASE_BLINK.has(id) || TELEPORT_PORTAL_STYLE[id]) return 'phase_blink';
  if (ELEMENTAL_BURST.has(id)) return 'elemental_burst';
  if (BEAST_ROAR.has(id)) return 'beast_roar';
  if (BATTLE_CRY.has(id)) return 'rally';
  if (BRACE.has(id)) return 'guard';
  if (INVOKE.has(id)) return 'invoke';
  if (id === 'thornWhip' || id === 'chillTouch' || id === 'lashGraspingVine') return 'cast';
  if (style === 'ranged') return 'attack_ranged';
  if (style === 'self') return 'interact';
  if (style !== 'melee') return 'cast';
  return twoHanded &&
    !BEAST_BITES.has(id) &&
    !['offhandAttack', 'unarmedStrike', 'flurryOfBlows', 'spiritualWeaponStrike'].includes(id)
    ? 'attack_heavy'
    : 'attack_melee';
}

const UP_VEC = new THREE.Vector3(0, 1, 0);
const EPIC_STRIKES = new Set([
  'seraphGreatsword',
  'seraphFlurry',
  'seraphLongbow',
  'lichTouch',
  'lichBolt',
  'balorLongsword',
  'balorWhip',
  'balorCombo',
  'eclipseGreatsword',
  'eclipseFlurry',
]);
const EPIC_NOVAS = new Set(['searingBurst', 'disruptLife', 'eclipseWave']);
const STEALTH = new Set([
  'hidden',
  'invisible',
  'greaterInvisibility',
  'vanished',
  'misled',
  'mistyEscapeVeil',
  'psychicVeil',
]);
export function isStealthStatus(id: string): boolean {
  return STEALTH.has(id);
}
const EXTRA_STRIKES = new Map<string, string>([
  ['steelWindStrike', 'force'],
  ['fiendClaw', 'necrotic'],
  ['fiendFire', 'fire'],
  ['fiendSlash', 'slashing'],
  ['astralBlade', 'necrotic'],
  ['astralBladeCombo', 'necrotic'],
  ['glacialAxe', 'cold'],
  ['glacialAxeCombo', 'cold'],
  ['obsidianRend', 'fire'],
  ['obsidianRendCombo', 'fire'],
  ['tailPush', 'bludgeoning'],
]);
function horizontal(v: THREE.Vector3) {
  const len = v.setY(0).length();
  return Number.isFinite(len) && len > 1e-5 ? v.divideScalar(len) : v.set(0, 0, 1);
}
const CHROMATIC_ELEMENTS = new Set<string>(['fire', 'cold', 'lightning', 'acid', 'thunder', 'poison']);

/** Подача одного пакета: все функции замкнуты на `api` с жетоном этого пакета. */
function createRun(
  api: PresentApi,
  hooks: Hooks,
  opts: PresenterOptions,
  check: () => void,
  camera: ReturnType<typeof createDirector> | undefined,
): (events: GameEvent[]) => Promise<void> {
  const baseSpeed = Number.isFinite(opts.speed) && opts.speed > 0 ? opts.speed : 1;
  const npcMult = (_actorId?: EntityId): number =>
    THREE.MathUtils.clamp(baseSpeed * safeNpcSpeed(opts.getNpcSpeed?.()), 0.1, 8);
  const sp = (ms: number, actorId?: EntityId) => ms / npcMult(actorId);
  const delivered = new Set<GameEvent>();
  const lethalHits = new Set<GameEvent>();
  let plan: BeatPlan | undefined;
  const impact = (events: readonly (GameEvent | undefined)[]) => {
    check();
    if (!opts.onImpact) return;
    const list = events.filter((x): x is GameEvent => {
      if (!x || delivered.has(x)) return false;
      delivered.add(x);
      return true;
    });
    if (!list.length) return;
    opts.onImpact(list);
    check();
    if (plan?.profile === 'bossFinish' && npcMult(plan.actor) <= 1 && list.some((e) => e.seq === plan?.anchorSeq))
      camera?.killBeat(plan);
  };

  /**
   * Перехват скина. `false` — перехвата нет, подавать по умолчанию; `true` — событие обработано (промис перехвата
   * дождались, но не дольше предела на `events` событий). `stock` — стандартная подача для `api.default`.
   */
  async function overridden(e: GameEvent, stock: () => Promise<void>, events: number): Promise<boolean> {
    const h = hooks.presentOverride;
    if (!h) return false;
    const oapi = Object.create(api) as PresentOverrideApi;
    oapi.default = (x: GameEvent) => (x === e ? stock() : presentEvent(x, true));
    const r = h(e, oapi);
    if (r === true) return true;
    if (r && typeof (r as Promise<void>).then === 'function') {
      await withTimeout((r as Promise<void>).catch(swallow), OVERRIDE_TIMEOUT_PER_EVENT_MS * events);
      check();
      return true;
    }
    return false;
  }

  const play = (c: CharacterView | undefined, s: AnimState, variant?: number, actorId?: EntityId) => {
    check();
    if (!c) return { impact: Promise.resolve(), done: Promise.resolve() };
    const mult = npcMult(actorId);
    const playOpts: { variant?: number; timeScale?: number } = {};
    if (variant !== undefined) playOpts.variant = variant;
    if (mult !== 1) playOpts.timeScale = mult;
    return c.animator.play(s, playOpts);
  };

  // ─── Попадание и промах ────────────────────────────────────────────────────

  /** Какие попадания подсвечивают цель (огонь, сила, свет, холод, молния, психика, кислота, яд, некротика). */
  const FLASH_OF: Record<string, string> = {
    fire: '#ff7a24',
    force: '#b48cff',
    radiant: '#ffd770',
    cold: '#8fd8ff',
    lightning: '#b8d8ff',
    thunder: '#8faaff',
    psychic: '#d966ff',
    acid: '#a6f03c',
    poison: '#8cd642',
    necrotic: '#80e88a',
  };

  async function performMove(e: Extract<GameEvent, { t: 'moved' }>, jump = e.kind === 'jump') {
    const { actor, path } = e;
    const forced = e.kind === 'forced';
    if (api.reducedMotion?.()) camera?.frame(path.at(-1), false);
    else if (forced) await camera?.acquire(path[0], false);
    impact([e]);
    const stop = camera?.move(actor, forced);
    try {
      if (jump) return await performJump(actor, path);
      const aiK = npcMult(actor);
      const len = path.reduce(
        (acc, p, i) => (i === 0 ? 0 : acc + Math.hypot(p.x - (path[i - 1] as Vec3).x, p.z - (path[i - 1] as Vec3).z)),
        0,
      );
      await withTimeout(
        api.session.live.arrival(actor),
        (len / Math.max(0.5, api.session.live.speed * aiK)) * 1000 + 1500 / aiK,
      );
    } finally {
      stop?.();
    }
    if (forced) await camera?.acquire(path.at(-1));
  }

  async function performJump(actor: EntityId, path: Vec3[]): Promise<void> {
    const from = path[0];
    const to = path[path.length - 1];
    if (!from || !to) return;
    const aiK = npcMult(actor);
    api.faceToward(actor, to);
    const len = Math.hypot(to.x - from.x, to.z - from.z);
    const fromPt = new THREE.Vector3(from.x, from.y, from.z);
    const landPt = new THREE.Vector3(to.x, to.y, to.z);
    if (api.jump) {
      dustRing(api.particles, fromPt, 0.36, 12, aiK);
      await withTimeout(
        api.jump(actor, from, to, {
          speed: aiK,
          onLand: () => {
            dustRing(api.particles, landPt, 0.6, 26, aiK);
            api.particles.combat?.wave(landPt, '#e8d8bc', 1.15, 0.28 / aiK);
          },
        }),
        sp(2200, actor) + (len * 180) / aiK,
      );
      if (api.session?.live?.arrival) {
        await withTimeout(api.session.live.arrival(actor), 800 / aiK);
      }
      return;
    }
    const c = api.character(actor);
    if (c) play(c, 'jump', undefined, actor);
    if (api.session?.live?.arrival) {
      await withTimeout(
        api.session.live.arrival(actor),
        (len / Math.max(0.5, api.session.live.speed * aiK)) * 1000 + 1500 / aiK,
      );
    }
    dustRing(api.particles, landPt, 0.6, 26, aiK);
    api.particles.combat?.wave(landPt, '#e8d8bc', 1.15, 0.28 / aiK);
  }

  function keyLight(at: THREE.Vector3, color: string, peak: number, duration: number) {
    const power = api.reducedMotion?.() ? peak * 0.46 : peak;
    if (!api.particles.combat?.spectacle?.flash(at, color, power, duration)) api.flash(at, color, power, duration);
  }
  function freeze(seconds: number, tempo: number, minimum = 0.035) {
    api.hitStop?.(THREE.MathUtils.clamp(seconds / tempo, minimum, 0.075));
  }

  function epic(
    action: string,
    who: EntityId,
    at?: THREE.Vector3 | null,
    targets?: THREE.Vector3[],
    departure?: Vec3,
    targetGap?: number,
  ) {
    const ground = api.point(who, 'feet') ?? undefined;
    const travel = action === 'boonOfDimensionalTravel' || action === 'boonDimensionalStep';
    const from = travel ? (departure ? new THREE.Vector3().copy(departure) : ground) : api.point(who, 'chest');
    if (!from) return;
    const id = motifOf(action),
      speed = npcMult(who);
    const fx = api.particles.combat;
    const capstone = CAPSTONES.has(id);
    if (capstone || id.startsWith('boonOf')) {
      const color = accent(id);
      if (capstone) {
        if (!api.reducedMotion?.()) fx?.spectacle?.pulse(color, speed);
        freeze(0.064, speed);
        api.shake(0.32, 0.34 / speed);
      }
      if (ground && (id === 'holyNimbus' || id === 'greaterDivineIntervention'))
        fx?.spectacle?.scar('sigil', ground, 3.8);
      keyLight(
        (travel || id === 'boonOfIrresistibleOffense') && at ? at : from,
        color,
        capstone ? 24 : 14,
        0.48 / speed,
      );
    }
    fx?.highSpell({
      action,
      from,
      ground,
      at: at ?? from,
      targets,
      targetGap,
      reducedMotion: api.reducedMotion?.(),
      speed,
    });
  }

  function hasEpic(who: EntityId, feature: string, classId?: string) {
    const c = api.session.getState?.()?.entities?.[who];
    return (
      c?.features?.includes(feature) ||
      c?.epicBoonIds?.includes(feature) ||
      (classId && c?.classes?.some((cl) => cl.classId === classId && cl.level === 20))
    );
  }

  function epicCrit(roll: RollBreakdown, target?: EntityId) {
    if (
      roll.kind !== 'attack' ||
      roll.kept !== 20 ||
      !roll.d20.includes(20) ||
      roll.outcome !== 'critSuccess' ||
      !target
    )
      return;
    if (hasEpic(roll.who, 'boonOfIrresistibleOffense'))
      epic('boonOfIrresistibleOffense', roll.who, api.point(target, 'chest'));
  }

  // Reactions carry the reactor, not the victim of the attack or the owner of the modified roll.
  const reactionTargets = new WeakMap<GameEvent, EntityId>();

  function celestialSlash(at: THREE.Vector3, speed: number) {
    const fx = api.particles.combat;
    if (speed === 1) fx?.slash(at, 'radiant');
    else fx?.slash(at, 'radiant', speed);
  }

  async function hit(
    target: EntityId,
    type: DamageType | string,
    from: THREE.Vector3 | null,
    crit: boolean,
    lethal: boolean,
    melee?: boolean,
    actorId?: EntityId,
    customFlash = false,
    resisted?: 'resist' | 'immune' | 'vulnerable',
    heavy = false,
    stagedImpact = false,
  ) {
    const tc = api.character(target);
    const chest = api.point(target, 'chest');
    const tempo = npcMult(actorId);
    if (chest) {
      if (resisted === 'immune') {
        // Immunity is a clean rejection: shield/ricochet only, never meat-hit,
        // recoil, hit-stop or critical camera shake.
        api.particles.combat?.shield(chest, tc?.height ?? 1.7, tempo);
        saveDeflect(api.particles, chest, tempo);
        api.particles.combat?.wave(chest, '#ffde87', 0.85, 0.22 / tempo, true);
        api.flash(chest, '#d9f4ff', 8, 0.22 / tempo);
      } else {
        const strength = resisted === 'resist' ? 0.5 : resisted === 'vulnerable' ? 1.5 : 1;
        impactBurst(api.particles, chest, type, from ?? undefined, crit, tempo, strength);
        if (melee ?? ['melee', 'slashing', 'piercing', 'bludgeoning'].includes(type))
          api.particles.combat?.slash(chest, type, tempo);
        if (crit) api.particles.combat?.crit(chest, tempo);
        const glow = FLASH_OF[type];
        if (!customFlash && !stagedImpact && (crit || lethal))
          keyLight(chest, glow ?? '#ffda85', 16 * strength, 0.35 / tempo);
        else if (!customFlash && (glow || resisted)) api.flash(chest, glow ?? '#ffda85', 6 * strength, 0.35 / tempo);
        if (resisted === 'resist')
          api.particles.combat?.wardDeflect(chest, null, 'projected', tc?.height ?? 1.7, tempo);
        if (resisted === 'vulnerable') api.particles.combat?.wave(chest, '#ff244d', 1.35, 0.26 / tempo, true);
      }
    }
    if (resisted !== 'immune' && (crit || lethal || heavy || resisted === 'vulnerable')) {
      const feet = api.point(target, 'feet');
      if (feet) dustRing(api.particles, feet, lethal ? 0.85 : 0.5, lethal ? 24 : 10, tempo);
      if (crit || lethal) {
        if (!stagedImpact) {
          freeze(lethal ? 0.075 : 0.055, tempo, 0.045);
          api.shake(lethal ? 0.31 : 0.21, 0.23 / tempo);
        }
        if (feet && lethal) api.particles.combat?.wave(feet, '#ffc056', 1.8, 0.56 / tempo);
      } else if (!stagedImpact && resisted !== 'resist') {
        freeze(0.035, tempo);
        api.shake(0.09);
      }
    }
    if (
      tc &&
      resisted !== 'immune' &&
      !lethal &&
      tc.animator.baseState !== 'dead' &&
      tc.animator.baseState !== 'downed'
    )
      play(tc, 'hit', undefined, actorId);
    await api.wait(sp(120, actorId));
  }

  // Extra damage types color the same contact without restarting the reaction clip.
  function secondaryHit(d: Extract<GameEvent, { t: 'damage' }>, src: THREE.Vector3 | null, tempo: number) {
    const chest = api.point(d.target, 'chest');
    if (!chest) return;
    impactBurst(
      api.particles,
      chest,
      d.type,
      src ?? undefined,
      false,
      tempo,
      d.resisted === 'resist' ? 0.5 : d.resisted === 'vulnerable' ? 1.5 : 1,
    );
    if (d.resisted === 'resist')
      api.particles.combat?.wardDeflect(chest, null, 'projected', api.character(d.target)?.height ?? 1.7, tempo);
    if (d.resisted === 'vulnerable') api.particles.combat?.wave(chest, '#ff244d', 1.35, 0.26 / tempo, true);
  }

  async function miss(
    target: EntityId,
    from: THREE.Vector3 | null,
    missPoint?: THREE.Vector3 | null,
    element?: DamageType | string,
    actorId?: EntityId,
  ) {
    const tc = api.character(target);
    if (tc && tc.animator.baseState !== 'dead' && tc.animator.baseState !== 'downed')
      play(tc, 'dodge', undefined, actorId);
    if (missPoint) {
      missFizzle(api.particles, missPoint, element, npcMult(actorId));
    } else {
      const chest = api.point(target, 'chest') ?? api.point(target, 'feet');
      if (chest) {
        const dir = from ? chest.clone().sub(from).setY(0) : new THREE.Vector3(1, 0, 0);
        if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
        else dir.normalize();
        const perp = new THREE.Vector3().crossVectors(dir, UP_VEC).normalize();
        missFizzle(api.particles, chest.clone().addScaledVector(perp, 0.55), element, npcMult(actorId));
      }
    }
    await api.wait(sp(120, actorId));
  }

  function deflect(target: EntityId, actorId?: EntityId) {
    const tc = api.character(target);
    if (tc && tc.animator.baseState !== 'dead' && tc.animator.baseState !== 'downed')
      play(tc, 'dodge', undefined, actorId);
    const chest = api.point(target, 'chest');
    if (chest) saveDeflect(api.particles, chest, npcMult(actorId));
  }

  // ─── Отдельные события ─────────────────────────────────────────────────────

  let pendingPortalStyle: 'arcane' | 'shadow' | 'fey' | 'trickster' | null = null;

  async function presentEvent(e: GameEvent, skipOverride = false, contextActor?: EntityId): Promise<void> {
    if (!skipOverride && hooks.presentOverride && (await overridden(e, () => presentEvent(e, true, contextActor), 1)))
      return;
    switch (e.t) {
      case 'moved': {
        if (e.kind === 'teleport') {
          const from = e.path[0];
          const to = e.path[e.path.length - 1];
          const portalStyle = pendingPortalStyle;
          pendingPortalStyle = null;
          const aiK = npcMult(e.actor);
          if (from) {
            const fp = new THREE.Vector3().copy(from);
            dustRing(api.particles, fp, 0.4, 20, aiK);
            if (portalStyle) api.particles.combat?.portalBlink(fp, portalStyle, false, aiK);
          }
          await camera?.acquire(to);
          impact([e]);
          if (to) {
            const tp = new THREE.Vector3().copy(to);
            dustRing(api.particles, tp, 0.4, 20, aiK);
            if (portalStyle) {
              api.particles.combat?.portalBlink(tp, portalStyle, true, aiK);
              const flashCol =
                portalStyle === 'shadow'
                  ? '#6d2cd8'
                  : portalStyle === 'fey'
                    ? '#88f4ff'
                    : portalStyle === 'trickster'
                      ? '#ffd966'
                      : '#b87cff';
              api.flash(tp.clone().add(new THREE.Vector3(0, 1.0, 0)), flashCol, 10, 0.4 / aiK);
            }
            if (camera) await api.wait(sp(220, e.actor));
          }
          return;
        }
        return performMove(e);
      }
      case 'damage': {
        if (!contextActor && camera) await camera.acquire(api.point(e.target, 'chest'), false);
        impact([e]);
        const from = e.source ? api.point(e.source, 'chest') : null;
        await hit(
          e.target,
          e.type,
          from,
          e.crit,
          lethalHits.has(e),
          undefined,
          contextActor ?? e.source,
          false,
          e.resisted,
          e.amount >= 12,
        );
        return;
      }
      case 'reactionPrompt': {
        if (!camera) return;
        const { who, trigger } = e.prompt;
        const cause = trigger.actor ?? trigger.roll?.who ?? trigger.target;
        await camera.acquire(camera.pair(api.point(who, 'chest'), cause ? api.point(cause, 'chest') : null));
        return;
      }
      case 'fieldStarted':
      case 'fieldWarning':
      case 'fieldResolved':
      case 'fieldCancelled':
        // The subscribed field layer owns the effect, not the end-of-packet drain.
        impact([e]);
        return;
      case 'castCommitted':
        // Loaded continuation with no declaration in this presenter.
        impact([e]);
        return;
      case 'reactionUsed': {
        const chest = api.point(e.who, 'chest');
        const feet = api.point(e.who, 'feet');
        const shifted = await camera?.acquire(chest);
        impact([e]);
        if (!chest) return;
        const c = api.character(e.who);
        const aiK = npcMult(contextActor ?? e.who);
        const h = c?.height ?? 1.7;
        const r = e.reaction;
        if (WAVE4B_CAPSTONES.has(r)) {
          const target = e.target ?? reactionTargets.get(e) ?? contextActor;
          epic(r, e.who, target ? api.point(target, 'chest') : chest);
        } else if (r === 'counterspell') {
          api.particles.combat?.counterspell(chest, aiK);
          api.flash(chest, '#7f4bff', 10, 0.35 / aiK);
          api.shake(0.13);
          const caster = contextActor && api.point(contextActor, 'chest');
          if (caster && caster.distanceToSquared(chest) > 0.01) api.particles.combat?.psychicLance(chest, caster, aiK);
        } else if (
          r === 'opportunityAttack' ||
          r === 'riposte' ||
          r === 'hellishRebuke' ||
          r === 'sentinelStrike' ||
          r === 'polearmOpportunity'
        ) {
          api.particles.combat?.wave(chest, '#ff531a', 1.4, 0.35 / aiK);
          api.flash(chest, '#ff6834', 9, 0.32 / aiK);
        } else if (
          r === 'shield' ||
          r === 'parry' ||
          r === 'maneuverParry' ||
          r === 'defensiveDuelist' ||
          r === 'initiateShield' ||
          r === 'shieldDeflect' ||
          r === 'heavyArmorMaster'
        ) {
          if (c && r === 'defensiveDuelist') play(c, 'ward_guard', undefined, e.who);
          api.particles.combat?.shield(chest, h, aiK);
          api.flash(chest, r === 'defensiveDuelist' ? '#ffe074' : '#78ccff', 8, 0.32 / aiK);
        } else if (
          r === 'projectedWard' ||
          r.startsWith('bastionShield') ||
          r === 'protectiveField' ||
          r === 'personalField' ||
          r === 'valorDefense' ||
          r === 'interception' ||
          r === 'protection' ||
          r === 'chainMasterResistance' ||
          r === 'uncannyDodge' ||
          r === 'deflectAttacks'
        ) {
          if (c) play(c, 'ward_guard', undefined, e.who);
          api.particles.combat?.wardDeflect(
            chest,
            null,
            r.startsWith('bastionShield') ? 'bastion' : 'projected',
            h,
            aiK,
          );
          api.flash(chest, r.startsWith('bastionShield') ? '#ffe074' : '#64d4ff', 10, 0.38 / aiK);
        } else if (r === 'countercharm' || r === 'cuttingWords') {
          if (c) play(c, 'ward_guard', undefined, e.who);
          api.particles.combat?.sonicChime(feet ?? chest, r === 'countercharm' ? 3.0 : 1.9, '#ffe074', aiK);
          api.flash(chest, '#ffe074', 10, 0.4 / aiK);
        } else if (r === 'mistyEscape') {
          if (c) play(c, 'phase_blink', undefined, e.who);
          api.particles.combat?.portalBlink(feet ?? chest, 'shadow', false, aiK);
          api.flash(chest, '#7a34d8', 10, 0.38 / aiK);
        } else if (r === 'branchesOfTheTree') {
          if (c) play(c, 'smite_cleave', undefined, e.who);
          api.particles.combat?.wave(feet ?? chest, '#5ce67e', 2.4, 0.44 / aiK);
          api.flash(chest, '#6ef28a', 10, 0.4 / aiK);
        } else if (r === 'darkOnesOwnLuck') {
          api.particles.combat?.omenHalo(feet ?? chest, 'fiend', h, aiK);
          api.flash(chest, '#ff5228', 10, 0.42 / aiK);
        } else if (r === 'cosmicWeal' || r === 'cosmicWealSelf' || r === 'cosmicWoe' || r === 'cosmicWoeCast') {
          api.particles.combat?.omenHalo(feet ?? chest, 'cosmic', h, aiK);
          api.flash(chest, '#88c4ff', 10, 0.42 / aiK);
        } else if (
          r === 'bendLuckBoon' ||
          r === 'bendLuckBane' ||
          r === 'bendLuckCast' ||
          r === 'restoreBalance' ||
          r === 'portentBoon' ||
          r === 'portentDoom' ||
          r === 'personalPortent' ||
          r === 'portentResistance' ||
          r === 'luckyDisrupt' ||
          r === 'fanaticalFocus' ||
          r === 'psiBolsteredKnack'
        ) {
          const omenStyle = r === 'fanaticalFocus' ? 'divination' : r === 'psiBolsteredKnack' ? 'cosmic' : 'luck';
          api.particles.combat?.omenHalo(feet ?? chest, omenStyle, h, aiK);
          api.flash(chest, r === 'fanaticalFocus' ? '#ffe074' : '#ff88e8', 10, 0.4 / aiK);
        } else if (
          r === 'wardingFlare' ||
          r === 'guidedStrike' ||
          r === 'seekingSpell' ||
          r === 'precisionAttack' ||
          r === 'relentlessEndurance'
        ) {
          const col = r === 'relentlessEndurance' ? '#6ef29c' : '#ffe478';
          api.particles.combat?.wave(chest, col, r === 'wardingFlare' ? 2.4 : 1.7, 0.36 / aiK, true);
          api.flash(chest, col, 12, 0.4 / aiK);
        } else if (r === 'beguilingTwist' || r === 'beguilingTwistSelf') {
          api.particles.combat?.portalBlink(feet ?? chest, 'fey', false, aiK);
          api.flash(chest, '#c888ff', 10, 0.38 / aiK);
        } else if (r === 'inspiringMovement' || r === 'wolfPack') {
          api.particles.combat?.wave(feet ?? chest, r === 'wolfPack' ? '#6ef28a' : '#ffe074', 2.0, 0.38 / aiK);
          api.flash(chest, r === 'wolfPack' ? '#6ef28a' : '#ffe074', 9, 0.34 / aiK);
        } else if (
          r === 'firesBurn' ||
          r === 'frostsChill' ||
          r === 'hillsTumble' ||
          r === 'stonesEndurance' ||
          r === 'stormsThunder'
        ) {
          const col =
            r === 'firesBurn'
              ? '#ff6a18'
              : r === 'frostsChill'
                ? '#78e8ff'
                : r === 'stormsThunder'
                  ? '#5ceeff'
                  : '#d4b484';
          api.particles.combat?.wave(chest, col, 1.65, 0.36 / aiK, true);
          api.flash(chest, col, 10, 0.36 / aiK);
        } else if (r === 'moonlightBlaze') {
          api.particles.combat?.wave(chest, '#b8ecff', 2.0, 0.38 / aiK, true);
          api.flash(chest, '#c8f0ff', 11, 0.4 / aiK);
        } else if (
          r === 'legendaryResistance' ||
          r === 'indomitable' ||
          r === 'relentlessRage' ||
          r === 'disciplinedSurvivor'
        ) {
          api.particles.combat?.highSpell({
            action: r,
            from: chest,
            at: feet ?? chest,
            speed: aiK,
          });
          api.flash(chest, r === 'relentlessRage' ? '#ff3828' : '#ffd868', 13, 0.46 / aiK);
          api.shake(0.2);
        }
        if (shifted) await api.wait(sp(210, contextActor ?? e.who));
        return;
      }
      case 'healed':
      case 'tempHp': {
        const feet = api.point(e.target, 'feet');
        if (!contextActor) await camera?.acquire(feet, false);
        impact([e]);
        const c = api.character(e.target);
        if (feet) healBurst(api.particles, feet, c?.height ?? 1.7, e.t === 'tempHp', npcMult(contextActor ?? e.target));
        await api.wait(sp(250, contextActor ?? e.target));
        return;
      }
      case 'statusApplied': {
        impact([e]);
        if (e.statusId === 'wildShape' || e.statusId === 'polymorph') api.syncEntities?.();
        const c = api.character(e.target);
        if (!c) return;
        // В отличие от потери сознания, prone обратим даже в пределах одной пачки событий.
        if (e.statusId === 'prone' && c.animator.baseState !== 'dead')
          c.animator.setBase('downed', { prone: api.session.getState().entities[e.target]?.life.state === 'alive' });
        const statusSpeed = npcMult(contextActor ?? e.target);
        if (STEALTH.has(e.statusId)) {
          const feet = api.point(e.target, 'feet');
          if (feet) api.particles.combat?.veil(feet, false, statusSpeed);
        }
        if (e.statusId === 'wildShape') {
          const feet = api.point?.(e.target, 'feet');
          if (feet) {
            api.particles?.combat?.wildShapeBurst(feet, statusSpeed);
            api.flash?.(feet.clone().add(new THREE.Vector3(0, 1, 0)), '#6ef28a', 11, 0.5 / statusSpeed);
          }
        } else if (e.statusId === 'polymorph') {
          const feet = api.point?.(e.target, 'feet');
          if (feet) {
            api.particles?.combat?.polymorphSpiral(feet, statusSpeed);
            api.flash?.(feet.clone().add(new THREE.Vector3(0, 1, 0)), '#7cf29a', 12, 0.55 / statusSpeed);
          }
        } else if (e.statusId === 'banished') {
          const chest = api.point?.(e.target, 'chest');
          if (chest) {
            if (!contextActor) await camera?.acquire(chest, false);
            api.particles?.combat?.banishmentRift(chest, false, statusSpeed);
            api.flash?.(chest, '#c48eff', 13, 0.52 / statusSpeed);
            api.shake?.(0.18);
          }
        } else if (e.statusId === 'maze') {
          if (!contextActor) {
            const feet = api.point?.(e.target, 'feet');
            if (feet) {
              await camera?.acquire(feet, false);
              api.particles?.combat?.highSpell({
                action: 'maze',
                from: feet,
                at: feet,
                radius: 2.4,
                speed: statusSpeed,
              });
              api.flash?.(feet.clone().add(new THREE.Vector3(0, 1.1, 0)), '#78d8ff', 14, 0.56 / statusSpeed);
              api.shake?.(0.2);
            }
          }
        } else if (e.statusId === 'resilientSphere') {
          const chest = api.point?.(e.target, 'chest');
          if (chest) {
            api.particles?.combat?.shield(chest, c.height, statusSpeed);
            api.flash?.(chest, '#9ae6ff', 10, 0.45 / statusSpeed);
          }
        } else if (e.statusId === 'fireShieldWarm' || e.statusId === 'fireShieldChill') {
          const feet = api.point?.(e.target, 'feet');
          if (feet) {
            const warm = e.statusId === 'fireShieldWarm';
            api.particles?.combat?.wave(feet, warm ? '#ff6418' : '#6ee4ff', 1.65, 0.45 / statusSpeed);
            api.flash?.(
              feet.clone().add(new THREE.Vector3(0, 1, 0)),
              warm ? '#ff7424' : '#7ae8ff',
              10,
              0.45 / statusSpeed,
            );
          }
        }
        api.auras.add(`${e.target}:${e.instanceId}`, e.statusId, c.root, c.height);
        return;
      }
      case 'statusRemoved': {
        impact([e]);
        api.auras.remove(`${e.target}:${e.instanceId}`);
        if (e.statusId === 'wildShape' || e.statusId === 'polymorph') api.syncEntities?.();
        const c = api.character(e.target);
        const remSpeed = npcMult(contextActor ?? e.target);
        if (STEALTH.has(e.statusId)) {
          const feet = api.point(e.target, 'feet');
          if (feet) api.particles.combat?.veil(feet, true, remSpeed);
        }
        if (e.statusId === 'wildShape') {
          const feet = api.point?.(e.target, 'feet');
          if (feet) {
            api.particles?.combat?.wildShapeBurst(feet, remSpeed);
            api.flash?.(feet.clone().add(new THREE.Vector3(0, 1, 0)), '#8ef5b4', 10, 0.45 / remSpeed);
          }
        } else if (e.statusId === 'polymorph') {
          const feet = api.point?.(e.target, 'feet');
          if (feet) {
            api.particles?.combat?.polymorphSpiral(feet, remSpeed);
            api.flash?.(feet.clone().add(new THREE.Vector3(0, 1, 0)), '#ffe888', 11, 0.5 / remSpeed);
          }
        } else if (e.statusId === 'banished') {
          const chest = api.point?.(e.target, 'chest');
          if (chest) {
            if (!contextActor) await camera?.acquire(chest, false);
            api.particles?.combat?.banishmentRift(chest, true, remSpeed);
            api.flash?.(chest, '#ffe478', 12, 0.5 / remSpeed);
          }
        } else if (e.statusId === 'maze') {
          const feet = api.point?.(e.target, 'feet');
          if (feet) {
            if (!contextActor) await camera?.acquire(feet, false);
            api.particles?.combat?.highSpell({
              action: 'maze',
              from: feet,
              at: feet,
              radius: 2.4,
              variant: 'return',
              speed: remSpeed,
            });
            api.flash?.(feet.clone().add(new THREE.Vector3(0, 1.1, 0)), '#ffe478', 13, 0.52 / remSpeed);
          }
        }
        if (e.statusId === 'prone' && c && api.session.getState().entities[e.target]?.life.state === 'alive')
          c.animator.setBase('idle');
        return;
      }
      case 'concentration': {
        impact([e]);
        const c = api.character(e.who);
        if (!c) return;
        if (e.op === 'start') api.auras.add(`${e.who}:conc`, 'concentration', c.root, c.height);
        else api.auras.remove(`${e.who}:conc`);
        return;
      }
      case 'hazard': {
        if (!contextActor && e.op !== 'removed') await camera?.acquire(e.hazard.center, false);
        if (e.op === 'created') api.surfaces.create(e.hazard);
        else if (e.op === 'changed') api.surfaces.change(e.hazard);
        else await api.surfaces.remove(e.hazard);
        return;
      }
      case 'prop': {
        const p = api.prop(e.prop);
        const ground = e.fx === 'explode' ? p?.root.getWorldPosition(new THREE.Vector3()) : undefined;
        if (ground) await camera?.acquire(ground);
        impact([e]);
        if (!p) return;
        if (ground) {
          const propSpeed = npcMult(contextActor);
          api.particles.combat?.wave(ground, '#ff6824', 2.6, 0.35 / propSpeed);
          const at = ground.clone().add(new THREE.Vector3(0, 0.5, 0));
          fireball(api.particles, at, 1.2, undefined, propSpeed);
          api.flash(at, '#ff8a2a', 16, 0.8 / propSpeed);
          api.shake(0.6);
          p.setState({ ...e.change, destroyed: true });
          await api.wait(sp(450, contextActor));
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
        await api.wait(sp(e.change.open !== undefined ? 500 : 150, contextActor));
        return;
      }
      case 'life': {
        if (camera && (e.state === 'dead' || e.state === 'downed'))
          await camera.acquire(api.point(e.who, 'chest'), false);
        impact([e]);
        const c = api.character(e.who);
        if (!c) return;
        const speedActor = contextActor ?? e.who;
        if (e.state === 'dead') {
          if (c.animator.baseState !== 'dead') {
            const h = play(c, 'death', undefined, speedActor);
            await withTimeout(h.impact, sp(500, speedActor));
            const feet = api.point(e.who, 'feet');
            if (feet) {
              const k = npcMult(speedActor);
              dustRing(api.particles, feet, 0.5, 16, k);
              api.particles.combat?.fallMark(feet, k);
            }
            await withTimeout(h.done, sp(900, speedActor));
          }
          api.auras.removeAll(`${e.who}:`);
        } else if (e.state === 'downed') {
          play(c, 'downed', undefined, speedActor);
          await api.wait(sp(300, speedActor));
        } else if (e.state === 'alive') {
          if (c.animator.baseState === 'downed' || c.animator.baseState === 'dead') c.animator.setBase('idle');
        } else if (e.state === 'stable') {
          const feet = api.point(e.who, 'feet');
          if (feet) healBurst(api.particles, feet, 0.6, true, npcMult(speedActor));
        }
        return;
      }
      case 'deathSaves': {
        impact([e]);
        const chest = api.point(e.who, 'chest');
        if (chest) impactBurst(api.particles, chest, e.f > 0 ? 'necrotic' : 'radiant');
        await api.wait(sp(150, contextActor ?? e.who));
        return;
      }
      case 'combatEnded': {
        impact([e]);
        return;
      }
      case 'roll': {
        impact([e]);
        epicCrit(e.roll, e.roll.against);
        const { kind, who, outcome } = e.roll;
        if (kind === 'save' || kind === 'concentration') {
          const ok = outcome === 'success' || outcome === 'critSuccess';
          const feet = api.point(who, 'feet');
          const k = npcMult(contextActor ?? who);
          if (feet) {
            if (kind === 'concentration' && !ok) api.particles.combat?.shatter(feet, 1.1, k);
            else {
              api.particles.combat?.wave(feet, ok ? '#ffdb69' : '#ff2546', 1.1, 0.35 / k);
              if (ok) api.particles.combat?.wave(feet, kind === 'save' ? '#5dffff' : '#fff3ae', 0.78, 0.24 / k);
            }
          }
        }
        return;
      }
      case 'spawned':
      case 'despawned':
      case 'flag': {
        const sc = spawnChangeOf(e);
        if (!sc) return;
        const speedActor = contextActor ?? sc.id;
        if (sc.op === 'spawn') {
          api.syncEntities?.();
          const c = api.character(sc.id);
          const feet = api.point(sc.id, 'feet');
          const chest = api.point(sc.id, 'chest');
          await camera?.acquire(feet ?? api.session.live.get(sc.id)?.pos);
          api.setVisible(sc.id, true);
          if (feet) dustRing(api.particles, feet, 0.7, 36);
          if (chest) {
            const spawnSpeed = npcMult(speedActor);
            const key = c?.key ?? '';
            const isRadiant =
              key === 'spiritual-weapon' ||
              key === 'summon:guardianOfFaith' ||
              key === 'summon:celestialSpirit' ||
              key === 'summon:arcaneArchon';
            const isFrost =
              key === 'summon:faithfulHound' || key === 'summon:feySpirit' || key === 'summon:phantasmalFey';
            const isNature =
              key === 'summon:giantInsect' ||
              key === 'summon:bestialSpirit' ||
              key === 'summon:primalBeastLand' ||
              key === 'summon:primalBeastLandTrained' ||
              key === 'summon:fiendishSpirit:yugoloth';
            const isPsychic =
              key === 'summon:aberrantSpirit' ||
              key === 'summon:illusoryDouble' ||
              key === 'summon:phantasmalBeast' ||
              key === 'summon:archmageOfEclipse';
            const isFire =
              key === 'summon:elementalSpirit' ||
              key === 'summon:pactFamiliar' ||
              key === 'summon:pactFamiliarInvested' ||
              key.startsWith('summon:fiendishSpirit') ||
              key === 'summon:hornedAbyssalFiend' ||
              key === 'summon:titanIronGolem';
            const isNecro = key === 'summon:undeadSpirit' || key === 'summon:zombie';
            const burstType = isRadiant
              ? 'radiant'
              : isFrost
                ? 'cold'
                : isNature
                  ? 'poison'
                  : isPsychic
                    ? 'psychic'
                    : isFire
                      ? 'fire'
                      : isNecro
                        ? 'necrotic'
                        : 'force';
            impactBurst(api.particles, chest, burstType, undefined, false, spawnSpeed);
            const flashCol = isRadiant
              ? '#ffd966'
              : isFrost
                ? '#96e8ff'
                : isNature
                  ? '#68f28e'
                  : isPsychic
                    ? '#d270ff'
                    : isFire
                      ? '#ff8a34'
                      : isNecro
                        ? '#64e888'
                        : '#c498ff';
            if (isRadiant || key.startsWith('summon:')) api.flash(chest, flashCol, 11, 0.48 / spawnSpeed);
          }
          if (c) {
            const h = play(c, 'spawn', undefined, speedActor);
            await withTimeout(h.impact, sp(700, speedActor));
          }
        } else {
          const c = api.character(sc.id);
          const feet = api.point(sc.id, 'feet');
          const chest = api.point(sc.id, 'chest');
          if (feet) dustRing(api.particles, feet, 0.5, 20);
          if (chest && c?.key === 'spiritual-weapon') impactBurst(api.particles, chest, 'radiant');
          api.setVisible(sc.id, false);
          api.syncEntities?.();
        }
        return;
      }
      case 'item': {
        if (e.op === 'equipped' || e.op === 'unequipped') api.refreshEquipment(e.who);
        return;
      }
      case 'levelUp': {
        if (e.level === 19 || e.level === 20) {
          const c = api.session.getState().entities[e.who];
          const feature =
            c &&
            featuresOf(c, api.session.content).find((id) =>
              e.level === 19 ? id.startsWith('boonOf') && WAVE4B_CAPSTONES.has(id) : CAPSTONES.has(id),
            );
          if (feature) {
            const feet = api.point(e.who, 'feet');
            if (feet)
              api.particles.combat?.spectacle?.anticipate(
                feet,
                accent(feature),
                npcMult(e.who),
                !!api.reducedMotion?.(),
              );
            await api.wait(sp(150, e.who));
            epic(feature, e.who);
          }
        }
        return;
      }
      case 'turnStarted': {
        camera?.turn(e.actor);
        return;
      }
      case 'combatStarted':
        await api.wait(sp(150, contextActor));
        return;
      default:
        return;
    }
  }

  // ─── Действие ──────────────────────────────────────────────────────────────

  async function presentAction(decl: Declared, group: GameEvent[], blinkFrom?: Vec3): Promise<void> {
    const actId = decl.actor;
    const aiK = npcMult(actId);
    const variant = (decl as { variant?: string }).variant;
    const rawDef = api.session.content.actions[decl.action];
    const def = resolveVariantDef(rawDef, variant);
    const actor = api.character(actId);
    const targetIds = decl.targets.entities ?? [];
    const firstTarget = targetIds[0];
    // Prop rolls have no `against`. Rules resolve creatures first, then props in declaration order.
    const propPoints = (decl.targets.props ?? []).map((id) =>
      api
        .prop(id)
        ?.root.getWorldPosition(new THREE.Vector3())
        .add(new THREE.Vector3(0, 0.6, 0)),
    );
    const centers = areaPoints(decl.targets);
    const firstCenter = centers[0];
    const targetPoint: THREE.Vector3 | null = firstTarget
      ? api.point(firstTarget, 'chest')
      : firstCenter
        ? new THREE.Vector3().copy(firstCenter)
        : (propPoints[0] ?? null);
    const origin = api.point(actId, 'chest');
    const direction = decl.targets.direction;
    const directional = def?.targeting.type === 'area' && def.targeting.origin === 'self';
    const aim = origin && direction && directional ? origin.clone().add(direction) : targetPoint;
    if (aim) api.faceToward(actId, aim);
    const dist = origin && targetPoint ? origin.distanceTo(targetPoint) : 0;
    let style = actionStyle(def, !!actor?.equipment?.hasRanged, dist);
    if (decl.action === 'giantApeRock' || decl.action === 'giantBoulder' || decl.action === 'seraphLongbow')
      style = 'ranged';
    const isBeastBite = BEAST_BITES.has(decl.action);
    if (isBeastBite || decl.action === 'spiritualWeaponStrike') style = 'melee';
    let dtype = actionDamageType(def);
    if (decl.action === 'chromaticOrb') {
      if (variant && CHROMATIC_ELEMENTS.has(variant)) {
        dtype = variant as DamageType;
      } else {
        const dmgType = group.find((e): e is Extract<GameEvent, { t: 'damage' }> => e.t === 'damage')?.type;
        if (dmgType) dtype = dmgType;
      }
    } else if (decl.action === 'divineSpark') {
      if (variant === 'radiant' || variant === 'necrotic') {
        style = 'spellTarget';
        dtype = variant;
      } else if (variant === 'heal') {
        style = 'heal';
        dtype = undefined;
      } else if (!variant) {
        const firstDmg = group.find((e): e is Extract<GameEvent, { t: 'damage' }> => e.t === 'damage');
        const hasSave = group.some((e) => e.t === 'roll' && e.roll.kind === 'save');
        const hasHeal = group.some((e) => e.t === 'healed');
        if (firstDmg || (hasSave && !hasHeal)) {
          style = 'spellTarget';
          dtype = firstDmg?.type ?? 'radiant';
        }
      }
    }
    const action: string = decl.action;
    // Shield and other afterRoll reactions can revise a roll in place. Keep the
    // original chunk boundary, but play one shot, using the final outcome.
    type AttackRoll = Extract<GameEvent, { t: 'roll' }>;
    const attackRolls = group.filter(
      (e): e is AttackRoll => e.t === 'roll' && e.roll.kind === 'attack' && e.roll.who === actId,
    );
    const ranged = style === 'ranged' || style === 'spellAttack';
    const targetedFlight = style === 'spellTarget' && !!firstTarget && !NON_PROJECTILE_TARGET_SPELLS.has(action);
    const projectile =
      action === 'fireball' ||
      action === 'vitriolicSphere' ||
      action === 'throwPotion' ||
      (attackRolls.length ? ranged : targetedFlight);
    if (TELEPORT_PORTAL_STYLE[action]) pendingPortalStyle = TELEPORT_PORTAL_STYLE[action] ?? null;
    const rawArea = def?.targeting.type === 'area' ? toMeters(def.targeting.size) : 1.6;
    const area = Number.isFinite(rawArea) ? THREE.MathUtils.clamp(rawArea, 0.1, 120) : 1.6;
    const hazard = group.find(
      (g): g is Extract<GameEvent, { t: 'hazard' }> => g.t === 'hazard' && g.op !== 'removed',
    )?.hazard;
    const shape = def?.targeting.type === 'area' ? def.targeting.shape : undefined;
    const beam = shape === 'line' || shape === 'cone';
    const beamDir =
      beam && aim && origin
        ? horizontal(direction ? new THREE.Vector3().copy(direction) : aim.clone().sub(origin))
        : null;
    const moonStart =
      (action === 'moveMoonbeam' ||
        action === 'moveWaterySphere' ||
        action === 'moveConjureAnimals' ||
        action === 'moveDawn' ||
        action === 'moveCelestial' ||
        action === 'moveWhirlwind') &&
      hazard
        ? api.surfaces.center?.(hazard.id)
        : undefined;
    const stormOrigin = (() => {
      if (action !== 'stormSphereBolt') return undefined;
      const st = api.session?.getState?.();
      const sphereHz =
        st?.hazards?.find((h) => h.hazard === 'stormSphere' && (h.ownerId === actId || h.concentrationOf === actId)) ??
        st?.hazards?.find((h) => h.hazard === 'stormSphere');
      if (!sphereHz) return undefined;
      const c =
        api.surfaces.center?.(sphereHz.id) ??
        new THREE.Vector3(sphereHz.center.x, sphereHz.center.y, sphereHz.center.z);
      return c.clone().add(new THREE.Vector3(0, 1.65, 0));
    })();
    const hazardAnchor =
      hazard?.shape === 'line' && hazard.end
        ? {
            x: (hazard.center.x + hazard.end.x) * 0.5,
            y: hazard.center.y,
            z: (hazard.center.z + hazard.end.z) * 0.5,
          }
        : hazard?.center;
    const committed = group.find((e) => e.t === 'castCommitted' && e.declaredSeq === decl.seq);
    // Low-circle legacy spells have no castCommitted. Their small accent still needs a live release.
    const releaseCue =
      committed ?? (def?.spell && decl.slotLevel && decl.slotLevel <= 4 && action !== 'divineSmite' ? decl : undefined);
    const interrupted =
      !committed &&
      group.some((event, i) => {
        if (event.t !== 'reactionUsed' || event.reaction !== 'counterspell') return false;
        const save = group.slice(i + 1).find((e) => e.t === 'roll' && e.roll.who === actId && e.roll.kind === 'save');
        return (
          save?.t === 'roll' &&
          save.roll.kind === 'save' &&
          save.roll.who === actId &&
          save.roll.ability === 'con' &&
          (save.roll.outcome === 'failure' || save.roll.outcome === 'critFailure')
        );
      });
    // Acquire during the turn/wind-up, never after the contact marker. The caster is
    // not an intermediate stop for instant effects or an already framed destination.
    function compose() {
      if (!camera) return;
      if (interrupted) return camera.acquire(origin);
      if (moonStart || blinkFrom || projectile)
        return camera.launch(
          actId,
          moonStart ?? stormOrigin ?? (blinkFrom ? new THREE.Vector3().copy(blinkFrom) : origin),
          targetPoint,
        );
      if (beamDir && origin) return camera.acquire(camera.beam(origin, beamDir, area, group));
      if (style === 'melee' && targetPoint) return camera.acquire(camera.pair(origin, targetPoint));
      const at =
        hazardAnchor ?? firstCenter ?? (directional || style === 'self' ? origin : camera.targets(targetIds, group));
      return camera.acquire(at ?? aim ?? origin);
    }
    const ready = compose();
    const level = decl.slotLevel ?? (committed?.t === 'castCommitted' ? committed.level : def?.spell?.level) ?? 0;
    const caster = api.session.getState?.()?.entities?.[actId];
    const spent = (res: string) =>
      group.some((e) => e.t === 'resource' && e.who === actId && e.res === res && e.delta < 0);
    // Resolve passive L20 augments before the wind-up, but only release after a successful cast.
    function augmentation() {
      if (action === 'magicalCunning' && hasEpic(actId, 'eldritchMaster', 'warlock')) return 'eldritchMaster';
      if (action === 'rage' && hasEpic(actId, 'primalChampion', 'barbarian')) return 'primalChampion';
      if (action === 'flurryOfBlows' && hasEpic(actId, 'bodyAndMind', 'monk')) return 'bodyAndMind';
      if (action === 'wildShape' && hasEpic(actId, 'archdruid', 'druid')) return 'archdruid';
      if (action === 'divineIntervention' && variant === 'wish') return 'greaterDivineIntervention';
      if (
        def?.costs?.some((cost) => cost.res === 'sorceryPoints') &&
        !spent('sorceryPoints') &&
        hasEpic(actId, 'arcaneApotheosis', 'sorcerer') &&
        caster?.statuses.some((s) => s.statusId === 'innateSorcery')
      )
        return 'arcaneApotheosis';
      return undefined;
    }
    const augment = augmentation();
    const motif = augment ?? motifOf(action);
    const special = CAPSTONES.has(motif) || motif.startsWith('boonOf');
    const blade =
      action === 'bladeOfDisaster' || action === 'commandBladeOfDisaster' || action === 'bladeOfDisasterStrike';
    const spellBlast =
      level >= 6 &&
      (style === 'area' ||
        def?.tags.includes('harmful') ||
        [
          'sunburst',
          'earthquake',
          'disintegrate',
          'chainLightning',
          'psychicScream',
          'weird',
          'stormOfVengeance',
          'bladeOfDisaster',
        ].includes(action) ||
        group.some((e) => e.t === 'damage'));
    const nuke = bossBlast(action);
    const stagedImpact =
      spellBlast ||
      nuke ||
      action === 'fireball' ||
      action === 'divineSmite' ||
      action === 'meteorSwarm' ||
      action === 'powerWordKill';
    const reduced = () => !!api.reducedMotion?.();
    const spectacle = api.particles.combat?.spectacle;
    const ink = accent(motif, (dtype && FLASH_OF[dtype]) || (special || DIVINE.has(action) ? '#ffd761' : '#aa7aff'));
    if (level >= 4 || special || nuke) {
      const feet = api.point(actId, 'feet');
      if (feet) spectacle?.anticipate(feet, ink, aiK, reduced());
    }
    await api.wait(sp(160, actId)); // поворот
    if (decl.slotLevel !== undefined || def?.tags.includes('spell') || DIVINE.has(action)) {
      const feet = api.point(actId, 'feet');
      const school = PRIMAL.has(action)
        ? 'primal'
        : DIVINE.has(action)
          ? 'radiant'
          : style === 'heal'
            ? 'healing'
            : (dtype ?? def?.spell?.school);
      if (feet) api.particles.combat?.cast(feet, school, aiK);
    }

    // Counterspell resolves before costs and impacts. A failed CON save leaves only the wind-up.
    if (interrupted) {
      await ready;
      for (const e of group) await presentEvent(e, false, actId);
      if (origin) {
        await camera?.acquire(origin);
        api.particles.combat?.counterspell(origin, aiK);
      }
      await api.wait(sp(300, actId));
      return;
    }

    // Some features augment a different action; do not require a fictitious second declaration.
    function epicRelease() {
      if (WAVE4B_CAPSTONES.has(action)) return;
      if ((level >= 7 || nuke) && !reduced()) spectacle?.pulse(ink, aiK);
      if (augment) epic(augment, actId);
      if (!caster) return;
      if (!level || level > 4 || !def?.spell || spent('spellSlot')) return;
      if ((level === 1 || level === 2) && caster.spellMastery?.[level] === action) return;
      if (level === 3 && def.spell.level === 3 && caster.signatureSpells?.includes(action))
        epic('signatureSpells', actId);
      else if (def.costs?.some((cost) => cost.res === 'spellSlot') && hasEpic(actId, 'boonOfSpellRecall'))
        epic('boonOfSpellRecall', actId);
    }

    // One camera track per flight or group of closely spaced darts.
    async function fire(
      kind: ProjectileKind,
      from: THREE.Vector3,
      to: THREE.Vector3,
      options: FlightOptions = {},
      primary = true,
      previous?: THREE.Vector3 | null,
    ) {
      const track = primary ? camera?.flight(from, to, aiK, previous) : undefined;
      if (track) options.onUpdate = track.onUpdate;
      try {
        const duration = flightDuration(kind, from.distanceTo(to), options.speed);
        await withTimeout(
          api.projectiles.fire(kind, from, to, options),
          Math.max(sp(2500, actId), duration * 1000 + 200 / aiK),
        );
      } finally {
        track?.end?.();
      }
      return track?.impact();
    }

    // Бросок зелья лечения (`throwPotion`): светящаяся рубиново-золотая склянка летит по высокой дуге и разбивается.
    if (decl.action === 'throwPotion') {
      const land = decl.targets.point
        ? new THREE.Vector3(decl.targets.point.x, decl.targets.point.y, decl.targets.point.z)
        : firstTarget
          ? (api.point(firstTarget, 'feet') ?? targetPoint)
          : targetPoint;
      const throwAnim: AnimState = actor?.animator.has('attack_ranged') ? 'attack_ranged' : 'cast';
      const h = play(actor, throwAnim, 0, actId);
      await Promise.all([withTimeout(h.impact, sp(900, actId)), ready]);
      const hand = api.point(actId, 'hand') ?? origin;
      const splashRadius =
        def?.targeting.type === 'area' && 'size' in def.targeting ? Math.max(1.2, toMeters(def.targeting.size)) : 1.6;
      if (hand && land) {
        const hitTarget = land.clone().add(new THREE.Vector3(0, 0.22, 0));
        const shifted = await fire('potion', hand, hitTarget, { speed: defaultProjectileSpeed('potion') * aiK });
        potionSplash(api.particles, land, splashRadius, aiK);
        api.flash(land.clone().add(new THREE.Vector3(0, 0.5, 0)), '#ff6b7a', 11, 0.45 / aiK);
        if (shifted && !group.some((e) => e.t === 'healed' || e.t === 'tempHp')) await api.wait(sp(200, actId));
      }
      impact(group.filter((e) => e.t === 'healed' || e.t === 'tempHp' || e.t === 'statusApplied'));
      for (const e of group) await presentEvent(e, false, actId);
      await withTimeout(h.done, sp(350, actId));
      return;
    }

    const handled = new Set<GameEvent>();
    const isSpiritualStrike = action === 'spiritualWeaponStrike';
    const anim = actionAnimation(action, style, actor?.equipment?.twoHanded);
    const orb = action === 'chromaticOrb';
    const blast = action === 'eldritchBlast';
    const singleCast = style === 'spellAttack' || orb || blast || action === 'steelWindStrike';
    let lastContact: THREE.Vector3 | null = null;
    const biteImpact = (chest: THREE.Vector3) => {
      const dire = decl.action !== 'beastBite';
      api.particles.combat?.slash(chest, dire ? 'slashing' : 'piercing', aiK);
      if (dire) {
        api.particles.combat?.wave(chest, '#ff6a40', 1.25, 0.28 / aiK, true);
        api.shake(0.16);
      }
    };

    if (attackRolls.length) {
      let propIndex = 0;
      const turn = api.session.getState?.()?.combat?.turn;
      const fighter = caster?.classes?.find((c) => c.classId === 'fighter')?.level ?? 0;
      // Extra Attack normally arrives as separate declarations, with post-spend economy.
      const firstBeat =
        turn?.actorId === actId && fighter >= 11 && def && isAttackActionPart(def)
          ? Math.max(1, (fighter >= 20 ? 4 : 3) - turn.attacksLeft)
          : 1;
      for (const [ri, rollEv] of attackRolls.entries()) {
        const resolved = rollEv;
        const r: RollBreakdown = resolved.roll;
        const prop = !r.against && propIndex < propPoints.length;
        const target = prop ? undefined : (r.against ?? firstTarget);
        const propPoint = prop ? propPoints[propIndex++] : undefined;
        const start = group.indexOf(rollEv);
        const nextRoll = attackRolls[ri + 1];
        const end = nextRoll ? group.indexOf(nextRoll) : group.length;
        const segment = group.slice(start + 1, end);
        const moveAt = segment.findIndex((e) => e.t === 'moved');
        const chunk = moveAt < 0 ? segment : segment.slice(0, moveAt);
        handled.add(rollEv);
        for (const c of segment) handled.add(c);
        const tp = target ? api.point(target, 'chest') : (propPoint ?? null);
        if (tp) api.faceToward(actId, tp);
        if (ri && !ranged && camera) await camera.acquire(camera.pair(origin, tp));
        if (style === 'ranged') actor?.equipment?.wield('ranged');
        const weapon = actor?.equipment?.rangedKind;
        const bow = weapon === 'shortbow' || weapon === 'longbow';
        const beat = firstBeat + ri;
        const variantIdx =
          anim === 'attack_heavy'
            ? actor?.equipment?.meleeKind === 'spear'
              ? 2
              : (beat - 1) % 2
            : anim === 'cast'
              ? 0
              : style === 'ranged'
                ? bow
                  ? 0
                  : 1
                : beat - 1;
        // A ricochet belongs to the first cast, not a second hand animation.
        const continuation = ri > 0 && singleCast;
        const h = continuation ? null : play(actor, anim, variantIdx, actId);
        if (h) await Promise.all([withTimeout(h.impact, sp(1400, actId)), ready]);
        if (!ri) epicRelease();
        if (releaseCue && !ri) impact([releaseCue]);
        const hitRoll = r.outcome === 'success' || r.outcome === 'critSuccess';
        const crit = r.outcome === 'critSuccess';
        const dmg = chunk.filter((e): e is Extract<GameEvent, { t: 'damage' }> => e.t === 'damage');
        const rollDtype = (dmg.find((d) => d.target === target)?.type ?? dtype) as DamageType | undefined;
        const released = style === 'ranged' ? actor?.equipment?.release?.() : undefined;
        const from: THREE.Vector3 | null =
          (orb ? lastContact : null) ?? released ?? api.point(actId, ranged || anim === 'cast' ? 'hand' : 'chest');
        let missPoint: THREE.Vector3 | null = null;
        let settle: Promise<void> | undefined;
        const destination = target ? api.point(target, 'chest') : propPoint;
        if (ranged && destination && from) {
          const to = destination;
          // Промах — уводим траекторию по перпендикуляру cross(dir, UP) и чуть дальше цели.
          let shotAim: THREE.Vector3 = to;
          if (!hitRoll) {
            const dir = to.clone().sub(from).setY(0);
            if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
            else dir.normalize();
            const perp = new THREE.Vector3().crossVectors(dir, UP_VEC).normalize();
            const side = ri % 2 === 0 ? 1 : -1;
            shotAim = to
              .clone()
              .addScaledVector(dir, 1.45)
              .addScaledVector(perp, side * 0.72)
              .add(new THREE.Vector3(0, -0.25, 0));
            missPoint = shotAim;
          }
          if (action === 'stormSphereBolt') {
            const boltFrom = stormOrigin ?? from;
            await camera?.acquire(shotAim);
            api.particles.combat?.stormBolt(boltFrom, shotAim, aiK);
            api.flash(shotAim, '#66f0ff', 13, 0.36 / aiK);
            api.shake(0.22);
            await api.wait(sp(210, actId));
            lastContact = shotAim.clone();
          } else {
            const kind: ProjectileKind =
              style === 'spellAttack'
                ? projectileFor(rollDtype, decl.action)
                : action === 'giantApeRock' || action === 'giantBoulder'
                  ? 'boulder'
                  : weapon === 'crossbow'
                    ? 'bolt'
                    : weapon === 'spear' || weapon === 'javelin'
                      ? 'javelin'
                      : weapon === 'dagger'
                        ? 'dagger'
                        : 'arrow';
            const speed = defaultProjectileSpeed(kind) * aiK;
            if (blast || (orb && lastContact))
              api.particles.combat?.link(
                blast ? 'eldritchBlast' : 'chromaticOrb',
                from,
                shotAim,
                flightDuration(kind, from.distanceTo(shotAim), speed),
                ri,
                rollDtype,
              );
            const shifted = await fire(
              kind,
              from,
              shotAim,
              {
                ...(aiK !== 1 ? { speed } : {}),
                ...(orb ? { orb: true } : {}),
              },
              true,
              ri > 0 ? lastContact : null,
            );
            // Count hit reactions toward the settle beat, rather than adding a delay to every shot.
            if (shifted) settle = api.wait(sp(220, actId));
            lastContact = shotAim.clone();
          }
        } else if (
          target &&
          from &&
          (action === 'thornWhip' ||
            action === 'chillTouch' ||
            action === 'graspingVine' ||
            action === 'lashGraspingVine')
        ) {
          const to = api.point(target, 'chest');
          if (to) {
            if (action === 'graspingVine' || action === 'lashGraspingVine') {
              api.particles.combat?.vineLash(from, to, 'vine', aiK);
              api.flash(to, '#52e87a', 9, 0.35 / aiK);
              await api.wait(sp(200, actId));
            } else if (action === 'thornWhip') {
              api.particles.combat?.link(action, from, to, 0.19 / aiK);
              await api.wait(sp(190, actId));
            }
            if (hitRoll && (action === 'thornWhip' || action === 'chillTouch'))
              api.particles.combat?.burst(action, to, 0.95, aiK);
          }
        }
        // A two-element weapon is one swing, not two flashes of the same signature.
        const extra = EXTRA_STRIKES.get(action);
        const signature = EPIC_STRIKES.has(action) || !!extra;
        if (action === 'steelWindStrike' && destination && from) {
          api.particles.combat?.link('eldritchBlast', lastContact ?? from, destination, 0.09 / aiK, ri);
          lastContact = destination.clone();
          await api.wait(sp(90, actId));
        }
        if (blade && destination && from) {
          const floor = target ? api.point(target, 'feet') : null;
          api.particles.combat?.highSpell({
            action: 'bladeOfDisaster',
            from,
            at: floor ?? destination,
            speed: aiK,
            reducedMotion: reduced(),
          });
          await api.wait(sp(150, actId));
          check();
          if (hitRoll) {
            keyLight(destination, '#ff2352', 20, 0.36 / aiK);
            api.shake(0.3, 0.28 / aiK);
          }
        }
        if (signature && destination && hitRoll && dmg.some((d) => d.target === target && d.resisted !== 'immune')) {
          const fx = api.particles.combat;
          const hand = api.point(actId, 'hand') ?? from;
          if (extra) {
            if (action === 'tailPush') fx?.thunder(destination, 1.3, aiK);
            else if (action === 'fiendFire') fx?.fireball(destination, 0.95, aiK);
            else {
              fx?.slash(destination, extra, aiK);
              if (action === 'fiendSlash') fx?.wave(destination, '#b1e54b', 1.14, 0.3 / aiK, true);
              else if (extra === 'cold') fx?.shatter(destination, 1.15, aiK);
              else if (action.startsWith('astral')) fx?.wave(destination, '#cf88ff', 1.18, 0.33 / aiK, true);
              else if (action.startsWith('obsidian')) fx?.wave(destination, '#ff5425', 1.35, 0.26 / aiK, true);
            }
          } else if (action.startsWith('seraph')) {
            if (action === 'seraphLongbow') fx?.sonicChime(destination, 1.15, '#ffec94', aiK);
            else celestialSlash(destination, aiK);
            fx?.wave(destination, '#ffcf41', 1.45, 0.32 / aiK, true);
          } else if (action.startsWith('lich')) {
            fx?.tollBell(destination, aiK);
            if (action === 'lichTouch') fx?.shatter(destination, 0.85, aiK);
            else fx?.wave(destination, '#48ffd1', 1.26, 0.28 / aiK, true);
          } else if (action.startsWith('balor')) {
            const whip = action === 'balorWhip' || (action === 'balorCombo' && ri % 2 === 1);
            if (hand && whip) fx?.fireWhip(hand, destination, aiK);
            else if (hand) fx?.stormBolt(hand, destination, aiK);
            fx?.slash(destination, whip ? 'fire' : 'lightning', aiK);
          } else {
            fx?.slash(destination, 'necrotic', aiK);
            fx?.wave(destination, '#f296ff', 1.38, 0.38 / aiK, true);
            fx?.wave(destination, '#ffc056', 0.93, 0.21 / aiK, true);
          }
        }
        // Точный момент контакта (для ближнего — на impact анимации, для дальнего — после полёта снаряда).
        impact([
          resolved,
          ...dmg,
          ...chunk.filter(
            (e) => e.t === 'statusApplied' || e.t === 'statusRemoved' || (e.t === 'roll' && e.roll.kind === 'save'),
          ),
        ]);
        epicCrit(r, target);
        if (hitRoll && destination && !dmg.some((d) => d.target === target && d.resisted === 'immune')) {
          if (!crit && ((level >= 6 && ri === 0) || blade)) freeze(0.058, aiK);
          if (crit && !dmg.some((d) => d.target === target)) {
            api.particles.combat?.crit(destination, aiK);
            keyLight(destination, '#ffb634', 16, 0.33 / aiK);
            freeze(0.055, aiK, 0.045);
            api.shake(0.21, 0.23 / aiK);
          }
          if (
            from &&
            (style === 'ranged' || style === 'melee') &&
            !isBeastBite &&
            !blade &&
            !def?.spell &&
            !reduced()
          ) {
            api.particles.combat?.strike(from, destination, beat, ranged, crit, aiK);
            if (fighter >= 20 && beat === 4) epic('threeExtraAttacks', actId, destination);
            else if (beat >= 3 && !crit) {
              api.particles.combat?.wave(destination, '#ffba28', beat === 3 ? 1.36 : 2.12, 0.42 / aiK, true);
              api.shake(beat === 3 ? 0.15 : 0.24, 0.24 / aiK);
            }
          }
        }
        // Урон куска — всем, кого он задел: цели броска (с критом броска), себе, шипам, брызгам.
        const struck = new Set<EntityId>();
        if (target && !hitRoll && !dmg.some((d) => d.target === target)) {
          await miss(target, from, missPoint, style === 'spellAttack' ? rollDtype : undefined, actId);
        }
        for (const d of dmg) {
          const onTarget = d.target === target;
          if (!onTarget && camera) await camera.acquire(api.point(d.target, 'chest'), false);
          const src = onTarget ? from : d.source ? api.point(d.source, 'chest') : null;
          if (d.resisted === 'immune') {
            await hit(d.target, d.type, src, false, false, false, actId, false, 'immune');
            continue;
          }
          if (struck.has(d.target)) {
            secondaryHit(d, src, aiK);
            continue;
          }
          struck.add(d.target);
          let customSlash = signature;
          if (onTarget && decl.action === 'eldritchBlast') {
            const chest = api.point(d.target, 'chest');
            if (chest) api.particles.combat?.eldritchImpact(chest, aiK);
          } else if (onTarget && decl.action === 'flurryOfBlows') {
            const chest = api.point(d.target, 'chest');
            if (chest) {
              api.particles.combat?.flurryWave(chest, aiK);
              api.flash(chest, '#ffd978', 7, 0.25 / aiK);
            }
          } else if (onTarget && isSpiritualStrike) {
            const chest = api.point(d.target, 'chest');
            if (chest) {
              celestialSlash(chest, aiK);
              api.particles.combat?.wave(chest, '#ffe478', 1.35, 0.3 / aiK, true);
              impactBurst(api.particles, chest, 'radiant', src ?? undefined, d.crit || crit, aiK);
              api.flash(chest, '#ffd966', 11, 0.38 / aiK);
              customSlash = true;
            }
          } else if (onTarget && isBeastBite) {
            const chest = api.point(d.target, 'chest');
            if (chest) {
              biteImpact(chest);
              customSlash = true;
            }
          } else if (
            onTarget &&
            (decl.action === 'abyssalFork' ||
              decl.action === 'barbedTail' ||
              decl.action === 'infernalFlurry' ||
              decl.action === 'radiantLance' ||
              decl.action === 'twinLances' ||
              decl.action === 'titanSlam' ||
              decl.action === 'titanBarrage' ||
              decl.action === 'feyGuardianStrike' ||
              decl.action === 'strikeMordenkainenSword' ||
              decl.action === 'launchStar' ||
              decl.action === 'tempestGreatsword' ||
              decl.action === 'tempestFlurry' ||
              decl.action === 'crimsonRend' ||
              decl.action === 'crimsonRendCombo' ||
              decl.action === 'dreadClaw' ||
              decl.action === 'vampireCombo' ||
              decl.action === 'vampireBite' ||
              decl.action === 'vampireClaw' ||
              decl.action === 'zombieSlam')
          ) {
            const chest = api.point(d.target, 'chest');
            const feet = api.point(d.target, 'feet');
            if (chest) {
              const bossAt = decl.action === 'titanSlam' || decl.action === 'titanBarrage' ? (feet ?? chest) : chest;
              api.particles.combat?.highSpell({
                action: decl.action,
                from: from ?? chest,
                at: bossAt,
                radius: 2.2,
                speed: aiK,
              });
              const col =
                decl.action === 'radiantLance' || decl.action === 'twinLances' || decl.action === 'launchStar'
                  ? '#ffe074'
                  : decl.action === 'feyGuardianStrike'
                    ? '#8cffda'
                    : decl.action === 'tempestGreatsword' || decl.action === 'tempestFlurry'
                      ? '#4ce2ff'
                      : decl.action === 'zombieSlam'
                        ? '#50e072'
                        : decl.action === 'strikeMordenkainenSword'
                          ? '#b47aff'
                          : decl.action === 'titanSlam' || decl.action === 'titanBarrage'
                            ? '#d2a266'
                            : '#ff3c24';
              api.flash(chest, col, 12, 0.4 / aiK);
              if (
                decl.action === 'titanSlam' ||
                decl.action === 'titanBarrage' ||
                decl.action === 'strikeMordenkainenSword' ||
                decl.action === 'tempestGreatsword' ||
                decl.action === 'tempestFlurry' ||
                decl.action === 'crimsonRendCombo'
              ) {
                api.shake(0.32);
              }
              if (
                decl.action === 'strikeMordenkainenSword' ||
                decl.action === 'launchStar' ||
                decl.action === 'tempestGreatsword' ||
                decl.action === 'tempestFlurry' ||
                decl.action === 'crimsonRend' ||
                decl.action === 'crimsonRendCombo' ||
                decl.action === 'dreadClaw' ||
                decl.action === 'vampireCombo' ||
                decl.action === 'vampireBite' ||
                decl.action === 'vampireClaw' ||
                decl.action === 'zombieSlam'
              ) {
                customSlash = true;
              }
            }
          }
          await hit(
            d.target,
            d.type,
            src,
            d.crit || (onTarget && crit),
            dmg.some((part) => part.target === d.target && lethalHits.has(part)),
            onTarget ? !customSlash && !ranged && anim !== 'cast' : undefined,
            actId,
            onTarget && isSpiritualStrike,
            d.resisted,
            d.amount >= 12 || anim === 'attack_heavy' || anim === 'smite_cleave' || /smite/i.test(action),
          );
        }
        for (const e of chunk) if (e.t !== 'damage') await presentEvent(e, false, actId);
        // A pull can separate two attacks. Resolve landing effects before the next swing.
        if (moveAt >= 0) for (const event of segment.slice(moveAt)) await presentEvent(event, false, actId);
        if (h && !(nextRoll && singleCast)) await withTimeout(h.done, sp(ranged ? 350 : 500, actId));
        if (settle) await settle;
        if (style === 'ranged') actor?.equipment?.wield('melee');
      }
    } else {
      const variantIdx =
        anim === 'attack_heavy' && actor?.equipment?.meleeKind === 'spear'
          ? 2
          : style === 'buff' || style === 'heal'
            ? 1
            : style === 'area'
              ? 2
              : 0;
      const h = play(actor, anim, variantIdx, actId);
      await Promise.all([withTimeout(h.impact, sp(1400, actId)), ready]);
      if (releaseCue) impact([releaseCue]);
      // Clip recovery runs during the spell and impact cues, not after them. In
      // particular a held pose cannot add a second timeout to every cast.
      const recovery = withTimeout(h.done, sp(400, actId)).catch(swallow);
      let settle: Promise<void> | undefined;
      const hand = api.point(actId, 'hand');
      const fx = api.particles.combat;
      const ground = api.point(actId, 'feet');
      const meteors = action === 'meteorSwarm' ? centers.slice(0, 4).map((p) => new THREE.Vector3().copy(p)) : [];
      epicRelease();
      const victimFloor = firstTarget ? api.point(firstTarget, 'feet') : aim;
      if (nuke && action !== 'deathKnightHellfireOrb') {
        const damage = group.filter((e) => e.t === 'damage');
        if (!damage.length || damage.some((d) => d.resisted !== 'immune' && d.resisted !== 'resist'))
          freeze(0.065, aiK);
        api.shake(0.56, 0.45 / aiK);
      } else if (spellBlast && !meteors.length && action !== 'powerWordKill' && action !== 'fireball' && !special)
        freeze(0.06, aiK);
      if ((action === 'fingerOfDeath' || action === 'disintegrate') && victimFloor)
        spectacle?.scar('rift', victimFloor, 1.81);
      if (action === 'wish' && ground) spectacle?.scar('sigil', ground, 4.2);
      if (
        (action === 'powerWordKill' || action === 'powerWordHeal') &&
        targetIds.length > 1 &&
        hasEpic(actId, 'wordsOfCreation', 'bard')
      ) {
        const second = targetIds[1];
        const other = second && api.point(second, 'chest');
        if (targetPoint && other && firstTarget && second !== firstTarget) {
          const entities = api.session.getState().entities;
          const a = entities[firstTarget],
            b = entities[second];
          const gap = a && b ? creatureDistance(a, b) : targetPoint.distanceTo(other);
          if (gap <= 3 + 1e-6) epic('wordsOfCreation', actId, targetPoint, [other], undefined, gap);
        }
      }
      if (action === 'divineSpark' && style === 'heal' && ground) fx?.dawn(ground, 1.7, aiK);
      if ((action === 'forcefulHand' || action === 'graspingHand' || action === 'interposingHand') && aim) {
        if (action === 'interposingHand')
          fx?.shield(aim, firstTarget ? api.character(firstTarget)?.height : undefined, aiK);
        else if (action === 'forcefulHand') {
          if (hand) fx?.link('eldritchBlast', hand, aim, 0.12 / aiK);
          fx?.wave(aim, '#9cebff', 1.45, 0.24 / aiK, true);
        } else {
          for (const y of [-0.3, 0, 0.3]) fx?.wave(aim.clone().addScaledVector(UP_VEC, y), '#bc8aff', 0.82, 0.4 / aiK);
        }
      } else if (action === 'holyBurst' && ground) {
        fx?.dawn(ground, area, aiK);
        fx?.sonicChime(ground, area, '#ffe073', aiK);
      } else if ((action === 'naturesVeil' || action === 'psychicVeil') && ground) {
        fx?.wave(ground, action === 'naturesVeil' ? '#6df098' : '#bf76ff', 1.38, 0.4 / aiK);
      } else if (action === 'tireless' && ground) fx?.empower('secondWind', ground, aiK);
      else if (action === 'contactPatron' && origin) fx?.tollBell(origin, aiK);
      else if (action === 'versatileTrickster' && aim) fx?.viciousMockery(aim, aiK);
      else if (action === 'bulwarkOfForce') {
        for (const id of targetIds) {
          const chest = api.point(id, 'chest');
          if (chest) fx?.wardDeflect(chest, origin, 'projected', api.character(id)?.height ?? 1.7, aiK);
        }
      } else if (action === 'constellationNova' && aim) {
        fx?.highSpell({ action: 'sunburst', from: hand ?? aim, at: aim, radius: area, speed: aiK });
        keyLight(aim.clone().add(UP_VEC), ink, 26, 0.49 / aiK);
        spectacle?.scar('sigil', aim, area * 0.62);
      } else if (EPIC_NOVAS.has(action) && ground) {
        const radius = Math.max(2, area);
        if (action === 'searingBurst') {
          fx?.dawn(ground, radius, aiK);
          fx?.wave(ground, '#ff641c', radius, 0.48 / aiK);
        } else if (action === 'disruptLife') {
          fx?.blightWither(ground, aiK);
          fx?.wave(ground, '#49e9b6', radius, 0.65 / aiK);
        } else {
          fx?.sonicChime(ground, radius, '#ffc651', aiK);
          fx?.wave(ground, '#af54ff', radius, 0.54 / aiK);
        }
        keyLight(
          origin ?? ground,
          action === 'disruptLife' ? '#52ffdc' : action === 'eclipseWave' ? '#df8aff' : '#ffd047',
          22,
          0.42 / aiK,
        );
      } else if (WAVE4B_CAPSTONES.has(action)) {
        const pts = targetIds.map((id) => api.point(id, 'chest')).filter((p): p is THREE.Vector3 => !!p);
        epic(action, actId, aim, pts, blinkFrom);
        await api.wait(sp(220, actId));
      } else if (meteors.length) {
        const at = meteors[0] as THREE.Vector3;
        fx?.highSpell({
          action,
          from: hand ?? origin ?? at,
          at,
          centers: meteors,
          reducedMotion: reduced(),
          radius: def ? area : 12,
          speed: aiK,
        });
      } else if (HIGH_SPELLS.has(action)) {
        const castFrom = hand ?? origin ?? ground ?? aim ?? new THREE.Vector3();
        const extraPoints = (decl.targets as { points?: Vec3[] }).points ?? [];
        const wallProps = decl.targets.props ?? [];
        const resolvePropCenter = (pid: string): THREE.Vector3 | null => {
          const p = api.prop(pid);
          if (p) return p.root.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.6, 0));
          const hzCenter = api.surfaces.center?.(pid);
          return hzCenter ? hzCenter.clone().add(new THREE.Vector3(0, 0.8, 0)) : null;
        };
        if (action === 'grandCarillon') {
          const targets = targetIds.map((id) => api.point(id, 'chest')).filter((p): p is THREE.Vector3 => p !== null);
          fx?.highSpell({ action, from: castFrom, at: ground ?? castFrom, targets, speed: aiK });
          keyLight(castFrom, '#ffde82', 22, 0.5 / aiK);
          await api.wait(sp(260, actId));
        } else if (action === 'chainLightning') {
          const pts = targetIds.map((id) => api.point(id, 'chest')).filter((p): p is THREE.Vector3 => p !== null);
          const primary = pts[0] ?? aim ?? castFrom;
          fx?.highSpell({
            action,
            from: castFrom,
            at: primary,
            targets: pts.length ? pts : [primary],
            speed: aiK,
          });
          keyLight(primary, '#70ecff', 24, 0.38 / aiK);
          for (const p of pts.slice(1, 4)) api.flash(p, '#70ecff', 14, 0.42 / aiK);
          api.shake(0.3);
          await api.wait(sp(280, actId));
        } else if (action === 'disintegrate') {
          const hitProp = wallProps.map(resolvePropCenter).find((p): p is THREE.Vector3 => p !== null);
          const atPt = (firstTarget ? api.point(firstTarget, 'chest') : null) ?? hitProp ?? aim ?? castFrom;
          const lethal =
            !!hitProp ||
            group.some(
              (ev) =>
                (ev.t === 'life' && ev.state === 'dead') ||
                (ev.t === 'statusApplied' && ev.statusId === 'disintegrated'),
            );
          fx?.highSpell({ action, from: castFrom, at: atPt, lethal, speed: aiK });
          keyLight(atPt, lethal ? '#78ff92' : '#2eff62', 21, 0.5 / aiK);
          api.shake(0.36);
          await api.wait(sp(280, actId));
        } else if (
          action === 'sunbeam' ||
          action === 'sunbeamRepeat' ||
          action === 'repeatSunbeam' ||
          action === 'sunbeamRay'
        ) {
          const dir = beamDir ?? (aim ? aim.clone().sub(castFrom).setY(0) : new THREE.Vector3(1, 0, 0));
          if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
          else dir.normalize();
          const len = Math.max(6, area || 18);
          const endPt = castFrom.clone().addScaledVector(dir, len);
          fx?.highSpell({ action, from: castFrom, at: endPt, speed: aiK });
          api.flash(castFrom.clone().addScaledVector(dir, len * 0.4), '#ffd452', 16, 0.58 / aiK);
          api.shake(0.26);
          await api.wait(sp(280, actId));
        } else if (action === 'arcaneGate') {
          const nearRaw = extraPoints[0];
          const fwd = direction ? new THREE.Vector3(direction.x, 0, direction.z) : new THREE.Vector3(1, 0, 0);
          if (fwd.lengthSq() < 1e-6) fwd.set(1, 0, 0);
          else fwd.normalize();
          const nearPt = nearRaw
            ? new THREE.Vector3(nearRaw.x, nearRaw.y, nearRaw.z)
            : (ground ?? castFrom).clone().addScaledVector(fwd, 2.2);
          const farPt = decl.targets.point
            ? new THREE.Vector3(decl.targets.point.x, decl.targets.point.y, decl.targets.point.z)
            : (aim ?? nearPt.clone().addScaledVector(fwd, 8));
          fx?.highSpell({
            action,
            from: nearPt,
            at: farPt,
            targets: [nearPt, farPt],
            radius: hazard?.radius ?? 2.2,
            speed: aiK,
          });
          api.flash(nearPt.clone().add(new THREE.Vector3(0, 1.1, 0)), '#56ecff', 13, 0.55 / aiK);
          api.flash(farPt.clone().add(new THREE.Vector3(0, 1.1, 0)), '#b87cff', 13, 0.55 / aiK);
          await api.wait(sp(280, actId));
        } else if (action === 'bonesOfTheEarth') {
          const pts = [
            ...(decl.targets.point
              ? [new THREE.Vector3(decl.targets.point.x, decl.targets.point.y, decl.targets.point.z)]
              : []),
            ...extraPoints.map((p) => new THREE.Vector3(p.x, p.y, p.z)),
          ];
          const atPt = pts[0] ?? aim ?? ground ?? castFrom;
          fx?.highSpell({
            action,
            from: castFrom,
            at: atPt,
            targets: pts.length ? pts : [atPt],
            radius: 1.35,
            speed: aiK,
          });
          api.flash(atPt.clone().add(new THREE.Vector3(0, 1.2, 0)), '#ffb444', 14, 0.52 / aiK);
          api.shake(0.38);
          await api.wait(sp(280, actId));
        } else if (action === 'bladeBarrier' || action === 'wallOfIce') {
          const isRing = hazard?.shape === 'ring' || variant === 'ring';
          const basePt = hazard
            ? new THREE.Vector3(hazard.center.x, hazard.center.y, hazard.center.z)
            : (aim ?? ground ?? castFrom);
          if (isRing) {
            const rad = hazard?.radius ?? (action === 'bladeBarrier' ? 9 : 3);
            if (action === 'wallOfIce') spectacle?.scar('frost', basePt, rad);
            fx?.highSpell({ action, from: castFrom, at: basePt, variant: 'ring', radius: rad, speed: aiK });
          } else {
            const dir = direction ? new THREE.Vector3(direction.x, 0, direction.z) : new THREE.Vector3(1, 0, 0);
            if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
            else dir.normalize();
            const endPt = hazard?.end
              ? new THREE.Vector3(hazard.end.x, hazard.end.y, hazard.end.z)
              : basePt.clone().addScaledVector(dir, Math.min(18, area || 12));
            if (action === 'wallOfIce') spectacle?.scar('frost', basePt.clone().lerp(endPt, 0.5), 2.6);
            fx?.highSpell({
              action,
              from: castFrom,
              at: basePt,
              targets: [basePt, endPt],
              variant: 'line',
              speed: aiK,
            });
          }
          api.flash(
            basePt.clone().add(new THREE.Vector3(0, 1.4, 0)),
            action === 'bladeBarrier' ? '#ffd978' : '#8ce4ff',
            15,
            0.58 / aiK,
          );
          api.shake(0.34);
          await api.wait(sp(280, actId));
        } else if (
          action === 'coneOfCold' ||
          action === 'poisonBreath' ||
          action === 'prismaticSpray' ||
          action === 'crimsonFireBreath' ||
          action === 'fireBreath'
        ) {
          const dir = beamDir ?? (aim ? aim.clone().sub(castFrom).setY(0) : new THREE.Vector3(1, 0, 0));
          if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
          else dir.normalize();
          const len = Math.max(3, area || (action === 'poisonBreath' ? 4.5 : 18));
          const atPt = castFrom.clone().addScaledVector(dir, len);
          if (action === 'coneOfCold' && ground)
            spectacle?.scar('frost', ground.clone().addScaledVector(dir, len * 0.68), len * 0.25);
          const pts = targetIds.map((id) => api.point(id, 'chest')).filter((p): p is THREE.Vector3 => p !== null);
          fx?.highSpell({
            action,
            from: castFrom,
            at: atPt,
            ...(pts.length ? { targets: pts } : {}),
            radius: len,
            speed: aiK,
          });
          keyLight(
            castFrom.clone().addScaledVector(dir, len * 0.45),
            action === 'prismaticSpray'
              ? '#ff78e8'
              : action === 'coneOfCold'
                ? '#8ce8ff'
                : action === 'poisonBreath'
                  ? '#94dd31'
                  : '#ff5218',
            15,
            0.56 / aiK,
          );
          if (!nuke) api.shake(action === 'prismaticSpray' ? 0.34 : 0.28, 0.44 / aiK);
          await api.wait(sp(280, actId));
        } else if ((action === 'wallOfStone' || action === 'wallOfForce') && hazard?.end) {
          const at = new THREE.Vector3().copy(hazard.center);
          fx?.highSpell({ action, from: castFrom, at, targets: [new THREE.Vector3().copy(hazard.end)], speed: aiK });
          await api.wait(sp(210, actId));
        } else if (action === 'fingerOfDeath') {
          const atPt = (firstTarget ? api.point(firstTarget, 'chest') : null) ?? aim ?? castFrom;
          const lethal = group.some((ev) => ev.t === 'life' && ev.state === 'dead');
          fx?.highSpell({ action, from: castFrom, at: atPt, lethal, speed: aiK });
          keyLight(atPt, '#2eff6e', 22, 0.52 / aiK);
          api.shake(lethal ? 0.38 : 0.28);
          await api.wait(sp(280, actId));
        } else if (
          action === 'forcecage' ||
          action === 'fireStorm' ||
          action === 'reverseGravity' ||
          action === 'delayedBlastFireball' ||
          action === 'detonateFireball' ||
          action === 'mordenkainenSword' ||
          action === 'crownOfStars' ||
          action === 'powerWordFortify' ||
          action === 'conjureCelestial' ||
          action === 'moveCelestial' ||
          action === 'whirlwind' ||
          action === 'moveWhirlwind' ||
          action === 'escapeWhirlwind' ||
          action === 'regenerate' ||
          action === 'divineWord' ||
          action === 'lightningStrike' ||
          action === 'thunderclapWave' ||
          action === 'frightfulPresence' ||
          action === 'crimsonWingAttack' ||
          action === 'wingAttack' ||
          action === 'antimagicCone' ||
          action === 'antimagicConeSweep' ||
          action === 'shadowDash'
        ) {
          const pts = targetIds
            .map((id) => api.point(id, action === 'powerWordFortify' || action === 'regenerate' ? 'feet' : 'chest'))
            .filter((p): p is THREE.Vector3 => p !== null);
          const isMove = action === 'moveCelestial' || action === 'moveWhirlwind';
          const moveFrom = isMove ? (moonStart ?? castFrom) : castFrom;
          const atPt =
            (hazard ? new THREE.Vector3(hazard.center.x, hazard.center.y, hazard.center.z) : null) ??
            (action === 'crownOfStars' || action === 'divineWord' || action === 'escapeWhirlwind'
              ? (ground ?? castFrom)
              : null) ??
            pts[0] ??
            aim ??
            ground ??
            castFrom;
          const rad =
            hazard?.radius ??
            (action === 'fireStorm' || action === 'reverseGravity' || action === 'divineWord'
              ? Math.max(5, area || 9)
              : action === 'forcecage'
                ? variant === 'box'
                  ? 1.5
                  : 3
                : Math.max(2, area || 3));
          fx?.highSpell({
            action,
            from: moveFrom,
            at: atPt,
            targets: pts.length ? pts : [atPt],
            radius: rad,
            speed: aiK,
            ...(variant ? { variant } : {}),
          });
          const fCol =
            action === 'fireStorm' || action === 'delayedBlastFireball' || action === 'detonateFireball'
              ? '#ff6a18'
              : action === 'forcecage' ||
                  action === 'whirlwind' ||
                  action === 'moveWhirlwind' ||
                  action === 'escapeWhirlwind' ||
                  action === 'lightningStrike' ||
                  action === 'thunderclapWave'
                ? '#78e8ff'
                : action === 'reverseGravity' || action === 'antimagicCone' || action === 'antimagicConeSweep'
                  ? '#8a68ff'
                  : action === 'regenerate'
                    ? '#4cff98'
                    : action === 'frightfulPresence' || action === 'shadowDash'
                      ? '#ff2240'
                      : '#ffe074';
          if (action === 'fireStorm' || action === 'detonateFireball') {
            const floor = firstCenter ? new THREE.Vector3().copy(firstCenter) : atPt;
            spectacle?.scar('molten', floor, rad * 0.58, !reduced());
            if (!reduced()) fx?.detonation(floor, rad, aiK, false);
          }
          keyLight(atPt.clone().addScaledVector(UP_VEC, 1.1), fCol, 19, 0.56 / aiK);
          if (
            action === 'fireStorm' ||
            action === 'detonateFireball' ||
            action === 'divineWord' ||
            action === 'lightningStrike' ||
            action === 'thunderclapWave' ||
            action === 'reverseGravity'
          ) {
            api.shake(0.38);
          }
          await api.wait(sp(270, actId));
        } else if (
          action === 'powerWordStun' ||
          action === 'antimagicField' ||
          action === 'holyAura' ||
          action === 'mindBlank' ||
          action === 'dominateMonster' ||
          action === 'sunburst' ||
          action === 'befuddlement' ||
          action === 'maze' ||
          action === 'incendiaryCloud' ||
          action === 'earthquake' ||
          action === 'maddeningDarkness' ||
          action === 'horridWilting'
        ) {
          const groundTargets = action === 'maze' || action === 'horridWilting';
          const pts = targetIds
            .map((id) => api.point(id, groundTargets ? 'feet' : 'chest'))
            .filter((p): p is THREE.Vector3 => p !== null);
          const declPt = decl.targets.point
            ? new THREE.Vector3(decl.targets.point.x, decl.targets.point.y, decl.targets.point.z)
            : null;
          const isSelfAura = action === 'antimagicField' || action === 'holyAura';
          const isZoneCast =
            action === 'sunburst' ||
            action === 'incendiaryCloud' ||
            action === 'earthquake' ||
            action === 'maddeningDarkness' ||
            action === 'horridWilting';
          const atPt = isSelfAura
            ? (ground ?? castFrom)
            : isZoneCast
              ? ((hazard ? new THREE.Vector3(hazard.center.x, hazard.center.y, hazard.center.z) : null) ??
                declPt ??
                aim ??
                ground ??
                castFrom)
              : (pts[0] ?? aim ?? ground ?? castFrom);
          const rad =
            hazard?.radius ??
            (action === 'antimagicField'
              ? toMeters({ ft: 10 })
              : action === 'holyAura'
                ? toMeters({ ft: 30 })
                : action === 'sunburst'
                  ? def?.targeting.type === 'area'
                    ? area
                    : toMeters({ ft: 60 })
                  : action === 'maddeningDarkness'
                    ? toMeters({ ft: 60 })
                    : action === 'earthquake'
                      ? toMeters({ ft: 40 })
                      : action === 'horridWilting'
                        ? def?.targeting.type === 'area'
                          ? area
                          : toMeters({ ft: 30 })
                        : action === 'incendiaryCloud'
                          ? toMeters({ ft: 20 })
                          : 2.4);
          fx?.highSpell({
            action,
            from: castFrom,
            at: atPt,
            targets: pts.length ? pts : [atPt],
            radius: rad,
            speed: aiK,
            ...(variant ? { variant } : {}),
          });
          const fCol =
            action === 'sunburst'
              ? '#fff49c'
              : action === 'holyAura'
                ? '#ffe474'
                : action === 'antimagicField'
                  ? '#9084e8'
                  : action === 'mindBlank'
                    ? '#d8f8ff'
                    : action === 'maze'
                      ? '#78d8ff'
                      : action === 'incendiaryCloud'
                        ? '#ff6414'
                        : action === 'earthquake'
                          ? '#ff9a38'
                          : action === 'maddeningDarkness'
                            ? '#a832ff'
                            : action === 'horridWilting'
                              ? '#c89448'
                              : action === 'dominateMonster'
                                ? '#e828b4'
                                : action === 'befuddlement'
                                  ? '#ff38b4'
                                  : '#ffe066';
          if (action === 'sunburst') spectacle?.scar('sigil', atPt, 4.8);
          keyLight(atPt.clone().addScaledVector(UP_VEC, 1.1), fCol, action === 'sunburst' ? 32 : 15, 0.58 / aiK);
          if (action === 'earthquake') api.shake(0.66, 0.58 / aiK);
          else if (action === 'sunburst') api.shake(0.42);
          else if (
            action === 'incendiaryCloud' ||
            action === 'maddeningDarkness' ||
            action === 'horridWilting' ||
            action === 'powerWordStun'
          ) {
            api.shake(0.34);
          } else if (action === 'maze' || action === 'befuddlement') {
            api.shake(0.26);
          }
          await api.wait(sp(270, actId));
        } else {
          const isEye = action === 'trueSeeing' || action.toLowerCase().includes('eyebite');
          const pts = targetIds
            .map((id) =>
              api.point(
                id,
                isEye
                  ? 'head'
                  : action === 'heal' || action === 'heroesFeast' || action === 'summonFiend' || action === 'conjureFey'
                    ? 'feet'
                    : 'chest',
              ),
            )
            .filter((p): p is THREE.Vector3 => p !== null);
          const zone =
            action === 'weird' ||
            action === 'stormOfVengeance' ||
            action === 'bladeOfDisaster' ||
            action === 'deathKnightHellfireOrb';
          const anchor =
            action === 'timeStop' || action === 'wish'
              ? ground
              : zone && firstCenter
                ? new THREE.Vector3().copy(firstCenter)
                : null;
          const atPt =
            anchor ?? pts[0] ?? (hazard ? new THREE.Vector3().copy(hazard.center) : null) ?? aim ?? ground ?? castFrom;
          const rad =
            action === 'circleOfDeath'
              ? Math.max(6, area || 18)
              : action === 'globeOfInvulnerability'
                ? (hazard?.radius ?? 3)
                : (hazard?.radius ?? Math.max(1.8, area || 3));
          fx?.highSpell({
            action,
            ground: ground ?? undefined,
            reducedMotion: reduced(),
            from: castFrom,
            at: atPt,
            targets: pts.length ? pts : [atPt],
            radius: rad,
            speed: aiK,
            ...(variant ? { variant } : {}),
          });
          const flashCol =
            action === 'heal' || action === 'massCureWounds' || action === 'greaterRestoration'
              ? '#58ffaa'
              : action === 'heroesFeast' || action === 'trueSeeing' || action === 'dawn' || action === 'moveDawn'
                ? '#ffd966'
                : action === 'harm' || action === 'circleOfDeath'
                  ? '#b838a8'
                  : action === 'globeOfInvulnerability'
                    ? '#52c4ff'
                    : action === 'summonFiend'
                      ? variant === 'yugoloth'
                        ? '#88ee38'
                        : '#ff4818'
                      : action === 'conjureFey' || action === 'feyGuardianStrike'
                        ? '#d88cff'
                        : action === 'ottoIrresistibleDance' || action === 'massSuggestion' || action === 'mentalPrison'
                          ? '#ff78d8'
                          : '#c48eff';
          const execution = action === 'powerWordKill',
            hellfire = action === 'deathKnightHellfireOrb';
          if (execution || hellfire) {
            await api.wait(sp(execution ? 320 : 406, actId));
            check();
            if (execution && victimFloor) spectacle?.scar('rift', victimFloor, 2.52);
            if (hellfire) spectacle?.scar('molten', atPt, 3.4, !reduced());
            freeze(0.075, aiK);
            api.shake(execution ? 0.63 : 0.51, 0.4 / aiK);
          } else if (action === 'stormOfVengeance' || action === 'psychicScream') api.shake(0.37, 0.44 / aiK);
          keyLight(
            execution ? atPt : atPt.clone().add(UP_VEC),
            accent(action, flashCol),
            level >= 7 || execution || hellfire ? 24 : 13,
            0.5 / aiK,
          );
          if (
            action === 'circleOfDeath' ||
            action === 'destructiveWave' ||
            action === 'titanSlam' ||
            action === 'titanBarrage'
          ) {
            api.shake(0.36);
          }
          if (!execution && !hellfire) await api.wait(sp(250, actId));
        }
      } else if ((action === 'thunderwave' || action === 'thunderclap') && ground) {
        fx?.thunder(ground, area, aiK);
        api.flash(origin ?? ground, '#73eaff', 11, 0.32 / aiK);
        api.shake(0.27);
        await api.wait(sp(215, actId));
      } else if ((action === 'wordOfRadiance' || action === 'turnUndead' || action === 'preserveLife') && ground) {
        fx?.dawn(ground, Math.min(area, 3.8), aiK);
        api.flash(origin ?? ground, '#ffe294', 10, 0.43 / aiK);
        await api.wait(sp(220, actId));
      } else if (
        (action === 'web' ||
          action === 'entangle' ||
          action === 'grease' ||
          action === 'acidSplash' ||
          action === 'hailOfThorns') &&
        aim
      ) {
        const at = hazard
          ? new THREE.Vector3().copy(hazard.center)
          : firstTarget
            ? (api.point(firstTarget, 'feet') ?? aim)
            : aim;
        fx?.burst(action, at, hazard?.radius ?? area, aiK);
        await api.wait(sp(230, actId));
      } else if (
        (action === 'actionSurge' ||
          action === 'secondWind' ||
          action === 'sacredWeapon' ||
          action === 'innateSorcery') &&
        ground
      ) {
        const color = action === 'secondWind' ? '#69ffb5' : action === 'innateSorcery' ? '#dd77ff' : '#ffce46';
        const at = action === 'sacredWeapon' ? (actor?.equipment?.weaponOrigin?.() ?? hand ?? ground) : ground;
        fx?.empower(action, at, aiK);
        api.flash(origin ?? ground, color, 11, 0.39 / aiK);
      } else if (decl.action === 'divineSmite' || decl.action === 'searingSmite') {
        const at = firstTarget && api.point(firstTarget, 'feet');
        if (at) {
          const fire = decl.action === 'searingSmite';
          fx?.smite(at, fire, aiK);
          keyLight(at.clone().setY(at.y + 1), fire ? '#ff5112' : '#ffe785', 23, 0.48 / aiK);
          if (!fire && !spellBlast) freeze(0.048, aiK);
          api.shake(0.34);
        }
      } else if (
        decl.action === 'staggeringSmite' ||
        decl.action === 'eldritchSmite' ||
        decl.action === 'shiningSmite'
      ) {
        const at = (firstTarget && api.point(firstTarget, 'feet')) ?? ground;
        if (at) {
          const smStyle =
            decl.action === 'eldritchSmite' ? 'eldritch' : decl.action === 'shiningSmite' ? 'shining' : 'staggering';
          fx?.heavySmite(at, smStyle, aiK);
          const col = smStyle === 'eldritch' ? '#d42868' : smStyle === 'shining' ? '#ffe878' : '#d26cff';
          api.flash(at.clone().setY(at.y + 1), col, 16, 0.5 / aiK);
          api.shake(0.36);
          await api.wait(sp(240, actId));
        }
      } else if (decl.action === 'wallOfFire') {
        const basePt = hazard ? new THREE.Vector3(hazard.center.x, hazard.center.y, hazard.center.z) : (aim ?? ground);
        if (basePt) {
          const wallShape = hazard?.shape === 'ring' || variant === 'ring' ? 'ring' : 'line';
          if (wallShape === 'line') {
            let endPt: THREE.Vector3;
            if (hazard?.end) {
              endPt = new THREE.Vector3(hazard.end.x, hazard.end.y, hazard.end.z);
            } else {
              const dirVec = direction ? new THREE.Vector3(direction.x, 0, direction.z) : new THREE.Vector3(1, 0, 0);
              if (dirVec.lengthSq() < 1e-6) dirVec.set(1, 0, 0);
              else dirVec.normalize();
              endPt = basePt.clone().addScaledVector(dirVec, Math.min(12, area || 10));
            }
            fx?.wallOfFireBurst(basePt, endPt, 'line', hazard?.width ?? 1.5, aiK);
            api.flash(
              basePt
                .clone()
                .lerp(endPt, 0.5)
                .add(new THREE.Vector3(0, 1.4, 0)),
              '#ff6a18',
              15,
              0.65 / aiK,
            );
          } else {
            const rad = hazard?.radius ?? 6;
            fx?.wallOfFireBurst(basePt, rad, 'ring', hazard?.width ?? 1.5, aiK);
            api.flash(basePt.clone().add(new THREE.Vector3(0, 1.4, 0)), '#ff6a18', 15, 0.65 / aiK);
          }
          api.shake(0.34);
          await api.wait(sp(280, actId));
        }
      } else if (decl.action === 'iceStorm' && aim) {
        const rad = hazard?.radius ?? area;
        fx?.iceStorm(aim, rad, aiK);
        spectacle?.scar('frost', aim, rad * 0.78);
        api.flash(aim.clone().add(new THREE.Vector3(0, 1.4, 0)), '#9ce8ff', 15, 0.58 / aiK);
        api.shake(0.36);
        await api.wait(sp(320, actId));
      } else if (decl.action === 'vitriolicSphere' && (hand ?? origin) && aim) {
        const launchFrom = (hand ?? origin) as THREE.Vector3;
        const flyTo = aim.clone().add(new THREE.Vector3(0, 0.35, 0));
        if (await fire('acid', launchFrom, flyTo, { orb: true, speed: 20 * aiK })) settle = api.wait(sp(300, actId));
        fx?.vitriolicSplash(aim, area, aiK);
        api.flash(aim.clone().add(new THREE.Vector3(0, 0.8, 0)), '#b8ff38', 14, 0.62 / aiK);
        api.shake(0.34);
        if (!settle) await api.wait(sp(280, actId));
      } else if (decl.action === 'blight') {
        for (const t of targetIds) {
          const feet = api.point(t, 'feet') ?? api.point(t, 'chest');
          if (feet) {
            fx?.blightWither(feet, aiK);
            api.flash(feet.clone().add(new THREE.Vector3(0, 1.0, 0)), '#52e078', 12, 0.48 / aiK);
          }
        }
        await api.wait(sp(260, actId));
      } else if (decl.action === 'psychicLance') {
        const fromPt = hand ?? origin;
        for (const t of targetIds) {
          const chest = api.point(t, 'chest');
          if (fromPt && chest) {
            fx?.psychicLance(fromPt, chest, aiK);
            api.flash(chest, '#e474ff', 14, 0.46 / aiK);
          }
        }
        api.shake(0.24);
        await api.wait(sp(260, actId));
      } else if (decl.action === 'banishment') {
        for (const t of targetIds) {
          const chest = api.point(t, 'chest');
          if (chest) {
            fx?.banishmentRift(chest, false, aiK);
            api.flash(chest, '#c48eff', 13, 0.52 / aiK);
          }
        }
        await api.wait(sp(280, actId));
      } else if (
        decl.action === 'epicTeleport' ||
        decl.action === 'arcaneCharge' ||
        decl.action === 'moonlightStep' ||
        decl.action === 'fiendTeleport' ||
        decl.action === 'dimensionDoor' ||
        decl.action === 'shadowStep' ||
        decl.action === 'trickstersTransposition' ||
        decl.action === 'feyStepSpirit' ||
        decl.action === 'feyStep'
      ) {
        if (!blinkFrom) {
          const pStyle = TELEPORT_PORTAL_STYLE[decl.action] ?? 'arcane';
          if (ground) fx?.portalBlink(ground, pStyle, false, aiK);
          if (aim && (!ground || aim.distanceToSquared(ground) > 0.25)) {
            fx?.portalBlink(aim, pStyle, true, aiK);
          }
          api.flash(
            origin ?? ground ?? aim ?? new THREE.Vector3(),
            pStyle === 'shadow' ? '#6d2cd8' : '#b87cff',
            11,
            0.45 / aiK,
          );
          await api.wait(sp(220, actId));
        }
      } else if (decl.action === 'polymorph' || decl.action === 'revertPolymorph') {
        const targets = targetIds.length ? targetIds : [actId];
        for (const t of targets) {
          const feet = api.point(t, 'feet');
          if (
            feet &&
            !group.some(
              (g) =>
                (g.t === 'statusApplied' || g.t === 'statusRemoved') && g.statusId === 'polymorph' && g.target === t,
            )
          ) {
            fx?.polymorphSpiral(feet, aiK);
            api.flash(feet.clone().add(new THREE.Vector3(0, 1.0, 0)), '#7cf29a', 12, 0.52 / aiK);
          }
        }
        await api.wait(sp(240, actId));
      } else if (
        decl.action === 'confusion' ||
        decl.action === 'compulsion' ||
        decl.action === 'redirectCompulsion' ||
        decl.action === 'charmMonster' ||
        decl.action === 'dominateBeast' ||
        decl.action === 'phantasmalKiller'
      ) {
        const kind =
          decl.action === 'confusion'
            ? 'confusion'
            : decl.action === 'compulsion' || decl.action === 'redirectCompulsion'
              ? 'compulsion'
              : decl.action === 'charmMonster'
                ? 'charm'
                : decl.action === 'dominateBeast'
                  ? 'dominate'
                  : 'nightmare';
        const col =
          kind === 'confusion'
            ? '#d26eff'
            : kind === 'compulsion'
              ? '#ffe074'
              : kind === 'charm'
                ? '#ff7ec4'
                : kind === 'dominate'
                  ? '#d878ff'
                  : '#c82468';
        if (kind === 'confusion' || decl.action === 'compulsion') {
          const center = aim ?? ground;
          if (center) {
            fx?.mindEffect(kind, center, Math.min(area, 4.5), aiK);
            api.flash(center.clone().add(new THREE.Vector3(0, 1.0, 0)), col, 12, 0.55 / aiK);
          }
        } else if (decl.action === 'redirectCompulsion' && targetIds.length === 0) {
          const fallbackPt =
            aim ??
            (ground && direction
              ? ground.clone().add(horizontal(new THREE.Vector3(direction.x, 0, direction.z)).multiplyScalar(3))
              : ground);
          if (fallbackPt) {
            fx?.mindEffect('compulsion', fallbackPt, Math.min(area, 3.6), aiK);
            api.flash(fallbackPt.clone().add(new THREE.Vector3(0, 1.0, 0)), col, 12, 0.55 / aiK);
          }
        } else {
          for (const t of targetIds) {
            const pt = api.point(t, 'head') ?? api.point(t, 'chest');
            if (pt) {
              fx?.mindEffect(kind, pt, 1.8, aiK);
              api.flash(pt, col, 11, 0.48 / aiK);
            }
          }
        }
        await api.wait(sp(260, actId));
      } else if (decl.action === 'blackTentacles' && aim) {
        fx?.wave(aim, '#6c24b8', hazard?.radius ?? area, 0.58 / aiK);
        impactBurst(api.particles, aim.clone().add(new THREE.Vector3(0, 0.4, 0)), 'necrotic', undefined, true, aiK);
        api.flash(aim.clone().add(new THREE.Vector3(0, 0.9, 0)), '#8838e8', 12, 0.58 / aiK);
        await api.wait(sp(280, actId));
      } else if (
        (decl.action === 'controlWater' || decl.action === 'waterySphere' || decl.action === 'moveWaterySphere') &&
        aim
      ) {
        if (moonStart) camera?.frame(aim);
        fx?.wave(aim, '#38b2ff', hazard?.radius ?? area, 0.56 / aiK);
        impactBurst(api.particles, aim.clone().add(new THREE.Vector3(0, 0.5, 0)), 'cold', undefined, false, aiK);
        api.flash(aim.clone().add(new THREE.Vector3(0, 1.0, 0)), '#58ccff', 12, 0.55 / aiK);
        await api.wait(sp(280, actId));
      } else if (decl.action === 'stormSphere' && aim) {
        fx?.thunder(aim, Math.min(hazard?.radius ?? area, 4.8), aiK);
        api.flash(aim.clone().add(new THREE.Vector3(0, 1.6, 0)), '#64ecff', 15, 0.52 / aiK);
        api.shake(0.3);
        await api.wait(sp(280, actId));
      } else if (decl.action === 'sickeningRadiance' && aim) {
        fx?.wave(aim, '#b8ff38', Math.min(hazard?.radius ?? area, 6.5), 0.62 / aiK);
        api.flash(aim.clone().add(new THREE.Vector3(0, 1.2, 0)), '#c8ff44', 13, 0.62 / aiK);
        await api.wait(sp(280, actId));
      } else if (decl.action === 'hallucinatoryTerrain' && aim) {
        fx?.hypnoticPattern(aim, Math.min(hazard?.radius ?? area, 4.2), aiK);
        api.flash(aim.clone().add(new THREE.Vector3(0, 1.2, 0)), '#d498ff', 11, 0.6 / aiK);
        await api.wait(sp(260, actId));
      } else if (decl.action === 'privateSanctum' && aim) {
        fx?.wave(aim, '#b87cff', Math.min(hazard?.radius ?? area, 5.2), 0.6 / aiK);
        api.flash(aim.clone().add(new THREE.Vector3(0, 1.2, 0)), '#c894ff', 11, 0.56 / aiK);
        await api.wait(sp(260, actId));
      } else if (decl.action === 'stoneShape' && aim) {
        dustRing(api.particles, aim, Math.min(hazard?.radius ?? area, 3.0), 34);
        fx?.wave(aim, '#bfa88a', hazard?.radius ?? area, 0.5 / aiK);
        api.shake(0.28);
        await api.wait(sp(260, actId));
      } else if (decl.action === 'environmentalBurst' && aim) {
        const el = variant && CHROMATIC_ELEMENTS.has(variant) ? variant : (dtype ?? 'fire');
        fx?.environmentalBurst(aim, area, el, aiK);
        api.flash(aim.clone().add(new THREE.Vector3(0, 1.0, 0)), FLASH_OF[el] ?? '#ff8c38', 15, 0.56 / aiK);
        api.shake(0.34);
        await api.wait(sp(300, actId));
      } else if (decl.action === 'bastionOfLaw') {
        for (const t of targetIds.length ? targetIds : [actId]) {
          const chest = api.point(t, 'chest');
          if (chest) {
            fx?.wardDeflect(chest, origin, 'bastion', api.character(t)?.height ?? 1.7, aiK);
            api.flash(chest, '#ffe074', 11, 0.45 / aiK);
          }
        }
        await api.wait(sp(220, actId));
      } else if (decl.action === 'branchesOfTheTree') {
        for (const t of targetIds) {
          const chest = api.point(t, 'chest');
          if (origin && chest) fx?.vineLash(origin, chest, 'roots', aiK);
          if (chest) api.flash(chest, '#6ef28a', 10, 0.4 / aiK);
        }
        await api.wait(sp(220, actId));
      } else if (decl.action === 'resonantToll') {
        for (const t of targetIds) {
          const chest = api.point(t, 'chest');
          const feet = api.point(t, 'feet');
          if (feet) fx?.sonicChime(feet, 2.2, '#ffd974', aiK);
          if (chest) {
            fx?.tollBell(chest, aiK);
            api.flash(chest, '#ffd974', 11, 0.44 / aiK);
          }
        }
        await api.wait(sp(240, actId));
      } else if (
        decl.action === 'wholenessOfBody' ||
        decl.action === 'auraOfVitality' ||
        decl.action === 'vitalityPulse'
      ) {
        for (const t of targetIds.length ? targetIds : [actId]) {
          const feet = api.point(t, 'feet');
          if (feet) {
            fx?.lotusHeal(feet, api.character(t)?.height ?? 1.7, aiK);
            api.flash(feet.clone().add(new THREE.Vector3(0, 1.0, 0)), '#6ef29c', 11, 0.48 / aiK);
          }
        }
        await api.wait(sp(220, actId));
      } else if (
        decl.action === 'sorceryIncarnate' ||
        decl.action === 'divination' ||
        decl.action === 'arcaneEye' ||
        decl.action === 'locateCreature'
      ) {
        const styleOmen =
          decl.action === 'sorceryIncarnate' ? 'sorcery' : decl.action === 'divination' ? 'divination' : 'eye';
        if (ground) {
          fx?.omenHalo(ground, styleOmen, actor?.height ?? 1.7, aiK);
          api.flash(origin ?? ground, styleOmen === 'sorcery' ? '#df68ff' : '#ffe478', 11, 0.48 / aiK);
        }
        await api.wait(sp(220, actId));
      } else if (
        decl.action === 'auraOfLife' ||
        decl.action === 'auraOfPurity' ||
        decl.action === 'fountOfMoonlight' ||
        decl.action === 'conjureWoodlandBeings' ||
        decl.action === 'conjureMinorElementals'
      ) {
        if (ground) {
          const auraColor =
            decl.action === 'auraOfLife'
              ? '#ff96c4'
              : decl.action === 'auraOfPurity'
                ? '#bfe8ff'
                : decl.action === 'fountOfMoonlight'
                  ? '#b8e8ff'
                  : decl.action === 'conjureWoodlandBeings'
                    ? '#64f296'
                    : '#ff8a34';
          if (decl.action === 'conjureMinorElementals') fx?.environmentalBurst(ground, 3.8, 'fire', aiK);
          else fx?.wave(ground, auraColor, 3.6, 0.62 / aiK);
          api.flash(origin ?? ground, auraColor, 12, 0.55 / aiK);
        }
        await api.wait(sp(240, actId));
      } else if (
        decl.action === 'deathWard' ||
        decl.action === 'freedomOfMovement' ||
        decl.action === 'stoneskin' ||
        decl.action === 'greaterInvisibility' ||
        decl.action === 'shadowOfMoil' ||
        decl.action === 'fireShield' ||
        decl.action === 'resilientSphere'
      ) {
        for (const t of targetIds.length ? targetIds : [actId]) {
          const chest = api.point(t, 'chest');
          const feet = api.point(t, 'feet');
          const hgt = api.character(t)?.height ?? 1.7;
          if (decl.action === 'resilientSphere' && chest) {
            fx?.shield(chest, hgt, aiK);
            api.flash(chest, '#9ae6ff', 11, 0.48 / aiK);
          } else if (decl.action === 'shadowOfMoil' && feet) {
            fx?.wave(feet, '#7a28c8', 2.0, 0.52 / aiK);
            api.flash(chest ?? feet, '#7a28c8', 11, 0.48 / aiK);
          } else if (decl.action === 'fireShield' && feet) {
            const chill = variant === 'chill';
            fx?.wave(feet, chill ? '#6ee4ff' : '#ff6a18', 1.9, 0.5 / aiK);
            api.flash(chest ?? feet, chill ? '#7ae8ff' : '#ff7424', 11, 0.48 / aiK);
          } else if (feet) {
            const col =
              decl.action === 'stoneskin' ? '#d89b3c' : decl.action === 'greaterInvisibility' ? '#9ceeff' : '#ffe478';
            fx?.halo(feet, hgt, aiK);
            api.flash(chest ?? feet, col, 10, 0.45 / aiK);
          }
        }
        await api.wait(sp(200, actId));
      } else if (
        decl.action === 'summonAberration' ||
        decl.action === 'summonConstruct' ||
        decl.action === 'summonElemental' ||
        decl.action === 'summonBeast' ||
        decl.action === 'summonFey' ||
        decl.action === 'summonUndead' ||
        decl.action === 'guardianOfFaith' ||
        decl.action === 'faithfulHound' ||
        decl.action === 'giantInsect' ||
        decl.action === 'conjureAnimals' ||
        decl.action === 'moveConjureAnimals' ||
        decl.action === 'summonFamiliar' ||
        decl.action === 'summonInvestedFamiliar' ||
        decl.action === 'summonPrimalBeast' ||
        decl.action === 'summonTrainedBeast' ||
        decl.action === 'phantasmalBeast' ||
        decl.action === 'phantasmalFey'
      ) {
        if (aim) {
          const isRadiant = decl.action === 'guardianOfFaith';
          const isFey =
            decl.action === 'faithfulHound' || decl.action === 'summonFey' || decl.action === 'phantasmalFey';
          const isEldritch = decl.action === 'summonAberration' || decl.action === 'phantasmalBeast';
          const isConstruct = decl.action === 'summonConstruct';
          const isElemental =
            decl.action === 'summonElemental' ||
            decl.action === 'summonFamiliar' ||
            decl.action === 'summonInvestedFamiliar';
          const isUndead = decl.action === 'summonUndead';
          const col = isRadiant
            ? '#ffe278'
            : isFey
              ? '#8ef0ff'
              : isEldritch
                ? '#b85eff'
                : isConstruct
                  ? '#e8aa46'
                  : isElemental
                    ? '#ff7a24'
                    : isUndead
                      ? '#54e882'
                      : '#6ef28e';
          const burstType = isRadiant
            ? 'radiant'
            : isFey
              ? 'cold'
              : isEldritch
                ? 'psychic'
                : isConstruct
                  ? 'force'
                  : isElemental
                    ? 'fire'
                    : isUndead
                      ? 'necrotic'
                      : 'poison';
          const midPt = aim.clone().add(new THREE.Vector3(0, 1.0, 0));
          fx?.wave(aim, col, 2.35, 0.56 / aiK);
          fx?.wave(aim.clone().setY(aim.y + 0.1), '#ffffff', 1.45, 0.38 / aiK);
          if (isRadiant) fx?.omenHalo(aim, 'divination', 2.0, aiK);
          else if (isFey) fx?.portalBlink(aim, 'fey', true, aiK);
          else if (isEldritch) fx?.banishmentRift(midPt, true, aiK);
          else if (isUndead) fx?.portalBlink(aim, 'shadow', true, aiK);
          else if (isElemental) fx?.environmentalBurst(aim, 2.4, 'fire', aiK);
          else if (isConstruct) fx?.omenHalo(aim, 'cosmic', 1.8, aiK);
          else fx?.wildShapeBurst(aim, aiK);
          impactBurst(api.particles, midPt, burstType, undefined, true, aiK);
          api.flash(midPt, col, 13, 0.54 / aiK);
          await api.wait(sp(240, actId));
        }
      } else if (decl.action === 'spiritGuardians') {
        const feet = api.point(actId, 'feet');
        if (feet && def?.targeting.type === 'area') fx?.wave(feet, '#ffe470', toMeters(def.targeting.size), 0.66 / aiK);
      } else if (decl.action === 'rage') {
        const feet = api.point(actId, 'feet');
        if (feet) {
          fx?.rageBurst(feet, aiK);
          api.flash(feet.clone().add(new THREE.Vector3(0, 1, 0)), '#ff3b1a', 12, 0.45 / aiK);
          api.shake(0.22);
        }
      } else if (decl.action === 'wildShape') {
        if (!group.some((g) => g.t === 'statusApplied' && g.statusId === 'wildShape')) {
          const feet = api.point(actId, 'feet');
          if (feet) {
            fx?.wildShapeBurst(feet, aiK);
            api.flash(feet.clone().add(new THREE.Vector3(0, 1, 0)), '#6ef28a', 11, 0.5 / aiK);
          }
        }
      } else if (decl.action === 'revertWildShape') {
        if (!group.some((g) => g.t === 'statusRemoved' && g.statusId === 'wildShape')) {
          const feet = api.point(actId, 'feet');
          if (feet) {
            fx?.wildShapeBurst(feet, aiK);
            api.flash(feet.clone().add(new THREE.Vector3(0, 1, 0)), '#8ef5b4', 10, 0.45 / aiK);
          }
        }
      } else if (isSpiritualStrike && firstTarget) {
        const chest = api.point(firstTarget, 'chest');
        if (chest) {
          celestialSlash(chest, aiK);
          fx?.wave(chest, '#ffe478', 1.35, 0.3 / aiK, true);
          impactBurst(api.particles, chest, 'radiant', origin ?? undefined, false, aiK);
          impactBurst(api.particles, chest, 'force', origin ?? undefined, false, aiK);
          api.flash(chest, '#ffd966', 11, 0.38 / aiK);
        }
      } else if (isBeastBite && firstTarget) {
        const chest = api.point(firstTarget, 'chest');
        if (chest) biteImpact(chest);
      } else if (decl.action === 'viciousMockery') {
        for (const t of targetIds) {
          const headPt = api.point(t, 'head') ?? api.point(t, 'chest');
          if (headPt) {
            fx?.viciousMockery(headPt, aiK);
            impactBurst(api.particles, headPt, 'psychic', undefined, false, aiK);
            api.flash(headPt, '#d966ff', 9, 0.35 / aiK);
          }
        }
      } else if ((decl.action === 'moonbeam' || decl.action === 'moveMoonbeam') && aim) {
        fx?.moonbeam(aim, hazard?.radius ?? area, aiK, moonStart);
        if (moonStart) {
          camera?.frame(aim);
          await api.wait(sp(340, actId));
        }
        impactBurst(api.particles, aim.clone().add(new THREE.Vector3(0, 0.9, 0)), 'radiant', undefined, false, aiK);
        api.flash(aim.clone().add(new THREE.Vector3(0, 1.5, 0)), '#c4ecff', 13, 0.7 / aiK);
        if (!moonStart) await api.wait(sp(300, actId));
      } else if ((decl.action === 'callLightning' || decl.action === 'callLightningBolt') && aim) {
        const len = def?.targeting.type === 'area' && 'size' in def.targeting ? toMeters(def.targeting.size) : 1.8;
        fx?.callLightning(aim, len, aiK);
        impactBurst(api.particles, aim.clone().add(new THREE.Vector3(0, 0.4, 0)), 'lightning', undefined, true, aiK);
        api.flash(aim.clone().add(new THREE.Vector3(0, 1.2, 0)), '#66ecff', 16, 0.45 / aiK);
        api.shake(0.36);
        await api.wait(sp(280, actId));
      } else if (decl.action === 'hypnoticPattern' && aim) {
        const len = def?.targeting.type === 'area' && 'size' in def.targeting ? toMeters(def.targeting.size) : 3.2;
        fx?.hypnoticPattern(aim, len, aiK);
        api.flash(aim.clone().add(new THREE.Vector3(0, 1.2, 0)), '#e88cff', 12, 0.7 / aiK);
        await api.wait(sp(320, actId));
      } else if (decl.action === 'hungerOfHadar' && aim) {
        const len = def?.targeting.type === 'area' && 'size' in def.targeting ? toMeters(def.targeting.size) : 3.2;
        fx?.hungerOfHadar(aim, len, aiK);
        impactBurst(api.particles, aim.clone().add(new THREE.Vector3(0, 0.6, 0)), 'necrotic', undefined, true, aiK);
        api.flash(aim.clone().add(new THREE.Vector3(0, 0.8, 0)), '#6b2cd8', 11, 0.75 / aiK);
        await api.wait(sp(320, actId));
      } else if (decl.action === 'armorOfAgathys') {
        const chest = api.point(actId, 'chest');
        if (chest) {
          impactBurst(api.particles, chest, 'cold', undefined, false, aiK);
          api.flash(chest, '#8fd8ff', 9, 0.4 / aiK);
        }
      } else if (decl.action === 'bardicInspiration') {
        for (const t of targetIds) {
          const feet = api.point(t, 'feet');
          const chest = api.point(t, 'chest');
          if (feet) fx?.halo(feet, api.character(t)?.height ?? 1.7, aiK);
          if (chest) api.flash(chest, '#ffe488', 8, 0.4 / aiK);
        }
      } else if (decl.action === 'hex') {
        for (const t of targetIds) {
          const feet = api.point(t, 'feet');
          const chest = api.point(t, 'chest');
          if (feet) fx?.wave(feet, '#a844ff', 1.4, 0.45 / aiK);
          if (chest) impactBurst(api.particles, chest, 'necrotic', undefined, false, aiK);
        }
      } else if (style === 'area' && hand && aim) {
        const len = area;
        if (beam) {
          const dir = beamDir ?? horizontal(aim.clone().sub(hand));
          if (decl.action === 'lightningBolt') {
            const start = origin ?? hand;
            fx?.lightning(start, dir, len, aiK);
            for (let d = 1; d < len; d += 3)
              impactBurst(api.particles, start.clone().addScaledVector(dir, d), 'lightning', undefined, false, aiK);
            api.flash(hand, '#51efff', 14, 0.32 / aiK);
            api.shake(0.24);
          } else if (dtype === 'fire') {
            flameCone(api.particles, hand, dir, len, aiK);
            if (action === 'obsidianBreath' || action === 'spiritBreath') {
              fx?.wave(hand, action === 'spiritBreath' ? '#9ffaff' : '#ff421c', 1.3, 0.32 / aiK, true);
              if (action === 'obsidianBreath') fx?.wave(hand, '#ffed93', 1.8, 0.56 / aiK);
            }
            if (nuke && ground)
              spectacle?.scar('molten', ground.clone().addScaledVector(dir, len * 0.68), len * 0.22, !reduced());
            keyLight(hand.clone().addScaledVector(dir, len * 0.45), '#ff7a24', nuke ? 24 : 12, 0.9 / aiK);
          } else
            impactBurst(
              api.particles,
              hand.clone().addScaledVector(dir, len / 2),
              dtype ?? 'force',
              undefined,
              false,
              aiK,
            );
        } else {
          const at = aim.clone();
          if (decl.action === 'shatter') {
            fx?.shatter(at, len, aiK);
            api.flash(at, '#90dfff', 11, 0.4 / aiK);
            api.shake(0.32);
          } else if (dtype === 'fire') {
            if (decl.action === 'fireball') {
              const flyTo = at.clone().add(new THREE.Vector3(0, 0.35, 0));
              if (await fire('fireBolt', hand, flyTo, { speed: 20 * aiK })) settle = api.wait(sp(320, actId));
              check();
              api.shake(0.29, 0.31 / aiK);
              freeze(level >= 6 ? 0.061 : 0.041, aiK);
            }
            if (action === 'fireball' || action === 'abyssalFirestorm') {
              if (!reduced()) fx?.detonation(at, len, aiK, false);
              spectacle?.scar('molten', at, len * 0.56, !reduced());
            }
            fireball(api.particles, at, len / 4, decl.action === 'fireball' ? len : undefined, aiK);
            keyLight(at.clone().add(UP_VEC), '#ff8a2a', 24, 0.62 / aiK);
          } else
            impactBurst(api.particles, at.add(new THREE.Vector3(0, 0.5, 0)), dtype ?? 'force', undefined, true, aiK);
        }
        if (!settle) await api.wait(sp(320, actId));
      } else if (targetedFlight && hand) {
        const kind = projectileFor(dtype, action);
        // Stagger nearby missiles together. Spatially separated clusters take turns
        // owning the shot, so a short first dart can't hide a distant second impact.
        const volleys: { anchor: THREE.Vector3; darts: { id: EntityId; to: THREE.Vector3 }[] }[] = [];
        for (const id of targetIds) {
          const to = api.point(id, 'chest');
          if (!to) continue;
          let volley = volleys.find((v) => !camera || v.anchor.distanceTo(to) <= 2.5);
          if (!volley) {
            volley = { anchor: to, darts: [] };
            volleys.push(volley);
          }
          volley.darts.push({ id, to });
        }
        for (const { anchor, darts } of volleys) {
          const tracked = await Promise.all(
            darts.map(async ({ id, to }, i) => {
              if (i) await api.wait(sp(i * 120, actId));
              const shifted = await fire(
                kind,
                hand,
                to,
                aiK !== 1 ? { speed: defaultProjectileSpeed(kind) * aiK } : {},
                i === 0,
                lastContact,
              );
              if (action === 'magicMissile') {
                const damage = group.find(
                  (e) => !handled.has(e) && e.t === 'damage' && e.target === id && e.source === actId,
                );
                if (damage?.t === 'damage') {
                  handled.add(damage);
                  impact([damage]);
                  const lethal = lethalHits.has(damage);
                  hit(
                    id,
                    damage.type,
                    hand,
                    damage.crit,
                    lethal,
                    false,
                    actId,
                    false,
                    damage.resisted,
                    damage.amount >= 12,
                  ).catch(swallow);
                }
              }
              return shifted;
            }),
          );
          lastContact = anchor;
          if (tracked.some(Boolean)) {
            settle = api.wait(sp(200, actId));
            if (anchor !== volleys.at(-1)?.anchor) await settle;
          }
        }
        if (decl.action === 'tollTheDead') {
          for (const t of targetIds) {
            const chest = api.point(t, 'chest');
            if (chest) {
              fx?.tollBell(chest, aiK);
              api.flash(chest, '#58e07c', 11, 0.45 / aiK);
            }
          }
        } else if (decl.action === 'divineSpark') {
          const sparkType = dtype === 'necrotic' ? 'necrotic' : 'radiant';
          const sparkColor = sparkType === 'necrotic' ? '#62e084' : '#ffe478';
          for (const t of targetIds) {
            const chest = api.point(t, 'chest');
            if (chest) {
              const feet = api.point(t, 'feet');
              if (feet) fx?.dawn(feet, 1.45, aiK);
              fx?.wave(chest, sparkColor, 1.35, 0.35 / aiK, true);
              impactBurst(api.particles, chest, sparkType, hand, false, aiK);
              api.flash(chest, sparkColor, 12, 0.42 / aiK);
            }
          }
        }
      } else if (style === 'buff') {
        for (const t of targetIds) {
          const feet = api.point(t, 'feet');
          if (feet && decl.action === 'haste') fx?.haste(feet, aiK);
          if (feet)
            impactBurst(api.particles, feet.clone().add(new THREE.Vector3(0, 1, 0)), 'radiant', undefined, false, aiK);
        }
      } else if (style === 'heal') {
        for (const t of targetIds) {
          if (group.some((e) => e.t === 'healed' && e.target === t)) continue;
          const feet = api.point(t, 'feet');
          const c = api.character(t);
          if (feet) healBurst(api.particles, feet, c?.height ?? 1.7, false, aiK);
        }
      }
      // Resolve an area contact once per victim, even where multiple meteor zones overlap.
      const contact = (events: GameEvent[], hitFrom: THREE.Vector3 | null) => {
        impact(
          events.filter(
            (e) =>
              e.t === 'roll' ||
              (e.t === 'damage' && !handled.has(e)) ||
              e.t === 'statusApplied' ||
              e.t === 'statusRemoved' ||
              e.t === 'concentration' ||
              (style === 'heal' && (e.t === 'healed' || e.t === 'tempHp')),
          ),
        );
        // Успешный спасбросок на 0 урона: короткое уклонение + вспышка отражения на цели.
        const deflected = new Set<EntityId>();
        for (const e of events) {
          if (
            e.t === 'roll' &&
            e.roll.kind === 'save' &&
            (e.roll.outcome === 'success' || e.roll.outcome === 'critSuccess') &&
            !deflected.has(e.roll.who) &&
            !group.some((d) => d.t === 'damage' && d.target === e.roll.who && (d.amount > 0 || d.resisted === 'immune'))
          ) {
            deflected.add(e.roll.who);
            deflect(e.roll.who, actId);
          }
        }
        const areaStruck = new Set<EntityId>();
        const areaLethal = new Set<EntityId>();
        for (const d of events) if (d.t === 'damage' && lethalHits.has(d)) areaLethal.add(d.target);
        for (const e of events) {
          if (e.t === 'damage' && !handled.has(e)) {
            handled.add(e);
            if (e.amount === 0 && deflected.has(e.target)) continue;
            if (style === 'area' && e.resisted !== 'immune') {
              if (areaStruck.has(e.target)) {
                secondaryHit(e, hitFrom, aiK);
                continue;
              }
              areaStruck.add(e.target);
            }
            const lethal = style === 'area' ? areaLethal.has(e.target) : lethalHits.has(e);
            const spectral = isSpiritualStrike && e.target === firstTarget;
            hit(
              e.target,
              e.type,
              hitFrom,
              e.crit,
              lethal,
              style === 'melee' && !spectral && !isBeastBite,
              actId,
              spectral,
              e.resisted,
              e.amount >= 12 || /smite/i.test(action),
              stagedImpact,
            ).catch(swallow);
          }
        }
      };
      if (meteors.length) {
        const batches = meteors.map((): GameEvent[] => []);
        const entities = api.session.getState?.()?.entities;
        for (const event of group) {
          const id = event.t === 'roll' ? event.roll.who : 'target' in event ? event.target : undefined;
          const body = id && entities?.[id];
          const p = id && !body && api.point(id, 'feet');
          let nearest = 0,
            best = Infinity;
          for (const [i, center] of meteors.entries()) {
            const gap = body ? distanceToPoint(body, center) : p ? p.distanceTo(center) : Infinity;
            if (gap < best) {
              nearest = i;
              best = gap;
            }
          }
          batches[nearest]?.push(event);
        }
        let elapsed = 0;
        for (const [i, center] of meteors.entries()) {
          const landing = meteorImpact(i);
          await api.wait((1000 * (landing - elapsed)) / aiK);
          elapsed = landing;
          check();
          keyLight(center.clone().add(UP_VEC), '#ff8129', 32, 0.49 / aiK);
          if (!reduced()) {
            fx?.detonation(center, def ? area : 12, aiK, true);
            fireball(api.particles, center, 1.3, undefined, aiK);
          }
          spectacle?.scar('molten', center, 4.2, !reduced());
          if (i === 0 || i === meteors.length - 1) freeze(0.075, aiK);
          api.shake(i === meteors.length - 1 ? 0.72 : 0.57, 0.53 / aiK);
          contact(batches[i] ?? [], center);
        }
      } else contact(group, style === 'area' && aim ? aim : hand);
      // High spells already have their own contact timing. Keep the short hold
      // for instant casts and for the final meteor, never for a decal's lifetime.
      if (settle) await settle;
      else if (!HIGH_SPELLS.has(action) || meteors.length) await api.wait(sp(180, actId));
      for (const e of group) if (!handled.has(e)) await presentEvent(e, false, actId);
      await recovery;
      return;
    }
    for (const e of group) if (!handled.has(e)) await presentEvent(e, false, actId);
  }

  return async (events) => {
    if (camera && api.killBeat)
      plan = planBeats(events, { content: api.session.content, state: api.session.getState() });
    let roll: RollBreakdown | undefined;
    for (const e of events) {
      if (e.t === 'actionDeclared') roll = undefined;
      if (e.t === 'roll') roll = e.roll;
      if (e.t !== 'reactionUsed' || e.target || !roll || !WAVE4B_CAPSTONES.has(e.reaction)) continue;
      const target = e.reaction === 'boonOfCombatProwess' || e.reaction === 'unerringStrike' ? roll.against : roll.who;
      if (target) reactionTargets.set(e, target);
    }
    events = finalRolls(events);
    const lastDamage = new Map<EntityId, GameEvent>();
    for (const e of events) {
      if (e.t === 'damage' && e.resisted !== 'immune' && (e.hpLost ?? e.amount) > 0) lastDamage.set(e.target, e);
      if (e.t === 'healed') lastDamage.delete(e.target);
      if (e.t === 'life') {
        const d = lastDamage.get(e.who);
        if (d && (e.state === 'dead' || e.state === 'downed')) lethalHits.add(d);
        lastDamage.delete(e.who);
      }
    }
    let i = 0;
    while (i < events.length) {
      check();
      const e = events[i] as GameEvent;
      if (e.t === 'actionDeclared') {
        const end = splitActionGroup(events, i);
        const group = events.slice(i + 1, end);
        const nextEv = events[end];
        if (e.action === 'jump' || e.action === 'jumpBonus') {
          const pairedMove =
            nextEv?.t === 'moved' && nextEv.actor === e.actor && (nextEv.kind === 'jump' || nextEv.kind === 'teleport')
              ? nextEv
              : null;
          let stocked = false;
          const stock = async () => {
            stocked = true;
            for (const g of group) await presentEvent(g);
            if (pairedMove) await performMove(pairedMove, true);
          };
          const count = 1 + group.length + (pairedMove ? 1 : 0);
          if (!hooks.presentOverride || !(await overridden(e, stock, count))) await stock();
          else if (!stocked) {
            for (const g of group) await presentEvent(g);
            if (pairedMove) await performMove(pairedMove, true);
          }
          i = end + (pairedMove ? 1 : 0);
          continue;
        }
        let stocked = false;
        const stock = async () => {
          stocked = true;
          // Arrival damage belongs to this action but must not ride the initial projectile.
          const firstMove = group.findIndex((g) => g.t === 'moved');
          const hasAttackBeforeMove = group.some(
            (g, i) => i < firstMove && g.t === 'roll' && g.roll.kind === 'attack' && g.roll.who === e.actor,
          );
          const moveIndex = hasAttackBeforeMove ? -1 : firstMove;
          const move = group[moveIndex];
          const blink = move?.t === 'moved' && move.actor === e.actor && move.kind === 'teleport';
          await presentAction(e, moveIndex < 0 ? group : group.slice(0, moveIndex), blink ? move.path[0] : undefined);
          if (moveIndex >= 0) for (const event of group.slice(moveIndex)) await presentEvent(event, false, e.actor);
          pendingPortalStyle = null;
        };
        if (!hooks.presentOverride || !(await overridden(e, stock, 1 + group.length))) await stock();
        else if (!stocked) for (const g of group) await presentEvent(g);
        i = end;
      } else {
        // События вне `actionDeclared` (OA, Riposte, перекаст концентрации):
        // склеиваем связанные `roll(attack) + damage*` и `concentration(end + start)` в один impact-пакет,
        // чтобы не было двойного звука `crit`, потери `rollId` и ложной плашки «Концентрация сорвана».
        if (e.t === 'roll' && e.roll.kind === 'attack') {
          const bundled: GameEvent[] = [e];
          let j = i + 1;
          while (j < events.length) {
            const nxt = events[j] as GameEvent;
            if (nxt.t === 'damage' && nxt.source === e.roll.who && (!e.roll.against || nxt.target === e.roll.against)) {
              bundled.push(nxt);
              j++;
            } else break;
          }
          if (camera) {
            const damage = bundled[1];
            const target = e.roll.against ?? (damage?.t === 'damage' ? damage.target : undefined);
            const from = api.point(e.roll.who, 'chest');
            const to = target ? api.point(target, 'chest') : null;
            await camera.acquire(camera.pair(from, to));
          }
          if (bundled.length > 1) impact(bundled);
        } else if (e.t === 'concentration' && e.op === 'end') {
          const nxt = events[i + 1];
          if (nxt?.t === 'concentration' && nxt.op === 'start' && nxt.who === e.who) {
            impact([e, nxt]);
          }
        }
        await presentEvent(e);
        i++;
      }
    }
  };
}
