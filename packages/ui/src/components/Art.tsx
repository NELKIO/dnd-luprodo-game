/**
 * Картинки по ключам ассетов с аккуратной заменой: нет арта — плитка с узнаваемым SVG-глифом (без буквенных монограмм).
 */
import { useEffect, useRef, useState } from 'react';
import { useArt } from '../art';
import { Glyph, type GlyphName } from './Glyph';

const FALLBACK_GLYPH: Record<string, GlyphName> = {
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
  dash: 'wind',
  'cunning-dash': 'wind',
  cunningDash: 'wind',
  disengage: 'boot',
  'cunning-disengage': 'boot',
  cunningDisengage: 'boot',
  dodge: 'swirl',
  help: 'hand',
  'help-revive': 'heartPlus',
  helpRevive: 'heartPlus',
  shove: 'push',
  'shove-bonus': 'push',
  shoveBonus: 'push',
  hide: 'mask',
  'cunning-hide': 'mask',
  cunningHide: 'mask',
  jump: 'leap',
  'jump-bonus': 'leap',
  jumpBonus: 'leap',
  throw: 'target',
  grapple: 'grapple',
  'escape-grapple': 'grapple',
  escapeGrapple: 'grapple',
  'drink-potion': 'flask',
  drinkPotion: 'flask',
  'steady-aim': 'crosshair',
  steadyAim: 'crosshair',
  'trip-attack': 'daggers',
  tripAttack: 'daggers',
  'precision-attack': 'crosshair',
  precisionAttack: 'crosshair',
  parry: 'shieldPlus',
  riposte: 'daggers',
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

  // Заклинания
  'fire-bolt': 'flame',
  fireBolt: 'flame',
  'burning-hands': 'flame',
  burningHands: 'flame',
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
  'misty-step': 'sparkles',
  mistyStep: 'sparkles',
  'ray-of-frost': 'frost',
  rayOfFrost: 'frost',
  'toll-the-dead': 'ghost',
  tollTheDead: 'ghost',
  grease: 'droplet',
  'hold-person': 'hourglass',
  holdPerson: 'hourglass',
  'spiritual-weapon': 'spectralBlade',
  spiritualWeapon: 'spectralBlade',
  'spiritual-weapon-attack': 'spectralBlade',
  spiritualWeaponAttack: 'spectralBlade',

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
  slowed: 'hourglass',
  stunned: 'bolt',
  turned: 'burst',
  unconscious: 'downed',
  vexed: 'target',
};

const toKebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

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
  const url = art.icon(props.icon);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const broken = !!url && failedUrl === url;
  const cls = props.className ? `lp-icon ${props.className}` : 'lp-icon';
  if (url && !broken) {
    if (art.pixelate) return <PixelImg src={url} px={20} className={cls} onError={() => setFailedUrl(url)} />;
    return <img className={cls} src={url} alt="" draggable={false} onError={() => setFailedUrl(url)} />;
  }
  const g = glyphFor(props.icon, props.kind) ?? 'sparkles';
  return (
    <span className={`${cls} lp-icon--fallback`} aria-hidden>
      <Glyph name={g} />
    </span>
  );
}

/** Портрет существа (стиль — из `ArtProvider`), иначе монограмма. */
export function PortraitImg(props: { portrait?: string | undefined; name: string; className?: string }) {
  const art = useArt();
  const url = art.portrait(props.portrait);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const broken = !!url && failedUrl === url;
  const cls = props.className ? `lp-portrait-img ${props.className}` : 'lp-portrait-img';
  if (url && !broken) {
    if (art.pixelate) return <PixelImg src={url} px={36} className={cls} onError={() => setFailedUrl(url)} />;
    return <img className={cls} src={url} alt="" draggable={false} onError={() => setFailedUrl(url)} />;
  }
  return (
    <span className={`${cls} lp-portrait-img--fallback`} aria-hidden>
      <span className="lp-monogram">{props.name.slice(0, 1)}</span>
    </span>
  );
}
