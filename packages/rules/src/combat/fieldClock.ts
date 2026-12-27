import type { Draft } from '../context';
import { legendaryTemplateId } from '../pipeline/declare';
import type { resolveAreaEffects } from '../pipeline/resolve';
import type { PipelineOp, Session } from '../pipeline/session';
import type { Command } from '../types/commands';
import type { ContentBundle } from '../types/content';
import type { EntityId } from '../types/core';
import type { EncounterFieldOptions, FieldState } from '../types/encounterField';
import type { GameEvent } from '../types/events';
import type { GameState } from '../types/state';

export interface InitiativeOptions {
  participants: EntityId[];
  surprised?: EntityId[];
  field?: EncounterFieldOptions;
  encounterId?: string;
}

/** Passive weather and devices alone must not split a shared turn. */
export function hasField20(field: FieldState | undefined): boolean {
  return !!field && (field.owner !== undefined || field.weather === 'storm' || field.weather === 'sakura');
}

export type TurnDraft = Omit<Draft, 'map'> & { map?: Draft['map'] };
export interface EncounterHandlers {
  resolveField20?: (s: GameState, session: Session, out: GameEvent[], resolveAreas: typeof resolveAreaEffects) => void;
  useFieldDevice?: (s: GameState, session: Session, op: Extract<PipelineOp, { t: 'device' }>, out: GameEvent[]) => void;
  onRoundStart?: (d: TurnDraft) => void;
  continueEncounter?: (d: Draft, cmd: Extract<Command, { t: 'continueEncounter' }>) => void;
  campRest?: (d: Draft, cmd: Extract<Command, { t: 'rest' }>) => void;
  queueAfterVictory?: (d: TurnDraft, encounter: string) => void;
}

// Scope extensions to a catalog, not a match or a serializable state. The game facade copies
// the outer bundle for localization but keeps its maps. Independent rules fixtures stay isolated.
const handlers = new WeakMap<ContentBundle['maps'], Readonly<EncounterHandlers>>();
export function registerEncounterHandlers(content: ContentBundle, hooks: EncounterHandlers): void {
  handlers.set(content.maps, Object.freeze({ ...handlers.get(content.maps), ...hooks }));
}
/** Only explicit overrides live here. Built-ins must work on a fresh catalog, even mid-reaction. */
export function encounterHandlers(content: ContentBundle): Readonly<EncounterHandlers> {
  return handlers.get(content.maps) ?? {};
}

/** A renamed simulator slot is not proof of the original template by itself. */
export function matchesFieldOwner(s: GameState, content: ContentBundle, id: EntityId): boolean {
  const c = s.entities[id];
  const lair = content.maps[s.mapId]?.field?.lair;
  if (!c || !lair || c.summon) return false;
  if (c.templateId === lair.ownerTemplate) return true;
  return (
    !!s.scenarioId?.startsWith('battle-sim:') &&
    c.templateId === `battle:${id}` &&
    legendaryTemplateId(c, content) === lair.ownerTemplate
  );
}

export function eligible(s: GameState, id: EntityId): boolean {
  const c = s.entities[id];
  return !!c && !c.fled && c.life.state !== 'dead';
}

export interface AdvancePlan {
  index: number;
  wrapped: boolean;
  /** Boundary in the outgoing round. The incoming round has its own beforeFirst check. */
  field20?: 'low' | 'wrap';
}

/** Walk the raw ring first. A dead entry can carry both a divider and the end of the ring. */
export function planAdvance(s: GameState): AdvancePlan | undefined {
  const b = s.combat;
  if (!b) return;
  const pending = hasField20(b.field) && b.field?.last20 !== b.round;
  let field20: AdvancePlan['field20'];
  let wrapped = false;
  let index = b.index;
  for (let i = 0; i < b.order.length; i++) {
    index = (index + 1) % b.order.length;
    const entry = b.order[index];
    if (!entry) return;
    if (!wrapped && pending && !field20) {
      if (index === 0) field20 = 'wrap';
      else if (entry.initiative < 20) field20 = 'low';
    }
    if (index === 0) wrapped = true;
    if (eligible(s, entry.entityId)) return { index, wrapped, ...(field20 ? { field20 } : {}) };
  }
}
