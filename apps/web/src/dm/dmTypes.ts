import type { Lang } from '@luprodo/ui';
import { CONDITIONS } from '../creator/sheetSession';
import { hubT } from '../i18n/hubT';
import { type DiceRoll, sanitizeDice } from './dice';
import { type Handout, publicHandout } from './spotlight';
import { tickConditions } from './tabletopTracker';

export const MAX_PARTICIPANTS = 12;
export const CAPTIONS = ['attack', 'save', 'check', 'initiative', 'str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
export type Caption = (typeof CAPTIONS)[number];
export type PublicRoll = { caption: Caption; kept: number; total: number };
export type Vitality = 'healthy' | 'wounded' | 'bloodied' | 'critical' | 'down';
export type Badge = (typeof CONDITIONS)[number];
export type CaptionedDice = DiceRoll & { caption: Caption };
export type Participant = {
  publicId: string;
  name: string;
  alias: string;
  revealed: boolean;
  hidden: boolean;
  portrait?: string;
  showPortrait: boolean;
  initiative: number;
  monster?: boolean;
  dexMod?: number;
  tempHp?: number;
  concentrating?: boolean;
  saves?: number[];
  turns?: number;
  expires?: Partial<Record<Badge, number>>;
  hp: number;
  maxHp: number;
  ac: number;
  visibleBadges: Badge[];
  note: string;
};
export interface DeskState {
  lang: Lang;
  revision: number;
  round: number;
  active: string | null;
  participants: Participant[];
  history: (PublicRoll & { id: number })[];
  revealedRoll: PublicRoll | null;
  revealedDice?: CaptionedDice;
  handout?: Handout;
  curtain: boolean;
}
export interface PublicFrame {
  revision: number;
  round: number;
  activePublicId?: string;
  rows: {
    publicId: string;
    alias: string;
    portrait?: string;
    vitality: Vitality;
    visibleBadges: Badge[];
  }[];
  revealedRoll?: PublicRoll;
  revealedDice?: CaptionedDice;
  handout?: Handout;
  curtain: boolean;
}

// Not a draft/template id. getRandomValues also works on local HTTP origins.
export function freshId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('');
}
export function newDesk(lang: Lang = 'ru'): DeskState {
  return {
    lang,
    revision: 0,
    round: 1,
    active: null,
    participants: [],
    history: [],
    revealedRoll: null,
    curtain: true,
  };
}
export function participant(name: string, hp = 10, ac = 10, portrait?: string): Participant {
  return {
    publicId: freshId(),
    name,
    alias: '',
    hp,
    maxHp: hp,
    ac,
    initiative: 0,
    visibleBadges: [],
    note: '',
    hidden: false,
    revealed: false,
    showPortrait: false,
    ...(portrait ? { portrait } : {}),
  };
}
export function vitality(hp: number, max: number): Vitality {
  if (hp <= 0) return 'down';
  if (hp * 4 <= max) return 'critical';
  if (hp * 2 <= max) return 'bloodied';
  return hp < max ? 'wounded' : 'healthy';
}
export function aliasFor(desk: DeskState, index: number) {
  return hubT(desk.lang)('ui.dm.stranger', { n: index + 1 });
}
// Even nested fields are copied explicitly: neither a sheet history entry nor its private label goes on the wire.
export function publicRoll(value: unknown): PublicRoll | null {
  if (!value || typeof value !== 'object') return null;
  const { caption, kept, total } = value as PublicRoll;
  if (!CAPTIONS.includes(caption) || !Number.isInteger(kept) || kept < 1 || kept > 20 || !Number.isSafeInteger(total))
    return null;
  return { caption, kept, total };
}
export function buildPublicFrame(desk: DeskState): PublicFrame {
  const frame: PublicFrame = { revision: desk.revision, round: desk.round, rows: [], curtain: desk.curtain };
  if (desk.curtain) return frame;
  const handout = desk.handout && publicHandout(desk.handout);
  if (handout) return { ...frame, handout };
  for (const p of desk.participants) {
    if (p.hidden) continue;
    if (p.publicId === desk.active) frame.activePublicId = p.publicId;
    frame.rows.push({
      publicId: p.publicId,
      alias: (p.revealed && p.name.trim()) || p.alias.trim() || aliasFor(desk, frame.rows.length),
      ...(p.portrait && (p.showPortrait || p.revealed) ? { portrait: p.portrait } : {}),
      vitality: vitality(p.hp, p.maxHp),
      visibleBadges: p.visibleBadges.filter((badge) => CONDITIONS.includes(badge)),
    });
  }
  const roll = publicRoll(desk.revealedRoll);
  if (roll) frame.revealedRoll = roll;
  else if (desk.revealedDice && CAPTIONS.includes(desk.revealedDice.caption)) {
    const { formula, dice, caption } = desk.revealedDice;
    const safe = sanitizeDice(formula, dice);
    if (safe) frame.revealedDice = { ...safe, caption };
  }
  return frame;
}

// Keep the active identity across edits. If it disappears, pass to its visible successor.
export function withParticipants(desk: DeskState, participants: Participant[]): DeskState {
  if (participants.length > MAX_PARTICIPANTS) return desk;
  const visible = participants.filter((p) => !p.hidden);
  const index = desk.participants.findIndex((p) => p.publicId === desk.active);
  const order = [...desk.participants.slice(index), ...desk.participants.slice(0, index)];
  const active = order.find((p) => visible.some((v) => v.publicId === p.publicId)) ?? visible[0];
  return { ...desk, participants, active: active?.publicId ?? null };
}
export function sortInitiative(desk: DeskState): DeskState {
  const participants = [...desk.participants].sort((a, b) => b.initiative - a.initiative);
  return { ...desk, participants, active: participants.find((p) => !p.hidden)?.publicId ?? null };
}
export function moveTied(desk: DeskState, index: number, dir: 1 | -1) {
  const participants = [...desk.participants];
  const a = participants[index];
  const b = participants[index + dir];
  if (!a || !b || a.initiative !== b.initiative) return desk;
  participants[index] = b;
  participants[index + dir] = a;
  return { ...desk, participants };
}
export function stepTurn(desk: DeskState, dir: 1 | -1): DeskState {
  const visible = desk.participants.filter((p) => !p.hidden);
  if (!visible.length) return desk;
  const next = visible.findIndex((p) => p.publicId === desk.active) + dir;
  const round = desk.round + (next < 0 ? -1 : next >= visible.length ? 1 : 0);
  if (round < 1) return desk;
  const active = visible[(next + visible.length) % visible.length]?.publicId ?? null;
  const ended = dir === 1 ? desk.active : active;
  const participants = desk.participants.map((p) => (p.publicId === ended ? tickConditions(p, dir) : p));
  return { ...desk, participants, round, active, revealedRoll: null, revealedDice: undefined };
}
export function revealRoll(desk: DeskState, roll: PublicRoll): DeskState {
  const safe = publicRoll(roll);
  return safe
    ? {
        ...desk,
        revealedRoll: safe,
        revealedDice: undefined,
        handout: undefined,
        history: [{ ...safe, id: (desk.history[0]?.id ?? 0) + 1 }, ...desk.history].slice(0, 12),
      }
    : desk;
}
