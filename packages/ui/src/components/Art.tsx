/**
 * Картинки по ключам ассетов с аккуратной заменой: нет арта — плитка с узнаваемым SVG-глифом (без буквенных монограмм).
 */
import { useEffect, useRef, useState } from 'react';
import { useArt } from '../art';
import { Glyph, type GlyphName } from './Glyph';

const FALLBACK_GLYPH: Record<string, GlyphName> = {
  'psionic-strike': 'bolt',
  'hand-of-harm': 'fist',
  'wild-resurgence': 'paw',
  'wild-resurgence-slot': 'sparkles',
  'tactical-shift': 'wingedBoot',
  'withdraw-step': 'disengage',
  'cunning-strike-trip': 'shove',
  'cunning-strike-poison': 'droplet',
  'cunning-strike-withdraw': 'disengage',
  'sea-pulse': 'droplet',
  'sea-pulse-wide': 'droplet',
  // Базовые боевые и тактические действия
  'melee-attack': 'sword',
  meleeAttack: 'sword',
  'ranged-attack': 'bow',
  rangedAttack: 'bow',
  'offhand-attack': 'daggers',
  offhandAttack: 'daggers',
  'unarmed-strike': 'fist',
  unarmedStrike: 'fist',
  bite: 'fist',
  multiattack: 'daggers',
  'multiattack-ranged': 'bow',
  multiattackRanged: 'bow',
  dash: 'wingedBoot',
  'cunning-dash': 'wingedBoot',
  cunningDash: 'wingedBoot',
  disengage: 'disengage',
  'cunning-disengage': 'disengage',
  cunningDisengage: 'disengage',
  dodge: 'dodge',
  help: 'hand',
  'help-revive': 'heartPlus',
  helpRevive: 'heartPlus',
  shove: 'shove',
  'shove-bonus': 'shove',
  shoveBonus: 'shove',
  hide: 'stealth',
  'cunning-hide': 'stealth',
  cunningHide: 'stealth',
  jump: 'leap',
  'jump-bonus': 'leap',
  jumpBonus: 'leap',
  throw: 'target',
  grapple: 'grapple',
  'escape-grapple': 'grapple',
  escapeGrapple: 'grapple',
  'drink-potion': 'flask',
  drinkPotion: 'flask',
  'throw-potion': 'throwPotion',
  throwPotion: 'throwPotion',
  'steady-aim': 'crosshair',
  steadyAim: 'crosshair',
  'trip-attack': 'trip',
  tripAttack: 'trip',
  'precision-attack': 'crosshair',
  precisionAttack: 'crosshair',
  parry: 'shieldPlus',
  riposte: 'riposte',
  'opportunity-attack': 'sword',
  opportunityAttack: 'sword',
  search: 'search',
  study: 'book',
  influence: 'crown',
  utilize: 'gear',
  magic: 'sparkles',
  'oil-barrel-burst': 'burst',
  oilBarrelBurst: 'burst',

  // Классовые умения и ресурсы
  'superiority-dice': 'dice',
  superiorityDice: 'dice',
  'heroic-inspiration': 'star',
  heroicInspiration: 'star',
  'second-wind': 'heartPlus',
  secondWind: 'heartPlus',
  'action-surge': 'bolt',
  actionSurge: 'bolt',
  'channel-divinity': 'sun',
  channelDivinity: 'sun',
  'divine-spark': 'sun',
  divineSpark: 'sun',
  'preserve-life': 'heartPlus',
  preserveLife: 'heartPlus',
  'turn-undead': 'burst',
  turnUndead: 'burst',
  'hellish-rebuke': 'flame',
  hellishRebuke: 'flame',
  'arcane-recovery': 'sparkles',
  arcaneRecovery: 'sparkles',
  'spell-slot': 'sparkles',
  spellSlot: 'sparkles',
  rage: 'rage',
  'reckless-attack': 'recklessAttack',
  recklessAttack: 'recklessAttack',
  'bardic-inspiration': 'lute',
  bardicInspiration: 'lute',
  'wild-shape': 'paw',
  wildShape: 'paw',
  'flurry-of-blows': 'flurry',
  flurryOfBlows: 'flurry',
  'patient-defense': 'zenShield',
  patientDefense: 'zenShield',
  'step-of-the-wind': 'windStep',
  stepOfTheWind: 'windStep',
  'deflect-attacks': 'deflect',
  deflectAttacks: 'deflect',
  'stunning-strike': 'stunningStrike',
  stunningStrike: 'stunningStrike',
  'innate-sorcery': 'innateSorcery',
  innateSorcery: 'innateSorcery',
  'quickened-spell': 'quickenedSpell',
  quickenedSpell: 'quickenedSpell',
  'empowered-spell': 'empoweredSpell',
  empoweredSpell: 'empoweredSpell',
  'core-heightened-spell': 'crosshair',
  'heightened-spell': 'crosshair',
  'core-careful-spell': 'faithShield',
  'careful-spell': 'faithShield',
  'wholeness-of-body': 'heartPlus',
  'dark-ones-own-luck': 'd20',
  'resonant-toll': 'shatter',
  'cosmic-omen': 'star',
  'cosmic-weal': 'star',
  'cosmic-weal-self': 'star',
  'cosmic-woe': 'hex',
  'cosmic-woe-cast': 'hex',
  'mantle-of-majesty': 'crown',
  'majesty-command': 'crown',
  'know-your-enemy': 'eye',
  'clairvoyant-combatant': 'eye',
  'bastion-of-law': 'shieldPlus',
  'natural-recovery': 'sparkles',
  'natural-recovery-circle': 'sparkles',
  'sorcery-incarnate': 'innateSorcery',
  'self-restoration-cleanse': 'heartPlus',
  countercharm: 'lute',
  'projected-ward': 'faithShield',
  'bend-luck-boon': 'd20',
  'bend-luck-bane': 'd20',
  'bend-luck-cast': 'd20',
  'misty-escape': 'mistyStep',
  'moonlight-blaze': 'moonbeam',
  'branches-of-the-tree': 'entangle',
  'beguiling-twist': 'spiral',
  'beguiling-twist-self': 'spiral',
  'beguiling-twist-strike': 'spiral',
  'inspiring-movement': 'wingedBoot',
  'fanatical-focus': 'rage',
  'shadow-step': 'mistyStep',
  'environmental-burst': 'burst',
  'aura-of-protection': 'faithShield',
  evasion: 'dodge',
  'eldritch-smite': 'divineSmite',
  'chain-call': 'chain',
  'chain-master-resistance': 'shieldPlus',
  'psi-leap-free': 'leap',
  'psi-powered-leap': 'leap',
  'phantasmal-beast-free': 'paw',
  'phantasmal-fey-free': 'sparkles',
  'blessed-strikes': 'sun',
  'divine-strike': 'sun',
  'elemental-fury': 'flame',
  'primal-strike': 'flame',
  // Недостающие реакции и классовые действия (аудит L6–8)
  'initiate-shield': 'shieldPlus',
  initiateShield: 'shieldPlus',
  'uncanny-dodge': 'dodge',
  uncannyDodge: 'dodge',
  'cutting-words': 'mockery',
  cuttingWords: 'mockery',
  'warding-flare': 'sun',
  wardingFlare: 'sun',
  'maneuver-parry': 'shieldPlus',
  maneuverParry: 'shieldPlus',
  'protective-field': 'shieldPlus',
  protectiveField: 'shieldPlus',
  'personal-field': 'shieldPlus',
  personalField: 'shieldPlus',
  'bastion-shield1': 'shieldPlus',
  bastionShield1: 'shieldPlus',
  'bastion-shield2': 'shieldPlus',
  bastionShield2: 'shieldPlus',
  'bastion-shield3': 'shieldPlus',
  bastionShield3: 'shieldPlus',
  'bastion-shield4': 'shieldPlus',
  bastionShield4: 'shieldPlus',
  'bastion-shield5': 'shieldPlus',
  bastionShield5: 'shieldPlus',
  'portent-boon': 'star',
  portentBoon: 'star',
  'portent-doom': 'star',
  portentDoom: 'star',
  'personal-portent': 'star',
  personalPortent: 'star',
  'portent-resistance': 'star',
  portentResistance: 'star',
  'tides-of-chaos': 'd20',
  tidesOfChaos: 'd20',
  'fey-step': 'mistyStep',
  feyStep: 'mistyStep',
  'tricksters-transposition': 'mistyStep',
  trickstersTransposition: 'mistyStep',
  'summon-primal-beast': 'paw',
  summonPrimalBeast: 'paw',
  'summon-familiar': 'sparkles',
  summonFamiliar: 'sparkles',
  'relentless-endurance': 'heartPlus',
  relentlessEndurance: 'heartPlus',
  'defensive-duelist': 'shieldPlus',
  defensiveDuelist: 'shieldPlus',
  'guided-strike': 'crosshair',
  guidedStrike: 'crosshair',
  interception: 'shieldPlus',
  protection: 'shieldPlus',
  'heavy-armor-master': 'armor',
  heavyArmorMaster: 'armor',
  'shield-deflect': 'shieldPlus',
  shieldDeflect: 'shieldPlus',
  'restore-balance': 'd20',
  restoreBalance: 'd20',
  'psi-bolstered-knack': 'sparkles',
  psiBolsteredKnack: 'sparkles',
  'seeking-spell': 'target',
  seekingSpell: 'target',
  'sentinel-strike': 'sword',
  sentinelStrike: 'sword',
  'polearm-opportunity': 'sword',
  polearmOpportunity: 'sword',
  'lucky-disrupt': 'd20',
  luckyDisrupt: 'd20',
  'wolf-pack': 'paw',
  wolfPack: 'paw',
  'fires-burn': 'flame',
  firesBurn: 'flame',
  'frosts-chill': 'frost',
  frostsChill: 'frost',
  'hills-tumble': 'shove',
  hillsTumble: 'shove',
  'stones-endurance': 'shieldPlus',
  stonesEndurance: 'shieldPlus',
  'storms-thunder': 'stormBolt',
  stormsThunder: 'stormBolt',

  // Заклинания
  fireball: 'inferno',
  'lightning-bolt': 'forkedBolt',
  shatter: 'shatter',
  web: 'web',
  haste: 'haste',
  'spirit-guardians': 'guardians',
  counterspell: 'counterspell',
  'divine-smite': 'divineSmite',
  'searing-smite': 'searingSmite',
  'lay-on-hands': 'layOnHands',
  'hunters-mark': 'huntersMark',
  entangle: 'entangle',
  'fog-cloud': 'fogCloud',
  goodberry: 'goodberry',
  'eat-berry': 'eatBerry',
  'hail-of-thorns': 'thornRain',
  'shield-of-faith': 'faithShield',
  'fire-bolt': 'fireball',
  fireBolt: 'fireball',
  'burning-hands': 'burningFan',
  burningHands: 'burningFan',
  'scorching-ray': 'flame',
  scorchingRay: 'flame',
  shield: 'shieldPlus',
  'shield-spell': 'shieldPlus',
  shieldSpell: 'shieldPlus',
  'healing-word': 'heartPlus',
  healingWord: 'heartPlus',
  'cure-wounds': 'heartPlus',
  cureWounds: 'heartPlus',
  bless: 'sun',
  'sacred-flame': 'sun',
  sacredFlame: 'sun',
  'magic-missile': 'magicBolt',
  magicMissile: 'magicBolt',
  'guiding-bolt': 'lightning',
  guidingBolt: 'lightning',
  'misty-step': 'mistyStep',
  mistyStep: 'mistyStep',
  'ray-of-frost': 'frost',
  rayOfFrost: 'frost',
  'toll-the-dead': 'ghost',
  tollTheDead: 'ghost',
  grease: 'droplet',
  'hold-person': 'hourglass',
  holdPerson: 'hourglass',
  'spiritual-weapon': 'spectralBlade',
  spiritual_weapon: 'spectralBlade',
  spiritualWeapon: 'spectralBlade',
  spiritualWeaponToken: 'spectralBlade',
  'spiritual-weapon-token': 'spectralBlade',
  spiritualWeaponStrike: 'spectralBlade',
  'spiritual-weapon-strike': 'spectralBlade',
  'spiritual-weapon-attack': 'spectralBlade',
  'eldritch-blast': 'eldritchBlast',
  eldritchBlast: 'eldritchBlast',
  hex: 'hex',
  'armor-of-agathys': 'iceArmor',
  armorOfAgathys: 'iceArmor',
  'hunger-of-hadar': 'voidSphere',
  hungerOfHadar: 'voidSphere',
  'vicious-mockery': 'mockery',
  viciousMockery: 'mockery',
  'hypnotic-pattern': 'spiral',
  hypnoticPattern: 'spiral',
  'faerie-fire': 'faerieFire',
  faerieFire: 'faerieFire',
  moonbeam: 'moonbeam',
  'call-lightning': 'stormBolt',
  callLightning: 'stormBolt',
  'produce-flame': 'handFlame',
  produceFlame: 'handFlame',
  shillelagh: 'oakClub',
  'chromatic-orb': 'prismOrb',
  chromaticOrb: 'prismOrb',
  // Заклинания 3–4 кругов и повторные действия
  'wall-of-fire': 'inferno',
  'ice-storm': 'frost',
  blight: 'skull',
  'vitriolic-sphere': 'droplet',
  banishment: 'voidSphere',
  polymorph: 'paw',
  confusion: 'spiral',
  'phantasmal-killer': 'ghost',
  'black-tentacles': 'web',
  'sickening-radiance': 'sun',
  'storm-sphere': 'stormBolt',
  'storm-sphere-bolt': 'stormBolt',
  'watery-sphere': 'droplet',
  'move-watery-sphere': 'droplet',
  'psychic-lance': 'magicBolt',
  compulsion: 'spiral',
  'redirect-compulsion': 'spiral',
  'dominate-beast': 'crown',
  'charm-monster': 'heart',
  'dimension-door': 'mistyStep',
  'resilient-sphere': 'faithShield',
  'fire-shield': 'flame',
  'death-ward': 'heartPlus',
  'greater-invisibility': 'mask',
  'freedom-of-movement': 'wingedBoot',
  stoneskin: 'armor',
  'shadow-of-moil': 'voidSphere',
  'aura-of-life': 'heartPlus',
  'aura-of-purity': 'sun',
  'aura-of-vitality': 'heartPlus',
  'vitality-pulse': 'heartPlus',
  'fount-of-moonlight': 'moonbeam',
  'conjure-woodland-beings': 'sparkles',
  'conjure-minor-elementals': 'prismOrb',
  'conjure-animals': 'paw',
  'move-conjure-animals': 'paw',
  'guardian-of-faith': 'guardians',
  'summon-aberration': 'voidSphere',
  'summon-elemental': 'inferno',
  'summon-construct': 'shield',
  'summon-beast': 'paw',
  'summon-fey': 'sparkles',
  'summon-undead': 'skull',
  'faithful-hound': 'paw',
  'giant-insect': 'paw',
  'grasping-vine': 'entangle',
  'lash-grasping-vine': 'entangle',
  'control-water': 'droplet',
  'staggering-smite': 'stunningStrike',
  'wrathful-smite': 'ghost',
  'thunderous-smite': 'shatter',
  'shining-smite': 'sun',
  'arcane-eye': 'eye',
  divination: 'star',
  'locate-creature': 'search',
  'hallucinatory-terrain': 'fogCloud',
  'private-sanctum': 'faithShield',
  'stone-shape': 'shatter',

  // Предметы и экипировка
  weapon: 'sword',
  longsword: 'sword',
  shortsword: 'daggers',
  mace: 'sword',
  quarterstaff: 'spectralBlade',
  shortbow: 'bow',
  armor: 'armor',
  'chain-mail': 'armor',
  chainMail: 'armor',
  'chain-shirt': 'armor',
  chainShirt: 'armor',
  'leather-armor': 'armor',
  leatherArmor: 'armor',
  'studded-leather': 'armor',
  studdedLeather: 'armor',
  'mentor-shield': 'shieldPlus',
  mentorShield: 'shieldPlus',
  consumable: 'flask',
  'potion-of-healing': 'flask',
  potionOfHealing: 'flask',
  wondrous: 'ring',
  'ring-of-resolve': 'ring',
  ringOfResolve: 'ring',
  ring: 'ring',
  focus: 'amulet',
  'holy-symbol': 'sun',
  holySymbol: 'sun',
  spellbook: 'book',
  scroll: 'scroll',
  key: 'lock',
  'chest-key': 'lock',
  chestKey: 'lock',
  'trial-seal': 'crown',
  trialSeal: 'crown',
  tool: 'gear',
  'thieves-tools': 'gear',
  thievesTools: 'gear',
  gear: 'bag',
  ammo: 'bow',
  arrows: 'bow',
  bolts: 'bow',
  treasure: 'coin',
  'coin-pouch': 'coin',
  coinPouch: 'coin',

  // Слоты куклы
  head: 'helm',
  cloak: 'cloak',
  body: 'armor',
  hands: 'glove',
  feet: 'boot',
  neck: 'amulet',
  ring1: 'ring',
  ring2: 'ring',
  mainHand: 'sword',
  'main-hand': 'sword',
  offHand: 'shield',
  'off-hand': 'shield',
  ranged: 'bow',

  // Состояния
  status: 'status',
  assisted: 'hand',
  blinded: 'eye',
  charmed: 'heart',
  chilled: 'frost',
  dashing: 'wind',
  deafened: 'warning',
  disengaged: 'boot',
  distracted: 'swirl',
  dodging: 'swirl',
  exhaustion: 'hourglass',
  frightened: 'ghost',
  grappled: 'grapple',
  guided: 'sun',
  hidden: 'mask',
  incapacitated: 'hourglass',
  invisible: 'mask',
  'not-yet-acted': 'hourglass',
  notYetActed: 'hourglass',
  paralyzed: 'hourglass',
  petrified: 'shield',
  poisoned: 'droplet',
  prone: 'downed',
  restrained: 'chain',
  sapped: 'warning',
  slow: 'hourglass',
  slowed: 'hourglass',
  stunned: 'bolt',
  turned: 'burst',
  unconscious: 'downed',
  vexed: 'target',
  banished: 'voidSphere',
  confused: 'spiral',
  compelled: 'spiral',
  dominated: 'crown',
  'resilient-sphere-status': 'faithShield',
  'enclosed-sphere': 'faithShield',
  'watery-sphere-engulfed': 'droplet',
  'vitriolic-burn': 'droplet',
  'enemy-analyzed': 'eye',
  'clairvoyant-link': 'eye',
  'irrational-fear': 'ghost',
  'fire-shield-warm': 'flame',
  'fire-shield-chill': 'frost',
  'divination-omen': 'star',
  'world-tree-rooted': 'entangle',
};

const toKebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

export type IconTone =
  'martial' | 'fire' | 'radiant' | 'arcane' | 'frost' | 'heal' | 'defense' | 'mobility' | 'stealth' | 'potion';

const GLYPH_TONE: Partial<Record<GlyphName, IconTone>> = {
  inferno: 'fire',
  forkedBolt: 'frost',
  shatter: 'arcane',
  web: 'stealth',
  haste: 'mobility',
  guardians: 'radiant',
  counterspell: 'arcane',
  divineSmite: 'radiant',
  searingSmite: 'fire',
  layOnHands: 'heal',
  huntersMark: 'potion',
  entangle: 'heal',
  fogCloud: 'frost',
  goodberry: 'potion',
  eatBerry: 'heal',
  thornRain: 'martial',
  faithShield: 'defense',
  sword: 'martial',
  bow: 'martial',
  daggers: 'martial',
  fist: 'martial',
  trip: 'martial',
  riposte: 'martial',
  shove: 'martial',
  grapple: 'martial',
  crosshair: 'martial',
  target: 'martial',
  flame: 'fire',
  fireball: 'fire',
  burningFan: 'fire',
  burst: 'fire',
  sun: 'radiant',
  lightning: 'radiant',
  bolt: 'radiant',
  star: 'radiant',
  magicBolt: 'arcane',
  mistyStep: 'arcane',
  sparkles: 'arcane',
  spectralBlade: 'arcane',
  ghost: 'arcane',
  hourglass: 'arcane',
  frost: 'frost',
  droplet: 'frost',
  heartPlus: 'heal',
  heart: 'heal',
  hand: 'heal',
  shield: 'defense',
  shieldPlus: 'defense',
  dodge: 'defense',
  armor: 'defense',
  wingedBoot: 'mobility',
  disengage: 'mobility',
  leap: 'mobility',
  boot: 'mobility',
  wind: 'mobility',
  stealth: 'stealth',
  mask: 'stealth',
  eye: 'stealth',
  flask: 'potion',
  potion: 'potion',
  throwPotion: 'potion',
  rage: 'fire',
  recklessAttack: 'martial',
  lute: 'radiant',
  paw: 'heal',
  flurry: 'martial',
  zenShield: 'defense',
  windStep: 'mobility',
  deflect: 'defense',
  stunningStrike: 'radiant',
  innateSorcery: 'arcane',
  quickenedSpell: 'arcane',
  empoweredSpell: 'fire',
  eldritchBlast: 'arcane',
  hex: 'stealth',
  iceArmor: 'frost',
  voidSphere: 'stealth',
  mockery: 'stealth',
  spiral: 'arcane',
  faerieFire: 'radiant',
  moonbeam: 'radiant',
  stormBolt: 'frost',
  handFlame: 'fire',
  oakClub: 'heal',
  prismOrb: 'arcane',
};

export function glyphFor(...keys: (string | undefined)[]): GlyphName | undefined {
  for (const k of keys) {
    if (!k) continue;
    const direct = FALLBACK_GLYPH[k];
    if (direct) return direct;
    const kebab = toKebab(k);
    if (FALLBACK_GLYPH[kebab]) return FALLBACK_GLYPH[kebab];
  }
  return undefined;
}

/**
 * Картинка «в пикселях» (раскладка pixel): уменьшается в canvas `px × px` с постеризацией и растягивается CSS
 * без сглаживания (`image-rendering: pixelated`).
 */
function PixelImg(props: { src: string; px: number; className: string; onError(): void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const failed = useRef(props.onError);
  failed.current = props.onError;
  const { src, px } = props;
  useEffect(() => {
    const img = new Image();
    let live = true;
    img.onload = () => {
      const c = ref.current;
      const g = c?.getContext('2d');
      if (!live || !c || !g) return;
      g.imageSmoothingEnabled = true;
      g.clearRect(0, 0, px, px);
      g.drawImage(img, 0, 0, px, px);
      const data = g.getImageData(0, 0, px, px);
      const step = 255 / 7;
      for (let i = 0; i < data.data.length; i += 4) {
        for (let k = 0; k < 3; k++) data.data[i + k] = Math.round((data.data[i + k] ?? 0) / step) * step;
      }
      g.putImageData(data, 0, 0);
    };
    img.onerror = () => live && failed.current();
    img.src = src;
    return () => {
      live = false;
    };
  }, [src, px]);
  return <canvas ref={ref} className={`${props.className} is-pixel`} width={px} height={px} aria-hidden />;
}

/** Иконка действия, предмета или состояния. `kind` — запасной ключ для глифа (вид предмета, слот, id действия). */
export function ArtIcon(props: { icon?: string | undefined; kind?: string; label: string; className?: string }) {
  const art = useArt();
  // The pack reuses Cure Wounds, Goodberry and Shield art for these actions.
  // Prefer their own glyphs even when the shared bitmap is available.
  const action = props.kind && toKebab(props.kind);
  // Core Heightened Spell shares Empowered Spell's bitmap; distinguish the
  // save penalty from the damage reroll in the same metamagic row.
  const key =
    action === 'lay-on-hands' ||
    action === 'eat-berry' ||
    action === 'shield-of-faith' ||
    action === 'core-heightened-spell' ||
    action === 'core-careful-spell'
      ? action
      : props.icon;
  const normalizedKey = key ? toKebab(key) : undefined;
  // Skip the cold-blue shield-spell raster so Shield reactions match the warm gold/bronze HUD.
  const url = normalizedKey === 'shield-of-faith' || normalizedKey === 'shield-spell' ? undefined : art.icon(key);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const broken = !!url && failedUrl === url;
  const cls = props.className ? `lp-icon ${props.className}` : 'lp-icon';
  if (url && !broken) {
    if (art.pixelate) return <PixelImg src={url} px={20} className={cls} onError={() => setFailedUrl(url)} />;
    return <img className={cls} src={url} alt="" draggable={false} onError={() => setFailedUrl(url)} />;
  }
  const g = glyphFor(key, props.kind) ?? 'sparkles';
  const tone = GLYPH_TONE[g] ?? 'defense';
  return (
    <span className={`${cls} lp-icon--fallback is-tone-${tone}`} data-icon-tone={tone} aria-hidden>
      <Glyph name={g} />
    </span>
  );
}

/** Портрет существа (стиль — из `ArtProvider`), для призыва/духовного оружия — иконка вместо монограммы. */
export function PortraitImg(props: {
  portrait?: string | undefined;
  name: string;
  className?: string;
  isSummon?: boolean;
  fallbackIcon?: string | undefined;
}) {
  const art = useArt();
  const url = art.portrait(props.portrait);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const broken = !!url && failedUrl === url;
  const cls = props.className ? `lp-portrait-img ${props.className}` : 'lp-portrait-img';
  if (url && !broken) {
    if (art.pixelate) return <PixelImg src={url} px={36} className={cls} onError={() => setFailedUrl(url)} />;
    return <img className={cls} src={url} alt="" draggable={false} onError={() => setFailedUrl(url)} />;
  }
  const candidateIcon = props.fallbackIcon ?? props.portrait;
  const useIcon =
    props.portrait === 'spiritual-weapon' ||
    props.fallbackIcon === 'spiritual-weapon' ||
    Boolean(props.isSummon && candidateIcon && art.icon(candidateIcon));
  if (useIcon && candidateIcon) {
    return (
      <span className={`${cls} lp-portrait-img--fallback lp-portrait-img--icon`}>
        <ArtIcon icon={candidateIcon} kind={candidateIcon} label={props.name} className="lp-portrait-icon" />
      </span>
    );
  }
  return (
    <span className={`${cls} lp-portrait-img--fallback`} aria-hidden>
      <span className="lp-monogram">{props.name.slice(0, 1)}</span>
    </span>
  );
}
