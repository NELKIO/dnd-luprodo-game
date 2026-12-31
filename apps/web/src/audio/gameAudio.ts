/**
 * Контроллер звука игры (D8): громкости и mute, ленивый `AudioContext` по политике автозапуска, SFX по событиям
 * ядра и атмосфера `sakura` | `twilight`.
 *
 * - Без WebAudio (SSR / Node / тесты) все методы — безопасный no-op.
 * - Контекст создаётся только в `unlock()` (первый клик / клавиша — см. `attachUnlock`).
 * - Сопоставление событий со звуками — чистая функция `soundsForEvents` (тестируется без WebAudio).
 * - При `muted` / нулевой громкости эмбиент останавливается, а контекст усыпляется (`suspend`) — нулевая нагрузка.
 */
import { decisiveBonus } from '@luprodo/game';
import type { GameEvent, GameState } from '@luprodo/rules';
import type { UiSettings } from '@luprodo/ui';
import { type AmbientHandle, acousticSpace, startAmbient } from './ambience';
import {
  type AudioVolumes,
  clamp01,
  DEFAULT_VOLUMES,
  getAudioSettings,
  setAudioSettings,
  subscribeAudioSettings,
} from './audioSettings';
import { effectsChannel, type ImpactFlavor, playSynthSfx, type SfxDetail, type SfxKind } from './effects';
import { isBattle, type MusicHandle, type MusicMood, type MusicTheme, startMusic, themeForMood } from './music';
import { createSynthBus, type SynthBus } from './reverb';
import {
  type Atmosphere,
  type AudioTimers,
  defaultTimers,
  type RandomFn,
  rampParam,
  VoiceBudget,
  Voices,
} from './synth';

// ───────────────────────────── события → звуки ─────────────────────────────

export type AudioPhase = 'all' | 'start' | 'impact';

export interface SoundsForEventsOptions {
  state?: Readonly<GameState>;
  propKind?: (id: string) => string | undefined;
  localPlayerId?: string;
  outcome?: 'victory' | 'defeat';
  /** Максимум звуков на один пакет событий (кадр). */
  maxTotal?: number;
  /** Максимум одинаковых звуков на пакет (для отдельных видов см. `PER_KIND_CAP`). */
  maxPerKind?: number;
  /** Фаза подачи (`start` — каст/движение/начало боя; `impact` — попадания/промахи/лечение/смерть/итог; `all` — всё). */
  phase?: AudioPhase;
}

export const DEFAULT_MAX_SOUNDS_PER_BATCH = 6;
export const DEFAULT_MAX_SAME_SOUND_PER_BATCH = 2;

/** Звуки, которые в одном пакете не повторяются. */
const PER_KIND_CAP: Partial<Record<SfxKind, number>> = {
  step: 1,
  jump: 1,
  spellArcane: 1,
  status: 1,
  decisiveBonus: 1,
  reaction: 1,
  shield_block: 1,
  chestOpen: 1,
  doorOpen: 1,
  dialogueAdvance: 1,
  lootPickup: 1,
  turnStart: 1,
  diceRoll: 1,
  combatStart: 1,
  victory: 1,
  defeat: 1,
  uiClick: 1,
  uiHover: 1,
};

/** Что вытесняется последним при переполнении пакета (больше — важнее). */
const PRIORITY: Partial<Record<SfxKind, number>> = {
  barrelExplode: 8,
  levelUp: 8,
  death: 9,
  immune: 8,
  vulnerable: 8,
  resist: 7,
  focusBroken: 8,
  spellCounter: 8,
  victory: 10,
  defeat: 10,
  combatStart: 9,
  crit: 8,
  checkSuccess: 7,
  checkFail: 7,
  shield: 6,
  shield_block: 7,
  decisiveBonus: 8,
  status: 4,
  reaction: 9,
  heal: 6,
  spellFire: 5,
  spellIce: 5,
  spellArcane: 5,
  hit: 7,
  miss: 6,
  swordSlash: 3,
  diceRoll: 3,
  step: 1,
  uiClick: 0,
  uiHover: 0,
};

// Specific exceptions precede schools (sacredFlame isn't fire, chillTouch isn't frost).
const ACTIONS: [RegExp, SfxKind][] = [
  [/^(?:beastBonus|uncanny)?dodge$/i, 'miss'],
  [/^(?:cunning|beastBonus)?(?:dash|disengage)$|^standUp$/i, 'step'],
  [/^(?:help|helpRevive|fastHandsHelp|beastBonusHelp)$/i, 'buff'],
  [/^eatBerry$/i, 'potionDrink'],
  [/^escapeRestraint$/i, 'parry'],
  [/^(?:search|study)$/i, 'reveal'],
  [/^utilize$/i, 'equip'],
  [/(?:lesser|greater)Restoration/i, 'spellRadiant'],
  [/minorIllusion|frightful/i, 'spellMind'],
  [/elementalism/i, 'spellNature'],
  [/tinkerSpark|sorcerousBurst/i, 'spellFire'],
  [/powerWordKill|drain|vampir/i, 'spellNecrotic'],
  [/rageOf|rally|inspiring|vowOf/i, 'buff'],
  [/^seraphLongbow$|archerBolt/i, 'bowShot'],
  [/shield_?block|interception|heavyArmorMaster|stonesEndurance/i, 'shield_block'],
  [/initiateShield|antimagicCone/i, 'spellCounter'],
  [/^piercing$|abyssalFork|barbedTail/i, 'swordSlash'],
  [/giantApeFist|zombieSlam|shieldBash/i, 'bluntImpact'],
  [/infernalFlurry|heatedMetal|heatMetal/i, 'spellFire'],
  [/stormSphere|witchBolt|shockingGrasp/i, 'spellLightning'],
  [
    /deathWard|auraOf|prismaticSpray|shiningSmite|guardianOfFaith|crusadersMantle|starMapBolt|faerieFire/i,
    'spellRadiant',
  ],
  [/blink|feyStep|cloudsJaunt|psychicTeleportation|blackTentacles|shadowDarkness|summonFiend/i, 'spellVoid'],
  [/synapticStatic|phantasmal|holdMonster|charmMonster|compulsion|eyeRay|beguiling|cuttingWords/i, 'spellMind'],
  [/polymorph|conjureWoodland|conjureMinor|graspingVine|giantInsect|barkskin|summonPrimal/i, 'spellNature'],
  [/rayOfSickness/i, 'spellAcid'],
  [/fleshToStone|crimsonWingAttack/i, 'spellQuake'],
  [/mordenkainenSword|bladeBarrier/i, 'spiritualWeapon'],
  [/powerWordFortify|resilientSphere|mageArmor|stoneskin|bastionOfLaw/i, 'shield'],
  [/^necrotic$|handOfHarm|whispersOfTheGrave/i, 'spellNecrotic'],
  [/^radiant$|moonlightBlaze|wardingFlare/i, 'spellRadiant'],
  [/opportunityAttack|riposte|retaliation/i, 'swordSlash'],
  [/inspiration|lucky|indomitable|legendaryResistance|tireless/i, 'buff'],
  [/mistyEscape|moonlightStep|arcaneCharge|trickstersTransposition|shadowDash/i, 'spellVoid'],
  [/^regenerate$/i, 'spellRadiant'],
  [/^fiendClaw$|^obsidianRend$/i, 'beastBite'],
  [/^glacialAxe(Combo)?$/i, 'spellIce'],
  [/tailPush|wingGust|destructiveWave/i, 'spellQuake'],
  [/versatileTrickster|contactPatron/i, 'spellMind'],
  [/interposingHand|bulwarkOfForce/i, 'shield'],
  [/seraphGreatsword|seraphFlurry|holyWeapon|holyBurst/i, 'solarBlade'],
  [
    /lichTouch|lichBolt|disruptLife|inflictWounds|horridWilting|^harm$|fingerOfDeath|circleOfDeath|blight|negativeEnergy/i,
    'spellNecrotic',
  ],
  [/balorWhip|balorCombo|fiendSlash/i, 'fireWhip'],
  [/balorLongsword|tempestGreatsword|tempestFlurry|chainLightning/i, 'spellLightning'],
  [/eclipseGreatsword|eclipseFlurry|astralBlade/i, 'eclipseBlade'],
  [
    /eclipseWave|epicTeleport|fiendTeleport|shadowStep|dimensionDoor|arcaneGate|banish|maddeningDarkness|maze|reverseGravity/i,
    'spellVoid',
  ],
  [
    /sunburst|sunbeam|holyAura|searingBurst|dawn|radiantLance|twinLances|crownOfStars|launchStar|celestial|circleOfPower/i,
    'spellRadiant',
  ],
  [/antimagicField|globeOfInvulnerability|dispelMagic/i, 'spellCounter'],
  [
    /powerWordStun|dominate|befuddlement|mindBlank|psychic|mentalPrison|suggestion|eyebite|irresistibleDance|hypnoticPattern|fear|confusion/i,
    'spellMind',
  ],
  [/incendiaryCloud|fiendFire|obsidianBreath|spiritBreath|crimsonBreath|meteor/i, 'spellFire'],
  [/earthquake|giantApeRock|giantBoulder|titanSlam|titanBarrage|bonesOfTheEarth|wallOfStone/i, 'spellQuake'],
  [/acid|vitriolic|cloudkill|poison|stinkingCloud/i, 'spellAcid'],
  [/insectPlague|whirlwind|conjureFey|naturesVeil|spikeGrowth|entangle|sleetStorm/i, 'spellNature'],
  [
    /disintegrate|forcecage|telekinesis|bigbysHand|forcefulHand|graspingHand|scatter|steelWindStrike|animateObjects|wallOfForce/i,
    'spellArcane',
  ],
  [/claw|rend|talon|maulBite/i, 'beastBite'],
  [/throwPotion|potionThrow/i, 'potionThrow'],
  [/drinkPotion|potionDrink/i, 'potionDrink'],
  [/spiritualWeapon/i, 'spiritualWeapon'],
  [/wildShape/i, 'wildShape'],
  [/^shield$|counterspell/i, 'spellCounter'],
  [/parry|deflect/i, 'parry'],
  [/lightning|thunder|shatter/i, 'spellLightning'],
  [
    /sacred|guidingBolt|divine|spiritGuardians|radiance|turnUndead|bless|shieldOfFaith|starryWisp|guidance|trueStrike/i,
    'spellRadiant',
  ],
  [/tollTheDead|chillTouch|hadar|hex|curse|mindSliver/i, 'spellNecrotic'],
  [/entangle|thorn|shillelagh|moonbeam|huntersMark|goodberry|poisonSpray|web|fogCloud/i, 'spellNature'],
  [/fire|flame|burn|scorch|hellish|inferno|searingSmite/i, 'spellFire'],
  [/frost|ice|cold|freez|snow|agathys/i, 'spellIce'],
  [
    /^rage$|actionSurge|secondWind|haste|bardicInspiration|steadyAim|recklessAttack|innateSorcery|patientDefense|stepOfTheWind/i,
    'buff',
  ],
  [
    /missile|eldritch|chromatic|misty|bolt|ray|grease|magic|spell|viciousMockery|acidSplash|bladeWard|resistance|hypnotic|holdPerson/i,
    'spellArcane',
  ],
  [/ward|barrier|protect|shield/i, 'shield'],
  [/smite/i, 'spellRadiant'],
  [/warhammer/i, 'heavyCleave'],
  [/slam|fist|hammer|gore|hurl|impact/i, 'bluntImpact'],
  [/blade|spike|whip|tail/i, 'swordSlash'],
  [/touch/i, 'spellNecrotic'],
  [/^jump$/i, 'jump'],
  [/throw/i, 'throwItem'],
];
function weaponSound(action: string, weapon = ''): SfxKind | null {
  const id = `${action} ${weapon}`;
  if (/bite|wolf/i.test(id)) return 'beastBite';
  if (/crossbow/i.test(id)) return 'crossbowShot';
  if (/ranged|bow/i.test(id)) return 'bowShot';
  if (/greatsword|greataxe|warhammer|maul|heavyCleave|halberd/i.test(id)) return 'heavyCleave';
  if (/mace|club|staff|unarmed|martialArts|flurry|stunningStrike|punch|kick|shove|grapple|blunt/i.test(id))
    return 'bluntImpact';
  if (/attack|strike|slash|stab|trip|riposte|sweep|weapon|sword|dagger|rapier|scimitar|spear|axe/i.test(id))
    return 'swordSlash';
  return null;
}
export function soundForAction(action: string, slotLevel?: number, weapon?: string): SfxKind | null {
  for (const [pattern, kind] of ACTIONS) if (pattern.test(action)) return kind;
  if (/heal|cure|layOnHands|preserveLife|regen|restor/i.test(action)) return null;
  return slotLevel !== undefined ? 'spellArcane' : weaponSound(action, weapon);
}
export function soundForReaction(reaction: string, weapon?: string): SfxKind {
  return soundForAction(reaction, undefined, weapon) ?? 'shield';
}
function equipped(state: Readonly<GameState> | undefined, id: string, action: string) {
  const actor = state?.entities[id];
  if (!actor || !/attack|riposte|strike/i.test(action)) return undefined;
  if (/wolf/i.test(actor.templateId)) return 'wolf';
  const slot = /ranged/i.test(action) ? 'ranged' : /offhand/i.test(action) ? 'offHand' : 'mainHand';
  const item = actor.equipment[slot];
  return item ? state?.items[item]?.defId : slot === 'mainHand' ? 'unarmed' : undefined;
}

const outcomeSound = (outcome: string): SfxKind =>
  outcome === 'success' || outcome === 'critSuccess' ? 'checkSuccess' : 'checkFail';

/** Относится ли событие к фазе `'start'` (начало действия/движения) или `'impact'` (контакт/исход). */
export function audioPhaseOfEvent(e: GameEvent): 'start' | 'impact' {
  switch (e.t) {
    case 'moved':
    case 'actionDeclared':
    case 'combatStarted':
    case 'levelUp':
    case 'levelUpAvailable':
      return 'start';
    case 'prop':
      return e.fx === 'open' || e.fx === 'unlock' ? 'start' : 'impact';
    case 'roll':
      return e.roll.kind === 'check' || e.roll.kind === 'initiative' ? 'start' : 'impact';
    default:
      return 'impact';
  }
}

/** Звуки одного события (без лимитов). */
export function soundsForEvent(e: GameEvent, opts: SoundsForEventsOptions = {}): SfxKind[] {
  switch (e.t) {
    case 'moved':
      if (e.kind === 'teleport') return ['spellArcane'];
      if (e.kind === 'jump') return ['jump'];
      return e.path.length > 0 || e.cost > 0 ? ['step'] : [];
    case 'actionDeclared': {
      const variant = e.variant;
      if (
        variant &&
        /^(chromaticOrb|sorcerousBurst|divineSpark|breathWeapon|elementalStrike|fireShield)$/.test(e.action)
      ) {
        if (variant === 'heal') return [];
        const element = soundForAction(variant);
        if (element) return [element];
        if (variant === 'chill') return ['spellIce'];
      }
      if (e.action === 'elementalism' && variant === 'ignite') return ['spellFire'];
      if (e.action === 'elementalism' && variant === 'douse') return ['spellIce'];
      const s = soundForAction(e.action, e.slotLevel, equipped(opts.state, e.actor, e.action));
      return s ? [s] : [];
    }
    case 'roll': {
      const { kind, outcome } = e.roll;
      const bonus = opts.state && !opts.state.pendingReaction && decisiveBonus(opts.state, e.roll);
      switch (kind) {
        case 'attack':
          if (bonus) return ['decisiveBonus'];
          return outcome === 'failure' || outcome === 'critFailure' ? ['miss'] : [];
        case 'save':
          return ['diceRoll', bonus ? 'decisiveBonus' : outcomeSound(outcome)];
        case 'check':
        case 'deathSave':
          return ['diceRoll', outcomeSound(outcome)];
        case 'initiative':
          return ['diceRoll'];
        case 'concentration':
          return outcome === 'failure' || outcome === 'critFailure' ? ['focusBroken'] : ['focusHeld'];
      }
      return [];
    }
    case 'statusApplied':
    case 'statusRemoved':
      if (/^(hidden|vanished|invisible|greaterInvisibility|misled|psychicVeil|mistyEscapeVeil)$/.test(e.statusId))
        return [e.t === 'statusApplied' ? 'conceal' : 'reveal'];
      // Do not chime on bookkeeping statuses (momentum, readiness, caster links, etc.).
      if (
        e.t === 'statusApplied' &&
        /^(blinded|charmed|deafened|frightened|grappled|incapacitated|paralyzed|petrified|poisoned|prone|restrained|stunned|unconscious|exhaustion|slowed|chilled|dominated|holdPerson|powerWordStun|confused|banished|hypnotized|sapped|bleeding|burning|staggered|silenced|shocked)$/i.test(
          e.statusId,
        )
      )
        return ['status'];
      return [];
    case 'damage':
      if (e.resisted === 'immune') return ['immune'];
      if (e.crit) return ['crit'];
      if (e.resisted === 'resist') return ['resist'];
      if (e.amount <= 0) return [];
      return [e.resisted === 'vulnerable' ? 'vulnerable' : 'hit'];
    case 'healed':
      return e.amount > 0 ? ['heal'] : [];
    case 'prop':
      switch (e.fx) {
        case 'explode':
          return ['barrelExplode'];
        case 'break':
          return ['hit'];
        case 'open':
        case 'unlock':
          return [/door|gate|portcullis/i.test(opts.propKind?.(e.prop) ?? e.prop) ? 'doorOpen' : 'chestOpen'];
        default:
          return [];
      }
    case 'dialogue':
      return e.op === 'line' || e.op === 'start' || e.op === 'choices' ? ['dialogueAdvance'] : [];
    case 'item':
      if (e.op === 'equipped' || e.op === 'unequipped') return ['equip'];
      if (e.op === 'gained' || e.op === 'transferred') return ['lootPickup'];
      return []; // consumed is paired with drinkPotion/throwPotion
    case 'reactionPrompt':
    case 'turnStarted': {
      const actor = opts.state?.entities[e.t === 'reactionPrompt' ? e.prompt.who : e.actor];
      return actor && actor.controller !== 'ai' && (!opts.localPlayerId || opts.localPlayerId === actor.controller)
        ? [e.t === 'reactionPrompt' ? 'reaction' : 'turnStart']
        : [];
    }
    case 'tempHp':
      return e.amount > 0 ? ['shield'] : [];
    case 'spawned':
      return ['teleport'];
    case 'despawned':
      return ['conceal'];
    case 'fieldWarning':
      return ['status'];
    case 'fieldCancelled':
      return ['spellCounter'];
    case 'concentration':
      return [e.op === 'start' ? 'focusHeld' : 'focusBroken'];
    case 'life':
      return e.state === 'downed' || e.state === 'dead' ? ['death'] : [];
    case 'levelUp':
      return ['levelUp'];
    case 'levelUpAvailable':
      return ['checkSuccess'];
    case 'reactionUsed':
      return [soundForReaction(e.reaction, equipped(opts.state, e.who, e.reaction))];
    case 'legendaryAction':
      return ['reaction'];
    case 'combatStarted':
      return ['combatStart'];
    case 'combatEnded':
      return [opts.outcome ?? (e.result === 'fled' ? 'checkFail' : e.result)];
    case 'sceneEnded':
      return [opts.outcome ?? (e.outcome === 'defeat' ? 'defeat' : 'victory')];
    default:
      return [];
  }
}

function hasFollowingDamage(events: readonly GameEvent[], fromIndex: number): boolean {
  for (let i = fromIndex + 1; i < events.length; i++) {
    const next = events[i];
    if (!next) continue;
    if (next.t === 'damage') return true;
    if (next.t === 'actionDeclared') return false;
    if (next.t === 'roll' && next.roll.kind === 'attack') {
      const original = events[fromIndex];
      if (original?.t === 'roll' && original.roll.id && original.roll.id === next.roll.id) continue;
      return false;
    }
  }
  return false;
}

const BLINK =
  /mistyStep|teleport|feyStep|shadowStep|dimensionDoor|moonlightStep|cloudsJaunt|arcaneCharge|trickstersTransposition/i;

function performanceDetail(e: GameEvent): SfxDetail | undefined {
  if (e.t === 'actionDeclared') return { action: e.action, circle: e.slotLevel, blink: BLINK.test(e.action) };
  if (e.t === 'moved' && e.kind === 'teleport') return { blink: true };
  if (e.t === 'reactionUsed') return { action: e.reaction, reaction: true, blink: e.reaction === 'mistyEscape' };
  return undefined;
}

/** Renderer contacts can split a single command into many packets. Group area feedback
 * once per command, and let failed saves (not their following cleanup) sound the break. */
export function redundantFeedback(events: readonly GameEvent[]): Set<number> {
  const skip = new Set<number>();
  const seen = new Set<string>();
  const broken = new Set<string>();
  for (const [i, event] of events.entries()) {
    let key: string;
    switch (event.t) {
      case 'roll':
        if (event.roll.kind === 'concentration' && ['failure', 'critFailure'].includes(event.roll.outcome))
          broken.add(event.roll.who);
        continue;
      case 'concentration': {
        const next = events[i + 1];
        if (
          event.op === 'end' &&
          (broken.delete(event.who) || (next?.t === 'concentration' && next.op === 'start' && next.who === event.who))
        ) {
          skip.add(event.seq);
          continue;
        }
        key = event.op;
        break;
      }
      case 'tempHp':
        if (event.amount <= 0) continue;
        key = event.t;
        break;
      case 'fieldWarning':
      case 'fieldCancelled':
      case 'spawned':
      case 'despawned':
        key = event.t;
        break;
      default:
        continue;
    }
    if (seen.has(key)) skip.add(event.seq);
    seen.add(key);
  }
  return skip;
}

interface SoundCue {
  kind: SfxKind;
  damage?: ImpactFlavor;
  detail?: SfxDetail;
}

/**
 * Пакет событий (один кадр/одна команда) → упорядоченный список звуков с анти-спам лимитом: одинаковые звуки
 * не чаще `maxPerKind` (шаги, кости, фанфары — один раз), всего не больше `maxTotal`; при переполнении
 * первыми вытесняются наименее важные (позже идущие) звуки. Порядок событий сохраняется.
 */
function cuesForEvents(events: readonly GameEvent[], opts: SoundsForEventsOptions = {}): SoundCue[] {
  const maxTotal = Math.max(0, opts.maxTotal ?? DEFAULT_MAX_SOUNDS_PER_BATCH);
  const maxPerKind = Math.max(1, opts.maxPerKind ?? DEFAULT_MAX_SAME_SOUND_PER_BATCH);
  const phase = opts.phase ?? 'all';
  const skip = events.length > 1 && phase !== 'start' ? redundantFeedback(events) : undefined;
  const counts = new Map<SfxKind, number>();
  const out: SoundCue[] = [];
  // Reactions revise an existing roll. Keep the timing of the original, not both outcomes.
  const rolls = new Map<string, GameEvent>();
  const blinks = new Set<string>();
  for (const e of events) {
    if (e.t === 'roll' && e.roll.id) rolls.set(e.roll.id, e);
    if (e.t === 'actionDeclared' && BLINK.test(e.action)) blinks.add(e.actor);
  }
  for (let i = 0; i < events.length; i++) {
    let e = events[i] as GameEvent;
    if (e.t === 'roll' && e.roll.id) {
      const latest = rolls.get(e.roll.id);
      if (!latest) continue;
      rolls.delete(e.roll.id);
      e = latest;
    }
    if (skip?.has(e.seq) || (phase !== 'all' && audioPhaseOfEvent(e) !== phase)) continue;
    if (e.t === 'moved' && e.kind === 'teleport' && blinks.has(e.actor)) continue;
    const kinds: readonly SfxKind[] =
      e.t === 'roll' && e.roll.kind === 'attack' && e.roll.outcome === 'critSuccess' && !hasFollowingDamage(events, i)
        ? ['crit']
        : soundsForEvent(e, opts);
    for (const kind of kinds) {
      const prev = events[i - 1];
      if (
        kind === 'crit' &&
        e.t === 'damage' &&
        prev?.t === 'damage' &&
        prev.crit &&
        prev.resisted !== 'immune' &&
        prev.target === e.target &&
        prev.source === e.source
      )
        continue;
      const n = counts.get(kind) ?? 0;
      if (n >= Math.min(maxPerKind, PER_KIND_CAP[kind] ?? maxPerKind)) continue;
      counts.set(kind, n + 1);
      out.push({
        kind,
        detail: performanceDetail(e),
        damage: e.t === 'damage' && (kind === 'hit' || kind === 'crit' || kind === 'vulnerable') ? e : undefined,
      });
    }
  }
  while (out.length > maxTotal) {
    let drop = out.length - 1;
    for (let i = out.length - 1; i >= 0; i--) {
      if ((PRIORITY[(out[i] as SoundCue).kind] ?? 5) < (PRIORITY[(out[drop] as SoundCue).kind] ?? 5)) drop = i;
    }
    out.splice(drop, 1);
  }
  return out;
}

export function soundsForEvents(events: readonly GameEvent[], opts: SoundsForEventsOptions = {}): SfxKind[] {
  return cuesForEvents(events, opts).map(({ kind }) => kind);
}

// ───────────────────────────── громкости ─────────────────────────────

export { type AudioVolumes, DEFAULT_VOLUMES } from './audioSettings';

/** Маппинг настроек UI (`UiSettings.volume`) на громкости звука. */
export function volumesFromSettings(settings: Pick<UiSettings, 'volume'>, muted = false): AudioVolumes {
  return {
    master: clamp01(settings.volume.master),
    sfx: clamp01(settings.volume.sfx),
    music: clamp01(settings.volume.music),
    muted,
  };
}

/** Слайдер → усиление: квадратичная кривая ближе к восприятию громкости, чем линейная. */
export const perceptualGain = (v: number): number => {
  const c = clamp01(v);
  return c * c;
};

// ───────────────────────────── контроллер ─────────────────────────────

export type GameAudioState = 'idle' | 'unavailable' | 'running' | 'suspended' | 'closed';

export interface GameAudioOptions {
  /** Фабрика контекста; по умолчанию `AudioContext` / `webkitAudioContext` из `globalThis`, если есть. */
  createContext?: () => AudioContext | null;
  timers?: AudioTimers;
  random?: RandomFn;
  volumes?: Partial<AudioVolumes>;
  /** Bind this engine to shared, persisted settings (used by createAppAudio). */
  followSettings?: boolean;
  maxSfxVoices?: number;
  intensity?: number;
  atmosphere?: Atmosphere | null;
  /** Шаг между звуками одного пакета событий, секунды. */
  stagger?: number;
  /** Минимальный интервал повтора одного звука, секунды. */
  minRepeatGap?: number;
  /** Через сколько мс после mute / нулевой громкости усыпить контекст. */
  suspendDelayMs?: number;
}

type AudioContextCtor = new () => AudioContext;

export function defaultContextFactory(): AudioContext | null {
  const g = globalThis as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  const Ctor = g.AudioContext ?? g.webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

export class GameAudio {
  private readonly createContext: () => AudioContext | null;
  private readonly timers: AudioTimers;
  private readonly random: RandomFn;
  private readonly stagger: number;
  private readonly minRepeatGap: number;
  private readonly suspendDelayMs: number;
  private volumes: AudioVolumes;
  private readonly followSettings: boolean;
  private unsubscribe?: () => void;
  private intensity: number;
  private readonly budget: VoiceBudget;
  private readonly stopListeners = new Set<() => void>();
  private atmosphere: Atmosphere | null;
  private ctx: AudioContext | null = null;
  private bus: SynthBus | null = null;
  private ambient: AmbientHandle | null = null;
  private readonly fading = new Set<MusicHandle | AmbientHandle>();
  private music: MusicHandle | null = null;
  private theme: MusicTheme | null = null;
  private mapId = '';
  private effects: Record<'ui' | 'sfx' | 'magic' | 'prioritySfx' | 'priorityMagic', Voices> | null = null;
  private unavailable = false;
  private disposed = false;
  private visibility?: Document;
  private hidden = false;
  private readonly onVisibility = () => {
    const hidden = !!this.visibility?.hidden;
    if (this.disposed || hidden === this.hidden) return;
    this.hidden = hidden;
    // Use the mute envelope and delayed suspension without persisting a mute.
    this.applyVolumes(false);
    this.syncAmbient();
    this.updateSuspension();
  };
  private suspendTimer: unknown = null;
  private unlocking: Promise<boolean> | null = null;
  private readonly lastPlayed = new Map<SfxKind, number>();
  private readonly onStateChange = (): void => {
    if (this.disposed) return;
    this.syncAmbient();
    // A pending resume may complete after a visibility change.
    if (this.isSilent()) this.updateSuspension();
  };

  constructor(opts: GameAudioOptions = {}) {
    this.createContext = opts.createContext ?? defaultContextFactory;
    this.timers = opts.timers ?? defaultTimers;
    this.random = opts.random ?? Math.random;
    this.stagger = opts.stagger ?? 0.07;
    this.minRepeatGap = opts.minRepeatGap ?? 0.045;
    this.suspendDelayMs = opts.suspendDelayMs ?? 400;
    this.followSettings = opts.followSettings ?? false;
    this.volumes = { ...(this.followSettings ? getAudioSettings() : DEFAULT_VOLUMES) };
    this.intensity = clamp01(opts.intensity ?? 0.35);
    this.budget = new VoiceBudget(opts.maxSfxVoices);
    this.atmosphere = opts.atmosphere ?? null;
    if (opts.volumes && !this.followSettings) this.mergeVolumes(opts.volumes);
  }

  get state(): GameAudioState {
    if (this.disposed) return 'closed';
    if (this.unavailable) return 'unavailable';
    if (!this.ctx) return 'idle';
    if (this.ctx.state === 'running') return 'running';
    return this.ctx.state === 'closed' ? 'closed' : 'suspended';
  }

  getVolumes(): AudioVolumes {
    if (this.followSettings && !this.disposed && !this.unsubscribe) return { ...getAudioSettings() };
    return { ...this.volumes };
  }

  getAtmosphere(): Atmosphere | null {
    return this.atmosphere;
  }

  /** Атмосфера, которая реально звучит сейчас (`null` — тишина/нет контекста). */
  get activeAtmosphere(): Atmosphere | null {
    return this.ambient?.atmosphere ?? null;
  }

  /**
   * Создать/возобновить `AudioContext` (вызывать из обработчика жеста пользователя). Повторные вызовы безопасны.
   * `true` — звук работает.
   */
  unlock(): Promise<boolean> {
    if (this.disposed || this.unavailable) return Promise.resolve(false);
    if (this.unlocking) return this.unlocking;
    if (this.followSettings && !this.unsubscribe) {
      this.volumes = { ...getAudioSettings() };
      this.unsubscribe = subscribeAudioSettings((settings) => this.updateVolumes(settings));
    }
    if (this.ctx && this.isSilent()) return Promise.resolve(false);
    if (!this.ctx) {
      let ctx: AudioContext | null = null;
      try {
        ctx = this.createContext();
      } catch {
        ctx = null;
      }
      if (!ctx) {
        this.unavailable = true;
        return Promise.resolve(false);
      }
      this.ctx = ctx;
      try {
        this.bus = createSynthBus(ctx);
        this.effects = {
          ui: new Voices(ctx, this.bus.ui, this.random, this.budget),
          magic: new Voices(ctx, this.bus.magic, this.random, this.budget),
          sfx: new Voices(ctx, this.bus.sfx, this.random, this.budget),
          prioritySfx: new Voices(ctx, this.bus.sfx, this.random, this.budget, true),
          priorityMagic: new Voices(ctx, this.bus.magic, this.random, this.budget, true),
        };
      } catch {
        this.teardownContext();
        this.unavailable = true;
        return Promise.resolve(false);
      }
      if (typeof document !== 'undefined') {
        this.visibility = document;
        this.hidden = document.hidden;
        document.addEventListener('visibilitychange', this.onVisibility);
      }
      this.applyVolumes(true);
      ctx.onstatechange = this.onStateChange;
    }
    const ctx = this.ctx;
    const done = async (): Promise<boolean> => {
      // Возобновляем даже при mute: разрешение браузера выдаётся только в жесте пользователя;
      // `updateSuspension` усыпит контекст снова, если сейчас тишина.
      if (ctx.state !== 'running' && ctx.state !== 'closed') {
        try {
          await ctx.resume();
        } catch {
          // браузер не разрешил — попробуем на следующем жесте
        }
      }
      if (this.disposed) return false;
      const running = ctx.state === 'running';
      if (running) {
        this.syncAmbient();
        this.updateSuspension();
      }
      return running;
    };
    this.unlocking = done().finally(() => {
      this.unlocking = null;
    });
    return this.unlocking;
  }

  /** Обновить громкости (частично). Значения обрезаются до 0..1. */
  setVolumes(v: Partial<AudioVolumes>): void {
    if (this.disposed) return;
    if (this.followSettings) {
      setAudioSettings(v);
      return;
    }
    this.updateVolumes(v);
  }

  private updateVolumes(v: Partial<AudioVolumes>): void {
    if (this.disposed) return;
    this.mergeVolumes(v);
    this.applyVolumes(false);
    this.updateSuspension();
    this.syncAmbient();
  }

  setMuted(muted: boolean): void {
    this.setVolumes({ muted });
  }

  /** Применить `UiSettings` целиком (mute не меняется, если не передан). */
  applySettings(settings: Pick<UiSettings, 'volume'>, muted = this.getVolumes().muted): void {
    this.setVolumes(volumesFromSettings(settings, muted));
  }

  /** Сменить атмосферу (кроссфейд); `null` — без эмбиента. */
  setAtmosphere(atmosphere: Atmosphere | null): void {
    if (this.disposed) return;
    this.atmosphere = atmosphere;
    this.syncAmbient();
  }

  get activeMusic(): MusicTheme | null {
    return this.music?.theme ?? null;
  }
  getMusic(): MusicTheme | null {
    return this.theme;
  }
  get activeSfxVoices(): number {
    return this.budget.active;
  }
  getIntensity(): number {
    return this.intensity;
  }
  setIntensity(value: number): void {
    if (this.disposed) return;
    this.intensity = clamp01(value);
    this.music?.setIntensity(this.intensity);
  }
  setMood(mood: MusicMood, intensity = this.intensity): void {
    const theme = themeForMood(mood, this.atmosphere);
    this.setIntensity(intensity);
    this.setScene(
      theme,
      theme === 'hub-sakura' ? 'sakura' : theme === 'hub-twilight' ? 'twilight' : this.atmosphere,
      this.mapId,
    );
  }
  setMusic(theme: MusicTheme | null): void {
    this.setScene(theme, this.atmosphere, this.mapId);
  }
  setScene(theme: MusicTheme | null, atmosphere: Atmosphere | null, mapId = ''): void {
    if (this.disposed) return;
    this.theme = theme;
    this.mapId = mapId;
    this.setAtmosphere(atmosphere);
  }

  /** Сыграть эффект (через `delay` секунд). `false` — не прозвучал (нет контекста, mute, анти-спам). */
  playSfx(kind: SfxKind, delay = 0, damage?: ImpactFlavor, detail?: SfxDetail): boolean {
    const ctx = this.ctx;
    if (!ctx || !this.effects || this.disposed || ctx.state !== 'running') return false;
    if (this.hidden || this.volumes.muted || this.volumes.master <= 0 || this.volumes.sfx <= 0) return false;
    const safeDelay = Number.isFinite(delay) ? Math.max(0, delay) : 0;
    const at = ctx.currentTime + safeDelay;
    const last = this.lastPlayed.get(kind);
    const gap = kind === 'step' ? 0.41 : kind === 'uiHover' ? 0.1 : kind === 'turnStart' ? 0.48 : this.minRepeatGap;
    if (last !== undefined && Math.abs(at - last) < gap) return false;
    try {
      const channel = effectsChannel(kind);
      const priority = (PRIORITY[kind] ?? 5) >= 7;
      const voices = priority
        ? this.effects[channel === 'magic' ? 'priorityMagic' : 'prioritySfx']
        : this.effects[channel];
      const before = this.budget.active;
      playSynthSfx(voices, kind, at, damage, detail);
      if (this.budget.active === before) return false;
      if (kind === 'hit' || kind === 'crit' || kind === 'vulnerable' || kind === 'death' || kind === 'barrelExplode') {
        this.bus?.duckMusic(at, kind !== 'hit' || (damage?.amount ?? 0) >= 12);
      }
    } catch {
      return false;
    }
    this.lastPlayed.set(kind, at);
    return true;
  }

  /** Озвучить пакет событий ядра; возвращает фактически запланированные звуки. */
  onEvents(events: readonly GameEvent[], opts?: SoundsForEventsOptions): SfxKind[] {
    if (this.disposed || events.length === 0) return [];
    const played: SfxKind[] = [];
    // A large blast needs one body per impact kind, not a burst of voices
    // per victim. Keep distinct crit/kill cues and explicit caller overrides.
    let batch = opts;
    if (opts?.maxPerKind === undefined && events.length >= 6 && opts?.phase !== 'start') {
      const victims = new Set<string>();
      for (const e of events) {
        if (e.t !== 'damage') continue;
        victims.add(e.target);
        if (victims.size >= 6) {
          batch = { ...opts, maxPerKind: 1 };
          break;
        }
      }
    }
    const cues = cuesForEvents(events, batch);
    // Saves often precede damage in a spell packet. Reserve the downbeat for contact
    // without changing event order or delaying the detonation behind dice and chimes.
    const contact = ({ kind }: SoundCue) =>
      kind === 'hit' ||
      kind === 'crit' ||
      kind === 'barrelExplode' ||
      kind === 'miss' ||
      kind === 'shield' ||
      kind === 'shield_block' ||
      kind === 'immune' ||
      kind === 'resist' ||
      kind === 'vulnerable' ||
      kind === 'death';
    let contactSlot = 0;
    let slot = opts?.phase === 'impact' ? cues.filter(contact).length : 0;
    for (const cue of cues) {
      const { kind, damage } = cue;
      if (kind === 'victory' || kind === 'defeat') {
        this.setMusic(kind);
        if (this.activeMusic === kind) played.push(kind);
      } else {
        const immediate = opts?.phase === 'impact' && contact(cue);
        if (!this.playSfx(kind, (immediate ? contactSlot : slot) * this.stagger, damage, cue.detail)) continue;
        played.push(kind);
        if (immediate) contactSlot++;
        else slot++;
      }
    }
    return played;
  }

  /** Session-owned stride / return timers must not outlive the audio transport. */
  onStop(fn: () => void): () => void {
    if (!this.disposed) this.stopListeners.add(fn);
    return () => {
      this.stopListeners.delete(fn);
    };
  }

  /** Leave a game without carrying delayed hits into the next screen or cutting its music. */
  stopEffects(): void {
    if (!this.disposed) this.clearEffects();
  }

  /** Cancel scheduled sounds immediately, keeping the unlocked context reusable. */
  stop(): void {
    if (this.disposed) return;
    for (const fn of [...this.stopListeners]) fn();
    this.theme = null;
    this.atmosphere = null;
    this.clearSuspendTimer();
    this.ambient?.stop(true);
    this.ambient = null;
    this.music?.stop(true);
    this.music = null;
    this.clearEffects();
    this.clearFades();
  }

  /** Остановить всё и закрыть контекст. После вызова объект — no-op. */
  dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.stopListeners.clear();
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.disposed = true;
    this.teardownContext();
  }

  // ───────────── внутреннее ─────────────

  private mergeVolumes(v: Partial<AudioVolumes>): void {
    const cur = this.volumes;
    this.volumes = {
      master: v.master === undefined ? cur.master : clamp01(v.master),
      sfx: v.sfx === undefined ? cur.sfx : clamp01(v.sfx),
      music: v.music === undefined ? cur.music : clamp01(v.music),
      muted: v.muted === undefined ? cur.muted : Boolean(v.muted),
    };
  }

  private isSilent(): boolean {
    const v = this.volumes;
    return this.hidden || v.muted || v.master <= 0 || (v.sfx <= 0 && v.music <= 0);
  }

  private applyVolumes(immediate: boolean): void {
    const ctx = this.ctx;
    const bus = this.bus;
    if (!ctx || !bus) return;
    const v = this.volumes;
    const master = this.hidden || v.muted ? 0 : perceptualGain(v.master);
    const sfx = perceptualGain(v.sfx);
    const music = perceptualGain(v.music);
    function level(node: GainNode, value: number, duration: number) {
      if (immediate) node.gain.value = value;
      else if (ctx) rampParam(ctx, node.gain, value, duration);
    }
    level(bus.master, master, 0.12);
    level(bus.sfx, sfx, 0.08);
    level(bus.magic, sfx, 0.08);
    level(bus.ui, sfx * 0.78, 0.08);
    level(bus.ambient, music, 0.25);
    level(bus.music, music, 0.25);
  }

  /** Тишина → усыпить контекст после затухания; звук вернулся → разбудить. */
  private updateSuspension(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') return;
    if (this.isSilent()) {
      if (this.suspendTimer !== null || ctx.state !== 'running') return;
      this.suspendTimer = this.timers.setTimeout(() => {
        this.suspendTimer = null;
        if (this.disposed || !this.isSilent() || this.ctx?.state !== 'running') return;
        this.clearFades();
        this.clearEffects();
        const suspending = this.ctx;
        suspending
          .suspend()
          .then(() => {
            if (!this.disposed && this.ctx === suspending && !this.isSilent()) this.updateSuspension();
          })
          .catch(() => {});
      }, this.suspendDelayMs);
      return;
    }
    this.clearSuspendTimer();
    if (ctx.state !== 'running') {
      ctx
        .resume()
        .then(() => {
          if (!this.disposed && this.ctx === ctx && ctx.state === 'running') this.onStateChange();
        })
        .catch(() => {});
    }
  }

  private clearSuspendTimer(): void {
    if (this.suspendTimer !== null) this.timers.clearTimeout(this.suspendTimer);
    this.suspendTimer = null;
  }

  private syncAmbient(): void {
    const ctx = this.ctx;
    const bus = this.bus;
    if (!ctx || !bus || this.disposed) return;
    if (ctx.state !== 'running') {
      this.clearFades();
      this.clearEffects();
    }
    const audible = !this.isSilent() && this.volumes.music > 0 && ctx.state === 'running';
    const theme = audible ? this.theme : null;
    const preset = audible ? this.atmosphere : null;
    const prev = this.music;
    if (prev?.theme !== theme || (theme === 'exploration' && prev?.preset !== preset)) {
      this.music = null;
      const epoch = prev && theme && isBattle(prev.theme) && isBattle(theme) ? prev.origin : undefined;
      if (theme) {
        let handle: MusicHandle | undefined;
        try {
          handle = startMusic(
            ctx,
            bus.music,
            theme,
            preset,
            this.timers,
            this.random,
            () => {
              if (handle) this.fading.delete(handle);
            },
            epoch,
            this.intensity,
          );
          this.music = handle;
        } catch {
          /* effects can still play */
        }
      }
      if (prev) {
        const delay = epoch === undefined ? 0 : (this.music?.entry ?? 0) - ctx.currentTime;
        // If a phase change is cancelled before the downbeat, retire the old battle now,
        // and never play the pending phase underneath the fanfare.
        for (const retiring of this.fading) {
          if ('theme' in retiring) retiring.stop(prev.entry <= ctx.currentTime);
        }
        this.fading.add(prev);
        prev.stop(prev.entry > ctx.currentTime, delay);
      }
    }
    if (this.ambient && this.ambient.atmosphere === preset && this.ambient.space === acousticSpace(this.mapId)) return;
    if (this.ambient) {
      for (const retiring of this.fading) if ('atmosphere' in retiring) retiring.stop(true);
      this.fading.add(this.ambient);
      this.ambient.stop();
      this.ambient = null;
    }
    if (!preset) return;
    let handle: AmbientHandle | undefined;
    try {
      handle = startAmbient(
        ctx,
        bus.ambient,
        preset,
        this.timers,
        this.random,
        () => {
          if (handle) this.fading.delete(handle);
        },
        this.mapId,
      );
      this.ambient = handle;
    } catch {
      /* no ambience on unsupported hardware */
    }
  }
  private clearEffects() {
    this.bus?.resetDuck();
    if (this.effects) for (const v of Object.values(this.effects)) v.clear();
    this.lastPlayed.clear();
  }
  private clearFades() {
    for (const h of this.fading) h.stop(true);
    this.fading.clear();
  }
  private teardownContext(): void {
    this.visibility?.removeEventListener('visibilitychange', this.onVisibility);
    this.visibility = undefined;
    this.effects = null;
    this.bus?.disconnect();
    this.bus = null;
    const ctx = this.ctx;
    this.ctx = null;
    this.lastPlayed.clear();
    if (ctx) {
      if (ctx.onstatechange === this.onStateChange) ctx.onstatechange = null;
      if (ctx.state !== 'closed') ctx.close().catch(() => {});
    }
  }
}

/**
 * Разблокировать звук на первом жесте пользователя (`pointerdown` / `click` / `keydown` / `touchstart` / `touchend`).
 * После системной приостановки контекста следующий жест снова разрешает звук. Возвращает функцию отписки.
 */
export function attachUnlock(audio: GameAudio, target: EventTarget | undefined = globalThis.window): () => void {
  if (!target || typeof target.addEventListener !== 'function') return () => {};
  const types = ['pointerdown', 'click', 'keydown', 'touchstart', 'touchend'] as const;
  let attached = true;
  const detach = () => {
    if (!attached) return;
    attached = false;
    for (const t of types) target.removeEventListener(t, onGesture, { capture: true });
  };
  function onGesture(event: Event): void {
    // Opening the OS audio device can block the main thread. Camera drags
    // aren't activations; leave unlock to a primary press, tap or key.
    if (event.type === 'pointerdown' && (event as PointerEvent).button > 0) return;
    if (audio.state === 'running') return;
    audio.unlock().then(() => {
      if (audio.state === 'unavailable' || audio.state === 'closed') detach();
    });
  }
  for (const t of types) target.addEventListener(t, onGesture, true);
  return detach;
}
