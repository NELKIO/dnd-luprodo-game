/**
 * Существа на сцене: создание и удаление по состоянию, живые позы из `session.live` каждый кадр, точки на теле,
 * повороты к цели, видимость. Существо, появившееся в состоянии раньше, чем показано его появление
 * (`spawned.<id>` в очереди подачи), создаётся скрытым и невыбираемым; показывает его подача — или, если подача
 * его так и не показала (`skipAll`/`reset` без `sync`, перехват скина), восстановление: появления больше нет в
 * `session.presentation.queued()` и подача не идёт.
 */
import type { GameSession } from '@luprodo/game';
import {
  absentFromMap,
  activeStatusIds,
  type ContentBundle,
  type Creature,
  type EntityId,
  featuresOf,
  type GameState,
  type Vec3,
} from '@luprodo/rules';
import * as THREE from 'three';
import type { CharacterAnimator } from './characters/animator';
import type { EquipmentRig } from './characters/equipmentVisuals';
import {
  type CharacterDef,
  type CharacterView,
  proceduralBossIdOf,
  proceduralFiendIdOf,
  proceduralSummonIdOf,
  WILD_SHAPE_DEFS,
  type WildShapeForm,
  wave2cBossIdOf,
  wave2dBossIdOf,
} from './characters/loadCharacter';
import { setSkinBatch } from './characters/skinBatch';
import { cloneSurface } from './materials/surfaces';
import { isStealthStatus, safeNpcSpeed, spawnChangeOf } from './present';
import type { AuraSet } from './vfx/buff';
import { dustRing, impactBurst } from './vfx/impact';
import type { ParticleSystem } from './vfx/particles';

export type BodyPoint = 'chest' | 'hand' | 'feet' | 'head';

/** Сэмпл процедуры 3D-прыжка в момент времени `elapsed` (без аллокаций). */
export interface JumpPoseSample {
  x: number;
  y: number;
  z: number;
  scaleY: number;
  scaleXZ: number;
  pitchX: number;
  phase: 'anticipation' | 'flight' | 'landing' | 'done';
}

export interface JumpTimings {
  anticipation: number;
  flight: number;
  landing: number;
  total: number;
}

/** Высота параболической дуги прыжка по горизонтальной дистанции, м. */
export function jumpArcHeight(dist: number): number {
  return THREE.MathUtils.clamp(Number.isFinite(dist) ? dist * 0.34 : 0, 0.95, 2.1);
}

/** Длительности фаз прыжка (присед → полёт → мягкое приземление), с. */
export function jumpTimings(dist: number, speed = 1): JumpTimings {
  const k = Number.isFinite(speed) ? Math.max(0.1, speed) : 1;
  if (!Number.isFinite(dist)) dist = 0;
  const anticipation = 0.09 / k;
  const flight = THREE.MathUtils.clamp(0.38 + dist * 0.045, 0.42, 0.6) / k;
  const landing = 0.13 / k;
  return { anticipation, flight, landing, total: anticipation + flight + landing };
}

/**
 * Рассчитать позу 3D-прыжка в `out`:
 * 1) присед-толчок (`anticipation`), 2) параболическая дуга `y = lerp(y0, y1, t) + 4·arcH·t·(1 - t)` с наклоном
 * корпуса вперёд (`flight`), 3) мягкое приземление со сквишем (`landing`).
 */
export function sampleJumpPose(
  from: Vec3,
  to: Vec3,
  elapsed: number,
  timings: Pick<JumpTimings, 'anticipation' | 'flight' | 'landing'>,
  arcH: number,
  out: JumpPoseSample,
): JumpPoseSample {
  const t0 = timings.anticipation;
  const t1 = t0 + timings.flight;
  const t2 = t1 + timings.landing;
  if (elapsed < t0 && t0 > 0) {
    const u = Math.max(0, elapsed / t0);
    const s = Math.sin(u * Math.PI * 0.5);
    out.x = from.x;
    out.y = from.y;
    out.z = from.z;
    out.scaleY = 1 - 0.18 * s;
    out.scaleXZ = 1 + 0.1 * s;
    out.pitchX = 0.2 * u;
    out.phase = 'anticipation';
    return out;
  }
  if (elapsed < t1 && timings.flight > 0) {
    const t = THREE.MathUtils.clamp((elapsed - t0) / timings.flight, 0, 1);
    const arc = Math.sin(t * Math.PI);
    out.x = from.x + (to.x - from.x) * t;
    out.z = from.z + (to.z - from.z) * t;
    out.y = from.y + (to.y - from.y) * t + 4 * arcH * t * (1 - t);
    out.scaleY = 1 + 0.1 * arc;
    out.scaleXZ = 1 - 0.045 * arc;
    out.pitchX = 0.28 * arc + 0.12 * (1 - t);
    out.phase = 'flight';
    return out;
  }
  if (elapsed < t2 && timings.landing > 0) {
    const u = THREE.MathUtils.clamp((elapsed - t1) / timings.landing, 0, 1);
    const squash = Math.sin(u * Math.PI) * 0.2;
    out.x = to.x;
    out.y = to.y;
    out.z = to.z;
    out.scaleY = 1 - squash;
    out.scaleXZ = 1 + squash * 0.58;
    out.pitchX = 0.16 * (1 - u);
    out.phase = 'landing';
    return out;
  }
  out.x = to.x;
  out.y = to.y;
  out.z = to.z;
  out.scaleY = 1;
  out.scaleXZ = 1;
  out.pitchX = 0;
  out.phase = 'done';
  return out;
}

export interface CharacterSetDeps {
  session: GameSession;
  parent: THREE.Object3D;
  auras: AuraSet;
  /** Система частиц для вспышек динамического спавна/деспавна (опционально). */
  particles?: ParticleSystem;
  /** Создать вид существа (`undefined` — не вышло: существо без вида). */
  create(c: Creature, state: GameState): CharacterView | undefined;
  /** Асинхронно догрузить модель существа при динамическом спавне, если её ещё нет в кэше. */
  loadModel?(c: Creature): Promise<void>;
  /** Создать 3D-вид зверя для статуса `wildShape` (`'wolf'` или `'direWolf'`). */
  createWildShape?(c: Creature, form: WildShapeForm, state: GameState): CharacterView | undefined;
  /** Асинхронно догрузить модель волка для `wildShape`, если её ещё нет в кэше. */
  loadWildShapeModel?(form: WildShapeForm): Promise<void>;
  /** Идёт ли подача (пока идёт — скрытых до появления не показываем: их покажет она). */
  presenting(): boolean;
  /** Текущий множитель скорости ходов ИИ (`1 | 1.5 | 2`). */
  getNpcSpeed?: () => 1 | 1.5 | 2;
  /** Уведомление об удалении или смене мешей вида (для очистки контуров подсветки). */
  onViewChanged?: (id: EntityId) => void;
  /** Период проверки восстановления в кадре, с (по умолчанию 0,25). */
  revealInterval?: number;
}

export interface CharacterSet {
  get(id: EntityId): CharacterView | undefined;
  readonly size: number;
  /** Плоский список активных существ для обхода без аллокаций. */
  readonly entries: readonly { readonly id: EntityId; readonly view: CharacterView }[];
  /** Динамически синхронизировать 3D-сущности с `state.entities` (спавн призывов, деспавн, `wildShape`). */
  syncEntities(state: GameState, initial?: boolean): boolean;
  /** Привести набор к состоянию; `initial` — без скрытия до появления (старт, `sync`). */
  reconcile(state: GameState, initial: boolean): void;
  /** Показать/скрыть (подача появления/ухода). */
  setVisible(id: EntityId, visible: boolean): void;
  /** Скрыт ли (невидим и не выбирается). */
  hidden(id: EntityId): boolean;
  /** Скрытые до показа своего появления. */
  readonly spawnHidden: ReadonlySet<EntityId>;
  /** Показать скрытых до появления, чьё появление уже не в очереди, если подача не идёт. */
  revealSettledSpawns(): void;
  point(id: EntityId, where: BodyPoint): THREE.Vector3 | null;
  faceToward(id: EntityId, p: Vec3 | THREE.Vector3): void;
  /** Запустить настоящую 3D-анимацию прыжка по параболической дуге (присед → полёт → приземление). */
  playJump(id: EntityId, from: Vec3, to: Vec3, opts?: { speed?: number; onLand?: () => void }): Promise<void>;
  /** Прервать активный прыжок (или все прыжки) с восстановлением масштаба и наклона модели. */
  cancelJump(id?: EntityId): void;
  /** Коллайдеры видимых существ (пикинг). */
  colliders(): ReadonlyMap<EntityId, THREE.Object3D>;
  /** Кадр: живые позы, повороты, локомоция, аниматоры, восстановление скрытых. */
  update(dt: number, state: GameState): void;
  /** Мгновенно поставить по состоянию (`Renderer.sync`). */
  snap(state: GameState): void;
  dispose(): void;
}

type StealthVisual = 'none' | 'hidden' | 'invisible' | 'greaterInvisibility' | 'shadowOfMoil' | 'turnedToStone';

const PASSIVE_AURA_FEATURES = ['auraOfProtection', 'auraOfDevotion', 'auraOfWarding', 'auraOfAlacrity'] as const;

interface SavedMeshMat {
  orig: THREE.Material | THREE.Material[];
  clone: THREE.Material | THREE.Material[];
  castShadow: boolean;
}

interface SavedOriginalView {
  key: string;
  def: CharacterDef;
  model: THREE.Object3D;
  animator: CharacterAnimator;
  equipment: EquipmentRig | null;
  collider: THREE.Object3D;
  meshes: THREE.Mesh[];
  height: number;
  baseScale: THREE.Vector3;
  basePosY: number;
  dispose: () => void;
}

interface Entry {
  id: EntityId;
  templateId?: string;
  view: CharacterView;
  stealth: StealthVisual;
  baseScale: THREE.Vector3;
  basePosY: number;
  stealthSaved: Map<THREE.Mesh, SavedMeshMat> | null;
  stealthCache: Map<StealthVisual, Map<THREE.Material, THREE.Material>>;
  proneRoll: number;
  caster: {
    pos: THREE.Vector3;
    facing: number;
    life: Creature['life']['state'];
    pose: string;
    stealth: StealthVisual;
    absent: boolean;
    visible: boolean;
  };
  /** Исходный гуманоидный вид, скрытый на время действия `wildShape` / `polymorph`. */
  originalView: SavedOriginalView | null;
  /** Активный 3D-вид зверя во время `wildShape` / `polymorph`. */
  wildShapeView: CharacterView | null;
  /** Текущая активная форма зверя (`null` — гуманоид). */
  wildShapeForm: WildShapeForm | null;
  /** Идёт ли асинхронная догрузка модели зверя для этого слота. */
  wildShapeLoading: WildShapeForm | null;
  /** Прогресс исчезновения при статусе `banished` (0 — на поле, 1 — изгнан). */
  banishProgress: number;
  /** Активные пассивные ауры фич (Паладин: auraOfProtection / Devotion / Warding / Alacrity). */
  activeFeatureAuras: Set<string>;
}

function isWildShapeForm(name: unknown): name is WildShapeForm {
  return typeof name === 'string' && Object.hasOwn(WILD_SHAPE_DEFS, name);
}

/** Определить активную 3D-форму `polymorph` или `wildShape` для живого существа (`null` — исходный облик). */
export function wildShapeFormOf(c: Creature): WildShapeForm | null {
  if (c.life.state !== 'alive') return null;
  let polyForm: WildShapeForm | null = null;
  let wildForm: WildShapeForm | null = null;
  let incapacitated = false;
  for (const s of c.statuses) {
    if (s.statusId === 'incapacitated') incapacitated = true;
    if (s.statusId === 'polymorph') {
      const form = (s as { params?: { form?: string } }).params?.form;
      polyForm = isWildShapeForm(form) ? form : 'sheep';
    } else if (s.statusId === 'wildShape') {
      const form = (s as { params?: { form?: string } }).params?.form;
      wildForm = isWildShapeForm(form) ? form : 'wolf';
    }
  }
  if (polyForm) return polyForm;
  if (incapacitated) return null;
  return wildForm;
}

function isBanishedCreature(state: GameState, c: Creature): boolean {
  return c.life.state !== 'dead' && absentFromMap(state, c);
}

interface JumpMotion {
  from: Vec3;
  to: Vec3;
  facing: number;
  arcH: number;
  timings: JumpTimings;
  speed: number;
  elapsed: number;
  baseScale: THREE.Vector3;
  airborneFired: boolean;
  landedFired: boolean;
  onLand?: (() => void) | undefined;
  resolve: () => void;
}

export function stealthVisualOf(c: Creature, content: ContentBundle, state: GameState): StealthVisual {
  if (c.life.state === 'dead' || !c.statuses.length) return 'none';
  const active = activeStatusIds(c, content, state);
  if (active.has('turnedToStone') || active.has('petrified')) return 'turnedToStone';
  let hidden = false;
  let invisible = false;
  let shadowMoil = false;
  for (const s of c.statuses) {
    if (!active.has(s.statusId)) continue;
    if (s.statusId === 'greaterInvisibility') return 'greaterInvisibility';
    if (s.statusId === 'hidden') hidden = true;
    else if (isStealthStatus(s.statusId)) invisible = true;
    else if (s.statusId === 'shadowOfMoil') shadowMoil = true;
  }
  if (invisible) return 'invisible';
  if (hidden) return 'hidden';
  if (shadowMoil) return 'shadowOfMoil';
  return 'none';
}

const STEALTH_HIDDEN_TINT = new THREE.Color('#3a4668');
const STEALTH_INVISIBLE_TINT = new THREE.Color('#9cb8e8');
const STEALTH_GREATER_INVIS_TINT = new THREE.Color('#b6f2ff');
const STEALTH_SHADOW_MOIL_TINT = new THREE.Color('#1c0b2e');
const STEALTH_STONE_TINT = new THREE.Color('#7b7772');

function cloneStealthMaterial(mat: THREE.Material, mode: Exclude<StealthVisual, 'none'>): THREE.Material {
  const c = cloneSurface(mat);
  const isGhost = mode === 'invisible' || mode === 'greaterInvisibility';
  const isShadow = mode === 'shadowOfMoil';
  const isStone = mode === 'turnedToStone';
  if (!isShadow && !isStone) {
    c.transparent = true;
    c.opacity = mode === 'greaterInvisibility' ? 0.28 : mode === 'invisible' ? 0.32 : 0.54;
    c.depthWrite = !isGhost;
  }
  const tinted = c as THREE.Material & {
    color?: THREE.Color;
    emissive?: THREE.Color;
    emissiveIntensity?: number;
    roughness?: number;
    metalness?: number;
  };
  if (tinted.color?.isColor) {
    const tint = isStone
      ? STEALTH_STONE_TINT
      : mode === 'greaterInvisibility'
        ? STEALTH_GREATER_INVIS_TINT
        : mode === 'invisible'
          ? STEALTH_INVISIBLE_TINT
          : isShadow
            ? STEALTH_SHADOW_MOIL_TINT
            : STEALTH_HIDDEN_TINT;
    const strength = isStone
      ? 0.85
      : mode === 'greaterInvisibility'
        ? 0.44
        : mode === 'invisible'
          ? 0.32
          : isShadow
            ? 0.62
            : 0.38;
    tinted.color.lerp(tint, strength);
  }
  if (isShadow && tinted.emissive?.isColor) {
    tinted.emissive.set('#2c0c48');
    tinted.emissiveIntensity = Math.max(tinted.emissiveIntensity ?? 0, 0.55);
  }
  if (isStone) {
    if (typeof tinted.roughness === 'number') tinted.roughness = 0.94;
    if (typeof tinted.metalness === 'number') tinted.metalness = 0.02;
    if (tinted.emissive?.isColor) tinted.emissiveIntensity = 0;
  }
  return c;
}

// One clone per original and mode *per actor*: limbs may share it, but a
// shimmer, recolor or shape change must never affect another actor.
function releaseStealthCache(entry: Entry) {
  clearStealthVisual(entry);
  for (const materials of entry.stealthCache.values()) for (const clone of materials.values()) clone.dispose();
  entry.stealthCache.clear();
}

function clearStealthVisual(entry: Entry, restorePose = true) {
  if (entry.stealthSaved) {
    for (const [mesh, saved] of entry.stealthSaved) {
      mesh.material = saved.orig;
      mesh.castShadow = saved.castShadow;
    }
    entry.stealthSaved.clear();
    entry.stealthSaved = null;
  }
  entry.stealth = 'none';
  if (restorePose && entry.view.model) {
    entry.view.model.scale.copy(entry.baseScale);
    entry.view.model.position.y = entry.basePosY;
  }
}

function applyStealthVisual(entry: Entry, mode: StealthVisual, jumping: boolean, clock = 0) {
  if (mode !== entry.stealth) {
    clearStealthVisual(entry, !jumping);
    setSkinBatch(entry.view.model, mode === 'none' || mode === 'shadowOfMoil' || mode === 'turnedToStone');
    if (mode !== 'none') {
      const saved = new Map<THREE.Mesh, SavedMeshMat>();
      const cache = entry.stealthCache.get(mode) ?? new Map<THREE.Material, THREE.Material>();
      entry.stealthCache.set(mode, cache);
      const tint = (mat: THREE.Material) => {
        let copy = cache.get(mat);
        if (!copy) {
          copy = cloneStealthMaterial(mat, mode);
          cache.set(mat, copy);
        }
        return copy;
      };
      for (const mesh of entry.view.meshes) {
        const orig = mesh.material;
        const clone = Array.isArray(orig) ? orig.map(tint) : tint(orig);
        saved.set(mesh, { orig, clone, castShadow: mesh.castShadow });
        mesh.material = clone;
        if (mode === 'invisible' || mode === 'greaterInvisibility') mesh.castShadow = false;
      }
      entry.stealthSaved = saved;
      entry.stealth = mode;
    }
  }
  if (mode === 'greaterInvisibility' && entry.stealthSaved) {
    const shimmer = 0.25 + 0.08 * Math.sin(clock * 4.5);
    for (const saved of entry.stealthSaved.values()) {
      if (Array.isArray(saved.clone)) {
        for (const m of saved.clone) m.opacity = shimmer;
      } else {
        saved.clone.opacity = shimmer;
      }
    }
  }
  if (!jumping && entry.view.model) {
    if (mode === 'hidden') {
      entry.view.model.scale.set(entry.baseScale.x * 1.03, entry.baseScale.y * 0.88, entry.baseScale.z * 1.03);
      entry.view.model.position.y = entry.basePosY - 0.04;
    } else {
      entry.view.model.scale.copy(entry.baseScale);
      entry.view.model.position.y = entry.basePosY;
    }
  }
}

function restingPose(c: Creature) {
  if (c.life.state === 'dead') return 'dead';
  if (c.life.state === 'downed' || c.life.state === 'stable' || c.statuses.some((s) => s.statusId === 'prone'))
    return 'downed';
  return 'idle';
}

/** Roll about the middle of the body, not the feet. The breathing clip
 * remains at its authored scale; only the model moves, never the pick root. */
function pronePose(entry: Entry, prone: boolean, dt?: number) {
  const { model, def, height } = entry.view;
  if (!model || (def?.rig !== 'wolf' && def?.rig !== 'skeleton')) return;
  const wolf = def.rig === 'wolf';
  const goal = prone ? (wolf ? 1.21 : 1.28) : 0;
  const previous = entry.proneRoll;
  if (!goal && !previous) return;
  let angle = dt === undefined ? goal : THREE.MathUtils.damp(previous, goal, 12, dt);
  if (Math.abs(angle - goal) < 0.001) angle = goal;
  entry.proneRoll = angle;
  model.rotation.z = angle;
  const reach = height * (wolf ? 0.48 : 0.44);
  model.position.x += reach * (Math.sin(angle) - Math.sin(previous));
  model.position.y += height * (wolf ? 0.205 : 0.145) * Math.sin(angle);
}

export function createCharacterSet(deps: CharacterSetDeps): CharacterSet {
  const { session } = deps;
  const byId = new Map<EntityId, Entry>();
  /** Плоский список для кадра (без итераторов Map). */
  const list: Entry[] = [];
  const pickRoots = new Map<EntityId, THREE.Object3D>();
  let picksDirty = false;
  const faceOverride = new Map<EntityId, number>();
  const grantedFeatures = new WeakMap<Creature['classes'], string[]>();
  function syncStealth(entry: Entry, c: Creature, state: GameState) {
    const previous = entry.stealth;
    applyStealthVisual(entry, stealthVisualOf(c, session.content, state), false, visualClock);
    // Transparent stealth swaps the batch for individual parts. Refresh active outline layers too.
    if (previous !== entry.stealth) deps.onViewChanged?.(entry.id);
  }
  function syncFeatureAuras(c: Creature, view: CharacterView, activeSet: Set<string>) {
    const alive =
      c.life.state === 'alive' &&
      !c.statuses.some((s) => s.statusId === 'incapacitated' || s.statusId === 'banished' || s.statusId === 'maze');
    // Only the class grants are derived; direct features can change independently.
    let grants = grantedFeatures.get(c.classes);
    if (alive && !grants) {
      grants = featuresOf({ ...c, features: [] }, session.content);
      grantedFeatures.set(c.classes, grants);
    }
    for (const feat of PASSIVE_AURA_FEATURES) {
      const want = alive && (c.features.includes(feat) || !!grants?.includes(feat));
      if (want === activeSet.has(feat)) continue;
      const key = `${c.id}:feat:${feat}`;
      if (want) {
        activeSet.add(feat);
        deps.auras.add(key, feat, view.root, view.height);
      } else {
        activeSet.delete(feat);
        deps.auras.remove(key);
      }
    }
  }

  function restoreAuras(c: Creature, view: CharacterView, activeFeatureAuras?: Set<string>) {
    deps.auras.removeAll(`${c.id}:`);
    activeFeatureAuras?.clear();
    if (c.life.state === 'dead') return;
    for (const s of c.statuses) deps.auras.add(`${c.id}:${s.id}`, s.statusId, view.root, view.height);
    if (c.concentration) deps.auras.add(`${c.id}:conc`, 'concentration', view.root, view.height);
    if (activeFeatureAuras) syncFeatureAuras(c, view, activeFeatureAuras);
  }
  const activeJumps = new Map<EntityId, JumpMotion>();
  // Long live tracks can outlast the procedural arc. Don't rewind the model (and camera) after landing.
  const landed = new Set<EntityId>();
  const jumpSample: JumpPoseSample = { x: 0, y: 0, z: 0, scaleY: 1, scaleXZ: 1, pitchX: 0, phase: 'done' };
  const hiddenIds = new Set<EntityId>();
  const banishedHidden = new Set<EntityId>();
  const spawnHidden = new Set<EntityId>();
  const loadingIds = new Set<EntityId>();
  const skippedIds = new Set<EntityId>();
  const interval = deps.revealInterval ?? 0.25;
  let revealClock = 0;
  let visualClock = 0;
  let disposed = false;

  function finishJump(id: EntityId, entry?: Entry) {
    const jm = activeJumps.get(id);
    if (!jm) return;
    activeJumps.delete(id);
    const view = entry?.view ?? byId.get(id)?.view;
    if (view?.model) {
      view.model.scale.copy(jm.baseScale);
      view.model.rotation.x = 0;
    }
    jm.resolve();
  }

  /** Есть ли в непоказанной очереди появление этого существа. */
  const spawnPending = (id: EntityId) =>
    session.presentation.queued().some((e) => {
      const sc = spawnChangeOf(e);
      return sc?.id === id && sc.op === 'spawn';
    });

  function applyWildShapeView(
    entry: Entry,
    wolfView: CharacterView,
    form: WildShapeForm,
    c: Creature,
    state: GameState,
  ) {
    releaseStealthCache(entry);
    pronePose(entry, false);
    setSkinBatch(entry.view.model, true);
    const root = entry.view.root;
    if (!entry.originalView) {
      entry.originalView = {
        key: entry.view.key,
        def: entry.view.def,
        model: entry.view.model,
        animator: entry.view.animator,
        equipment: entry.view.equipment,
        collider: entry.view.collider,
        meshes: entry.view.meshes,
        height: entry.view.height,
        baseScale: entry.baseScale.clone(),
        basePosY: entry.basePosY,
        dispose: entry.view.dispose,
      };
      if (entry.view.model) entry.view.model.visible = false;
      if (entry.view.collider && entry.view.collider !== root) {
        root.remove(entry.view.collider);
      }
    } else if (entry.wildShapeView) {
      const prev = entry.wildShapeView;
      if (prev.model) root.remove(prev.model);
      if (prev.collider && prev.collider !== root) root.remove(prev.collider);
      prev.dispose();
    }

    if (wolfView.model) {
      wolfView.model.visible = true;
      root.add(wolfView.model);
    }
    if (wolfView.collider && wolfView.collider !== wolfView.root && wolfView.collider !== root) {
      wolfView.collider.visible = true;
      root.add(wolfView.collider);
    }

    entry.view.key = wolfView.key;
    entry.view.def = wolfView.def;
    entry.view.model = wolfView.model;
    entry.view.animator = wolfView.animator;
    entry.view.equipment = null;
    entry.view.collider = wolfView.collider;
    entry.view.meshes = wolfView.meshes;
    entry.view.height = wolfView.height;
    entry.baseScale.copy(wolfView.model ? wolfView.model.scale : new THREE.Vector3(1, 1, 1));
    entry.basePosY = wolfView.model ? wolfView.model.position.y : 0;
    entry.wildShapeView = wolfView;
    entry.wildShapeForm = form;
    entry.wildShapeLoading = null;

    wolfView.animator.setBase(restingPose(c), { instant: true, prone: c.life.state === 'alive' });
    restoreAuras(c, entry.view, entry.activeFeatureAuras);
    wolfView.animator.update(0);
    applyStealthVisual(entry, stealthVisualOf(c, session.content, state), activeJumps.has(entry.id), visualClock);
    deps.onViewChanged?.(entry.id);
  }

  function revertWildShape(entry: Entry, c: Creature, state: GameState) {
    entry.wildShapeLoading = null;
    const orig = entry.originalView;
    if (!orig) {
      entry.wildShapeForm = null;
      return;
    }
    releaseStealthCache(entry);
    pronePose(entry, false);
    const root = entry.view.root;
    if (entry.wildShapeView) {
      const prev = entry.wildShapeView;
      if (prev.model) root.remove(prev.model);
      if (prev.collider && prev.collider !== root) root.remove(prev.collider);
      prev.dispose();
      entry.wildShapeView = null;
    }
    if (orig.model) {
      orig.model.visible = true;
      if (orig.model.parent !== root) root.add(orig.model);
    }
    if (orig.collider && orig.collider !== root && orig.collider.parent !== root) {
      orig.collider.visible = true;
      root.add(orig.collider);
    }
    entry.view.key = orig.key;
    entry.view.def = orig.def;
    entry.view.model = orig.model;
    entry.view.animator = orig.animator;
    entry.view.equipment = orig.equipment;
    entry.view.collider = orig.collider;
    entry.view.meshes = orig.meshes;
    entry.view.height = orig.height;
    entry.baseScale.copy(orig.baseScale);
    entry.basePosY = orig.basePosY;
    entry.originalView = null;
    entry.wildShapeForm = null;

    orig.equipment?.apply(c, state);
    orig.animator.setBase(restingPose(c), { instant: true, prone: c.life.state === 'alive' });
    restoreAuras(c, entry.view, entry.activeFeatureAuras);
    orig.animator.update(0);
    applyStealthVisual(entry, stealthVisualOf(c, session.content, state), activeJumps.has(entry.id), visualClock);
    deps.onViewChanged?.(entry.id);
  }

  function syncWildShape(entry: Entry, c: Creature, state: GameState) {
    const wantForm = wildShapeFormOf(c);
    if (wantForm === entry.wildShapeForm) return;
    if (!wantForm) {
      revertWildShape(entry, c, state);
      return;
    }
    if (!deps.createWildShape) return;
    if (entry.wildShapeLoading === wantForm) return;
    let wolfView: CharacterView | undefined;
    try {
      wolfView = deps.createWildShape(c, wantForm, state);
    } catch (err) {
      console.warn('scene3d.wildShape', c.id, err);
    }
    if (wolfView) {
      applyWildShapeView(entry, wolfView, wantForm, c, state);
      return;
    }
    if (!deps.loadWildShapeModel) return;
    entry.wildShapeLoading = wantForm;
    deps
      .loadWildShapeModel(wantForm)
      .then(() => {
        if (disposed || byId.get(entry.id) !== entry || entry.wildShapeLoading !== wantForm) return;
        entry.wildShapeLoading = null;
        const latestState = session.getState();
        const latestC = latestState.entities[entry.id];
        if (!latestC || wildShapeFormOf(latestC) !== wantForm) return;
        const loaded = deps.createWildShape?.(latestC, wantForm, latestState);
        if (loaded) applyWildShapeView(entry, loaded, wantForm, latestC, latestState);
      })
      .catch((err) => {
        if (entry.wildShapeLoading === wantForm) entry.wildShapeLoading = null;
        if (!disposed) console.warn('scene3d.wildShapeLoad', c.id, err);
      });
  }

  function summonImpactType(c: Pick<Creature, 'modelKey'> & { templateId?: string }, key: string): string {
    if (key === 'spiritual-weapon' || key === 'summon:arcaneArchon') return 'radiant';
    if (key.startsWith('summon:fiendishSpirit:yugoloth')) return 'poison';
    if (
      key.startsWith('summon:fiendishSpirit') ||
      key === 'summon:hornedAbyssalFiend' ||
      key === 'summon:titanIronGolem'
    )
      return 'fire';
    if (key === 'summon:archmageOfEclipse') return 'psychic';
    if (key === 'summon:stormTempestGiant') return 'lightning';
    if (key === 'summon:vampireDreadLord') return 'necrotic';
    if (key === 'summon:starspawnBeholder') return 'psychic';
    if (key === 'summon:adultCrimsonDragon') return 'fire';
    const epic = wave2dBossIdOf(c);
    if (epic === 'solarSeraph') return 'radiant';
    if (epic === 'abyssalBalorOverlord') return 'fire';
    if (epic === 'dreadLichSovereign' || epic === 'imperialEclipseEmperor') return 'necrotic';
    const w2c = wave2cBossIdOf(c);
    if (w2c === 'stormTempestGiant') return 'lightning';
    if (w2c === 'vampireDreadLord') return 'necrotic';
    if (w2c === 'starspawnBeholder') return 'psychic';
    if (w2c === 'adultCrimsonDragon') return 'fire';
    const bid = proceduralBossIdOf(c);
    if (bid === 'arcaneArchon') return 'radiant';
    if (bid === 'hornedAbyssalFiend' || bid === 'titanIronGolem') return 'fire';
    if (bid === 'archmageOfEclipse') return 'psychic';
    if (proceduralFiendIdOf(c) === 'fiendishSpiritYugoloth') return 'poison';
    if (proceduralFiendIdOf(c)) return 'fire';
    const sid = proceduralSummonIdOf(c);
    switch (sid) {
      case 'celestialSpirit':
      case 'guardianOfFaith':
        return 'radiant';
      case 'zombie':
        return 'necrotic';
      case 'illusoryDouble':
        return 'psychic';
      case 'faithfulHound':
      case 'feySpirit':
      case 'phantasmalFey':
        return 'cold';
      case 'giantInsect':
      case 'bestialSpirit':
      case 'primalBeastLand':
      case 'primalBeastLandTrained':
        return 'poison';
      case 'aberrantSpirit':
      case 'phantasmalBeast':
        return 'psychic';
      case 'elementalSpirit':
      case 'pactFamiliar':
      case 'pactFamiliarInvested':
        return 'fire';
      case 'undeadSpirit':
        return 'necrotic';
      default:
        return 'force';
    }
  }

  function applyBanishVisual(entry: Entry, banished: boolean, dt: number, instant = false, speed = 1) {
    const target = banished ? 1 : 0;
    if (instant) {
      entry.banishProgress = target;
    } else if (entry.banishProgress !== target) {
      const rate = 3.2 * Math.max(0.1, speed);
      if (target > entry.banishProgress) entry.banishProgress = Math.min(1, entry.banishProgress + dt * rate);
      else entry.banishProgress = Math.max(0, entry.banishProgress - dt * rate);
    }
    const p = entry.banishProgress;
    if (p >= 0.98) {
      if (!banishedHidden.has(entry.id)) picksDirty = true;
      banishedHidden.add(entry.id);
      entry.view.root.visible = false;
      if (entry.view.model) entry.view.model.scale.setScalar(0.001);
      return;
    }
    if (banishedHidden.delete(entry.id)) picksDirty = true;
    if (!hiddenIds.has(entry.id)) entry.view.root.visible = true;
    if (p > 1e-4 && entry.view.model) {
      const s = Math.max(0.001, 1 - p * p);
      entry.view.model.scale.multiplyScalar(s);
      entry.view.model.position.y += p * 0.45;
      entry.view.model.rotation.y = p * Math.PI * 3;
    } else if (entry.view.model && !banished && entry.view.model.rotation.y !== 0 && !entry.view.animator.busy) {
      entry.view.model.rotation.y = 0;
    }
  }

  function emitSpawnBurst(c: Creature, view: CharacterView) {
    if (!deps.particles) return;
    const tempo = safeNpcSpeed(deps.getNpcSpeed?.());
    const feet = new THREE.Vector3(c.pos.x, c.pos.y, c.pos.z);
    dustRing(deps.particles, feet, 0.65, 28);
    const chest = new THREE.Vector3(c.pos.x, c.pos.y + view.height * 0.55, c.pos.z);
    impactBurst(deps.particles, chest, summonImpactType(c, view.key), undefined, false, tempo);
  }

  function add(c: Creature, state: GameState, initial: boolean): boolean {
    let view: CharacterView | undefined;
    try {
      view = deps.create(c, state);
    } catch (err) {
      console.warn('scene3d.character', c.id, err);
      return false;
    }
    if (!view) return false;
    skippedIds.delete(c.id);
    view.root.position.set(c.pos.x, c.pos.y, c.pos.z);
    view.root.rotation.y = c.facing;
    view.animator.setBase(restingPose(c), { instant: true, prone: c.life.state === 'alive' });
    const activeFeatureAuras = new Set<string>();
    restoreAuras(c, view, activeFeatureAuras);
    if (!initial && spawnPending(c.id)) {
      view.root.visible = false;
      hiddenIds.add(c.id);
      spawnHidden.add(c.id);
    }
    view.animator.update(0);
    deps.parent.add(view.root);
    const banished = isBanishedCreature(state, c);
    const tplId = (c as Creature & { templateId?: string }).templateId;
    const entry: Entry = {
      id: c.id,
      ...(tplId ? { templateId: tplId } : {}),
      view,
      stealth: 'none',
      baseScale: view.model ? view.model.scale.clone() : new THREE.Vector3(1, 1, 1),
      basePosY: view.model ? view.model.position.y : 0,
      stealthSaved: null,
      stealthCache: new Map(),
      proneRoll: 0,
      caster: {
        pos: new THREE.Vector3().copy(c.pos),
        facing: c.facing,
        life: c.life.state,
        pose: restingPose(c),
        stealth: stealthVisualOf(c, session.content, state),
        absent: banished,
        visible: view.root.visible,
      },
      originalView: null,
      wildShapeView: null,
      wildShapeForm: null,
      wildShapeLoading: null,
      banishProgress: banished ? 1 : 0,
      activeFeatureAuras,
    };
    byId.set(c.id, entry);
    list.push(entry);
    picksDirty = true;
    syncWildShape(entry, c, state);
    applyStealthVisual(entry, stealthVisualOf(c, session.content, state), false, visualClock);
    pronePose(entry, c.life.state === 'alive' && restingPose(c) === 'downed');
    if (banished) applyBanishVisual(entry, true, 0, true);
    entry.caster.visible = view.root.visible;
    if (!initial && view.root.visible) {
      emitSpawnBurst(c, entry.view);
      entry.view.animator.play?.('spawn', { timeScale: safeNpcSpeed(deps.getNpcSpeed?.()) });
    }
    return true;
  }

  function remove(id: EntityId, withFx = false) {
    const entry = byId.get(id);
    finishJump(id, entry);
    landed.delete(id);
    spawnHidden.delete(id);
    hiddenIds.delete(id);
    banishedHidden.delete(id);
    faceOverride.delete(id);
    loadingIds.delete(id);
    skippedIds.delete(id);
    if (!entry) return;
    releaseStealthCache(entry);
    entry.wildShapeLoading = null;
    entry.activeFeatureAuras.clear();
    if (withFx && deps.particles && entry.view.root.visible) {
      const feet = entry.view.root.position.clone();
      dustRing(deps.particles, feet, 0.5, 20);
      if (entry.view.key === 'spiritual-weapon' || entry.view.key.startsWith('summon:')) {
        const type = summonImpactType(
          { modelKey: '', ...(entry.templateId ? { templateId: entry.templateId } : {}) },
          entry.view.key,
        );
        const tempo = safeNpcSpeed(deps.getNpcSpeed?.());
        impactBurst(
          deps.particles,
          feet.clone().add(new THREE.Vector3(0, entry.view.height * 0.55, 0)),
          type,
          undefined,
          false,
          tempo,
        );
      }
    }
    deps.auras.removeAll(`${id}:`);
    deps.parent.remove(entry.view.root);
    if (entry.wildShapeView) {
      if (entry.wildShapeView.model) entry.view.root.remove(entry.wildShapeView.model);
      if (entry.wildShapeView.collider && entry.wildShapeView.collider !== entry.view.root) {
        entry.view.root.remove(entry.wildShapeView.collider);
      }
      entry.wildShapeView.dispose();
      entry.wildShapeView = null;
    }
    if (entry.originalView) {
      entry.originalView.dispose();
      entry.originalView = null;
    } else {
      entry.view.dispose();
    }
    byId.delete(id);
    pickRoots.delete(id);
    const i = list.indexOf(entry);
    if (i >= 0) list.splice(i, 1);
    deps.onViewChanged?.(id);
  }

  function syncEntities(state: GameState, initial = false): boolean {
    if (disposed) return false;
    let dirty = false;
    for (const c of Object.values(state.entities)) {
      const e = byId.get(c.id);
      if (e) {
        const form = e.wildShapeForm;
        syncWildShape(e, c, state);
        if (!e.wildShapeForm && e.view.equipment?.apply(c, state)) {
          releaseStealthCache(e);
          dirty = true;
        }
        // Compare publications, not the interpolated live root: an unrelated
        // log/HP update during movement must not invalidate the shadow atlas.
        const last = e.caster;
        const pose = restingPose(c),
          stealth = stealthVisualOf(c, session.content, state),
          absent = isBanishedCreature(state, c);
        if (
          form !== e.wildShapeForm ||
          last.life !== c.life.state ||
          last.pose !== pose ||
          last.stealth !== stealth ||
          last.absent !== absent ||
          last.visible !== e.view.root.visible ||
          last.facing !== c.facing ||
          !last.pos.equals(c.pos)
        ) {
          last.life = c.life.state;
          last.pose = pose;
          last.stealth = stealth;
          last.absent = absent;
          last.visible = e.view.root.visible;
          last.facing = c.facing;
          last.pos.copy(c.pos);
          dirty = true;
        }
        continue;
      }
      if (loadingIds.has(c.id)) continue;
      if (!initial && skippedIds.has(c.id)) continue;
      if (add(c, state, initial)) {
        dirty = true;
        continue;
      }
      if (deps.loadModel) {
        loadingIds.add(c.id);
        deps
          .loadModel(c)
          .then(() => {
            if (disposed || byId.has(c.id)) return;
            const latestState = session.getState();
            const latestC = latestState.entities[c.id];
            if (!latestC) return;
            if (!add(latestC, latestState, initial)) skippedIds.add(c.id);
            else deps.onViewChanged?.(c.id);
          })
          .catch((err) => {
            skippedIds.add(c.id);
            if (!disposed) console.warn('scene3d.characterLoad', c.id, err);
          })
          .finally(() => {
            loadingIds.delete(c.id);
          });
      } else {
        skippedIds.add(c.id);
      }
    }
    for (let i = list.length - 1; i >= 0; i--) {
      const id = (list[i] as Entry).id;
      if (!state.entities[id]) {
        remove(id, !initial);
        dirty = true;
      }
    }
    for (const id of [...skippedIds]) {
      if (!state.entities[id]) skippedIds.delete(id);
    }
    return dirty;
  }

  const set: CharacterSet = {
    get: (id) => byId.get(id)?.view,
    get size() {
      return list.length;
    },
    entries: list,
    spawnHidden,
    syncEntities,
    reconcile(state, initial) {
      syncEntities(state, initial);
    },
    setVisible(id, visible) {
      picksDirty = true;
      const e = byId.get(id);
      spawnHidden.delete(id);
      if (visible) hiddenIds.delete(id);
      else hiddenIds.add(id);
      if (e) e.view.root.visible = visible && !banishedHidden.has(id);
    },
    hidden: (id) => hiddenIds.has(id) || banishedHidden.has(id),
    revealSettledSpawns() {
      if (!spawnHidden.size || deps.presenting()) return;
      for (const id of [...spawnHidden]) if (!spawnPending(id)) set.setVisible(id, true);
    },
    point(id, where) {
      const e = byId.get(id);
      if (!e) {
        const c = session.getState().entities[id];
        if (!c) return null;
        return new THREE.Vector3(c.pos.x, c.pos.y + (where === 'feet' ? 0 : 1.1), c.pos.z);
      }
      const v = e.view;
      const p = v.root.getWorldPosition(new THREE.Vector3());
      if (where === 'feet') return p;
      if (where === 'head') return p.set(p.x, p.y + v.height * 0.95, p.z);
      p.y += v.height * 0.55;
      if (where === 'chest') return p;
      const yaw = v.root.rotation.y;
      const def = e.view.def;
      const handReach = Math.max(0.42, Math.min(1.4, (def?.radius ?? 0.38) * 1.08));
      return p.set(p.x + Math.sin(yaw) * handReach, p.y + 0.15, p.z + Math.cos(yaw) * handReach);
    },
    faceToward(id, p) {
      const e = byId.get(id);
      if (!e) return;
      const dx = p.x - e.view.root.position.x;
      const dz = p.z - e.view.root.position.z;
      if (Math.hypot(dx, dz) > 1e-3) faceOverride.set(id, Math.atan2(dx, dz));
    },
    playJump(id, from, to, opts = {}) {
      const e = byId.get(id);
      if (!e || !Number.isFinite(from.x + from.y + from.z + to.x + to.y + to.z)) return Promise.resolve();
      finishJump(id, e);
      landed.delete(id);
      const dx = to.x - from.x;
      const dz = to.z - from.z;
      const dist = Math.hypot(dx, dz);
      const facing = dist > 1e-4 ? Math.atan2(dx, dz) : e.view.root.rotation.y;
      const speed = opts.speed && Number.isFinite(opts.speed) && opts.speed > 0 ? opts.speed : 1;
      const timings = jumpTimings(dist, speed);
      const arcH = jumpArcHeight(dist);
      const baseScale = e.baseScale.clone();
      e.view.root.position.set(from.x, from.y, from.z);
      faceOverride.set(id, facing);
      return new Promise<void>((resolve) => {
        activeJumps.set(id, {
          from: { x: from.x, y: from.y, z: from.z },
          to: { x: to.x, y: to.y, z: to.z },
          facing,
          arcH,
          timings,
          speed,
          elapsed: 0,
          baseScale,
          airborneFired: false,
          landedFired: false,
          onLand: opts.onLand,
          resolve,
        });
      });
    },
    cancelJump(id) {
      if (id !== undefined) {
        finishJump(id);
        landed.delete(id);
        return;
      }
      landed.clear();
      for (const k of [...activeJumps.keys()]) finishJump(k);
    },
    colliders() {
      if (picksDirty) {
        pickRoots.clear();
        for (const e of list) if (!hiddenIds.has(e.id) && !banishedHidden.has(e.id)) pickRoots.set(e.id, e.view.root);
        picksDirty = false;
      }
      return pickRoots;
    },
    update(dt, state) {
      if (!Number.isFinite(dt) || dt < 0) return;
      visualClock += dt;
      // Динамический спавн/деспавн новых призывов, если state.entities обновился до подписки или в тестах.
      let needsSync = false;
      for (const id in state.entities) {
        if (!byId.has(id) && !loadingIds.has(id) && !skippedIds.has(id)) {
          needsSync = true;
          break;
        }
      }
      if (!needsSync) {
        for (let i = 0; i < list.length; i++) {
          if (!state.entities[(list[i] as Entry).id]) {
            needsSync = true;
            break;
          }
        }
      }
      if (needsSync) syncEntities(state, false);

      const live = session.live;
      const npcSpeed = safeNpcSpeed(deps.getNpcSpeed?.());
      for (let i = 0; i < list.length; i++) {
        const entry = list[i] as Entry;
        const { id } = entry;
        const c = state.entities[id];
        if (c) syncWildShape(entry, c, state);
        const v = entry.view;
        const aiMult = npcSpeed;
        const jm = activeJumps.get(id);
        if (jm) {
          jm.elapsed += dt;
          const s = sampleJumpPose(jm.from, jm.to, jm.elapsed, jm.timings, jm.arcH, jumpSample);
          v.root.position.set(s.x, s.y, s.z);
          let d = jm.facing - v.root.rotation.y;
          d = Math.atan2(Math.sin(d), Math.cos(d));
          v.root.rotation.y += d * Math.min(1, dt * aiMult * 18);
          if (v.model) {
            v.model.scale.set(jm.baseScale.x * s.scaleXZ, jm.baseScale.y * s.scaleY, jm.baseScale.z * s.scaleXZ);
            v.model.rotation.x = s.pitchX;
          }
          if (!jm.airborneFired && s.phase === 'flight') {
            jm.airborneFired = true;
            v.animator.play('jump', { timeScale: jm.speed });
          }
          if (!jm.landedFired && (s.phase === 'landing' || s.phase === 'done')) {
            jm.landedFired = true;
            jm.onLand?.();
          }
          if (s.phase === 'done') {
            landed.add(id);
            finishJump(id, entry);
          }
          if (c) applyBanishVisual(entry, isBanishedCreature(state, c), dt, false, aiMult);
          v.animator.update(dt);
          continue;
        }
        let pose = live.get(id);
        if (landed.has(id)) {
          if (pose?.kind === 'jump' && pose.moving) pose = undefined;
          else landed.delete(id);
        }
        if (pose) {
          v.root.position.set(pose.pos.x, pose.pos.y, pose.pos.z);
          let goal = pose.facing;
          if (pose.moving) faceOverride.delete(id);
          else goal = faceOverride.get(id) ?? pose.facing;
          let d = goal - v.root.rotation.y;
          d = Math.atan2(Math.sin(d), Math.cos(d));
          v.root.rotation.y += d * Math.min(1, dt * (pose.moving ? aiMult : 1) * 12);
        }
        // Поза восстанавливается и без live-записи (например, после пропуска подачи).
        if (c) {
          syncFeatureAuras(c, v, entry.activeFeatureAuras);
          syncStealth(entry, c, state);
          const base = restingPose(c);
          pronePose(entry, base === 'downed' && c.life.state === 'alive', dt);
          applyBanishVisual(entry, isBanishedCreature(state, c), dt, false, aiMult);
          if (base === 'idle') {
            v.animator.setBase(pose?.moving ? (pose.kind === 'walk' ? 'walk' : 'run') : 'idle');
            if (pose?.moving) v.animator.setLocomotionScale(live.speed / 4.2);
          } else if (c.life.state === 'alive' || (!deps.presenting() && !v.animator.busy)) {
            // Смерть и потеря сознания имеют свои разовые клипы в очереди подачи.
            v.animator.setBase(base, { prone: c.life.state === 'alive' });
          }
        }
        // Presenter scales one-shots via timeScale, even during forced movement.
        v.animator.update(pose?.moving && !v.animator.busy ? dt * aiMult : dt);
      }
      if (spawnHidden.size) {
        revealClock += dt;
        if (revealClock >= interval) {
          revealClock = 0;
          set.revealSettledSpawns();
        }
      }
    },
    snap(state) {
      set.cancelJump();
      skippedIds.clear();
      syncEntities(state, true);
      for (const entry of list) {
        const { id } = entry;
        const c = state.entities[id];
        if (!c) continue;
        syncWildShape(entry, c, state);
        const v = entry.view;
        if (spawnHidden.has(id) && !spawnPending(id)) set.setVisible(id, true);
        v.root.position.set(c.pos.x, c.pos.y, c.pos.z);
        v.animator.setBase(restingPose(c), { instant: true, prone: c.life.state === 'alive' });
        restoreAuras(c, v, entry.activeFeatureAuras);
        syncStealth(entry, c, state);
        pronePose(entry, c.life.state === 'alive' && restingPose(c) === 'downed');
        applyBanishVisual(entry, isBanishedCreature(state, c), 0, true);
      }
    },
    dispose() {
      disposed = true;
      loadingIds.clear();
      skippedIds.clear();
      for (let i = list.length - 1; i >= 0; i--) remove((list[i] as Entry).id, false);
    },
  };
  return set;
}
