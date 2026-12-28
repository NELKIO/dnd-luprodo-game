import type { ActionId, ContentBundle, EntityId, GameEvent, GameState } from '@luprodo/rules';

export const BEAT_TIMING = { enterMs: 80, eyesMs: 190, releaseMs: 265, durationMs: 460 } as const;
const priority = { bossFinish: 130, reaction: 120, smite: 115, greatSpell: 110, crit: 100 } as const;
export type BeatProfile = keyof typeof priority;
export interface BeatPlan {
  id: string;
  profile: BeatProfile;
  actor: EntityId;
  target?: EntityId;
  anchorSeq: number;
  declaredSeq?: number;
  action?: ActionId;
  level?: number;
  crit?: boolean;
  smite?: boolean;
  priority: number;
  timing: typeof BEAT_TIMING;
}
export interface BeatContext {
  content?: Pick<ContentBundle, 'actions'>;
  state?: Readonly<GameState>;
}

type EventOf<T extends GameEvent['t']> = Extract<GameEvent, { t: T }>;

/** A revision replaces the roll in place, retaining the final event's identity for notifyImpact. */
export function finalRolls(events: readonly GameEvent[]): GameEvent[] {
  const result: GameEvent[] = [];
  const at = new Map<string, number>();
  for (const e of events) {
    if (e.t === 'roll' && e.roll.id) {
      const index = at.get(e.roll.id);
      if (index !== undefined) {
        result[index] = e;
        continue;
      }
      at.set(e.roll.id, result.length);
    }
    result.push(e);
  }
  return result;
}

/** Exclusive end, also for the undeclared prefix of a resumed operation. */
export function splitActionGroup(events: readonly GameEvent[], start: number): number {
  let j = start + 1;
  for (; j < events.length; j++) {
    const e = events[j] as GameEvent;
    if (
      e.t === 'actionDeclared' ||
      e.t === 'turnEnded' ||
      e.t === 'turnStarted' ||
      e.t === 'roundStarted' ||
      e.t === 'combatEnded' ||
      e.t === 'legendaryAction' ||
      e.t === 'fieldResolved' ||
      (e.t === 'moved' && e.kind !== 'forced' && e.kind !== 'teleport')
    )
      break;
  }
  return j;
}

const defenses = new Set([
  'shield',
  'initiateShield',
  'shieldDeflect',
  'counterspell',
  'countercharm',
  'cuttingWords',
  'parry',
  'astralParry',
  'maneuverParry',
  'defensiveDuelist',
  'heavyArmorMaster',
  'deflectAttacks',
  'uncannyDodge',
  'shadowyDodge',
  'interception',
  'protection',
  'gloriousDefense',
  'wardingFlare',
  'projectedWard',
  'arcaneWard',
  'legendaryResistance',
  'stonesEndurance',
  'illusorySelf',
  'valorDefense',
  'personalField',
  'relentlessEndurance',
]);

export function beatVisible(state: Readonly<GameState>, id: EntityId): boolean {
  const actor = state.entities[id];
  return (
    !!actor &&
    !actor.fled &&
    !actor.statuses.some((s) => s.statusId === 'banished' || s.statusId === 'maze') &&
    (actor.faction === 'party' || !actor.statuses.some((s) => s.statusId === 'hidden' || s.statusId === 'invisible'))
  );
}

/** Select one proven contact. Never infer a cast from slot spend, nor a boss from current combat state. */
export function planBeats(packet: readonly GameEvent[], context: BeatContext = {}): BeatPlan | undefined {
  const { state, content } = context;
  if (state?.pendingReaction || packet.at(-1)?.t === 'reactionPrompt') return;
  const events = finalRolls(packet);
  let best: BeatPlan | undefined;
  const offer = (
    profile: BeatProfile,
    actor: EntityId,
    anchorSeq: number,
    target?: EntityId,
    extra?: Pick<BeatPlan, 'action' | 'declaredSeq' | 'level' | 'crit' | 'smite'>,
    idSeq = anchorSeq,
  ) => {
    if (best && best.priority >= priority[profile]) return;
    if (state && (!beatVisible(state, actor) || (target && !beatVisible(state, target)))) return;
    best = {
      id: `${profile}:${idSeq}`,
      profile,
      actor,
      ...(target && { target }),
      anchorSeq,
      ...extra,
      priority: priority[profile],
      timing: BEAT_TIMING,
    };
  };
  for (let start = 0, end: number; start < events.length; start = end) {
    end = splitActionGroup(events, start);
    const first = events[start];
    const decl = first?.t === 'actionDeclared' ? first : undefined;
    let attack: EventOf<'roll'> | undefined;
    let cast: EventOf<'castCommitted'> | undefined;
    const blows = new Map<number, { damage: EventOf<'damage'>; crit: boolean; smite: boolean }>();
    for (const e of events.slice(start, end)) {
      if (e.t === 'reactionUsed' && (defenses.has(e.reaction) || /^bastionShield\d+$/.test(e.reaction))) {
        offer('reaction', e.who, e.seq, decl?.actor);
      }
      if (e.t === 'castCommitted') {
        if (decl && (decl.seq !== e.declaredSeq || decl.actor !== e.actor || decl.action !== e.action)) continue;
        if (e.declaredSeq >= e.seq || (!decl && e.declaredSeq >= (packet[0]?.seq ?? 0))) continue;
        const def = content?.actions[e.action];
        if (def && !def.spell) continue;
        cast = e;
      }
      if (e.t === 'roll' && e.roll.kind === 'attack') attack = e;
      if (e.t === 'damage' && e.source && e.amount > 0 && e.resisted !== 'immune') {
        const roll = attack?.roll;
        const matches = roll && roll.who === e.source && (!roll.against || roll.against === e.target);
        const crit = matches ? roll.outcome === 'critSuccess' : e.crit;
        const smite =
          cast?.action === 'divineSmite' &&
          cast.actor === e.source &&
          (!decl?.targets.entities?.length || decl.targets.entities.includes(e.target));
        blows.set(e.seq, { damage: e, crit, smite });
        if (crit)
          offer('crit', e.source, e.seq, e.target, decl && { declaredSeq: decl.seq }, matches ? attack?.seq : e.seq);
        if (smite && cast)
          offer('smite', e.source, e.seq, e.target, {
            action: cast.action,
            declaredSeq: cast.declaredSeq,
            level: cast.level,
          });
      }
      if (e.t === 'life' && e.state === 'dead' && e.finisher?.owner) {
        const blow = blows.get(e.finisher.damageSeq);
        if (
          !blow ||
          blow.damage.target !== e.who ||
          blow.damage.source !== e.finisher.source ||
          blow.damage.seq >= e.seq ||
          blow.damage.source === e.who ||
          (blow.damage.hpLost ?? 0) <= 0
        )
          continue;
        offer('bossFinish', e.finisher.source, blow.damage.seq, e.who, {
          ...(decl && { declaredSeq: decl.seq }),
          ...(blow.crit && { crit: true }),
          ...(blow.smite && { smite: true }),
        });
      }
    }
    if (!cast || cast.action === 'divineSmite') continue;
    const level = decl?.slotLevel ?? (decl && content?.actions[cast.action]?.spell?.level) ?? cast.level;
    if (!(level >= 5 && level <= 9)) continue;
    const hit = [...blows.values()].find((b) => b.damage.seq > cast.seq && b.damage.source === cast.actor)?.damage;
    offer('greatSpell', cast.actor, hit?.seq ?? cast.seq, hit?.target ?? decl?.targets.entities?.[0], {
      action: cast.action,
      declaredSeq: cast.declaredSeq,
      level,
    });
  }
  return best;
}
