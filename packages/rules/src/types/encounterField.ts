import type { ActionId, CreatureTemplateId, EntityId, PropId, Vec3 } from './core';

export const WEATHER_IDS = ['clear', 'rain', 'storm', 'fog', 'sakura', 'eclipse'] as const;
export type WeatherId = (typeof WEATHER_IDS)[number];

/** Half-open rectangle in map metres. */
export interface FieldPatch {
  id: string;
  kind: 'water' | 'exposed' | 'petals' | 'light';
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  floorY: number;
  disabledBy?: PropId;
}

export type DeviceDef =
  | { kind: 'drain'; prop: PropId; patch: string }
  | { kind: 'relay'; prop: PropId; exit: Vec3 }
  | { kind: 'quench'; prop: PropId; anchor: string };

export interface PatternDef {
  id: string;
  action: ActionId;
  anchors: string[];
}

export interface FieldDef {
  weather: WeatherId;
  allowed: WeatherId[];
  patches: FieldPatch[];
  anchors: { id: string; at: Vec3 }[];
  devices: DeviceDef[];
  lair?: { ownerTemplate: CreatureTemplateId; patterns: PatternDef[] };
  stormAction?: ActionId;
}

export interface EncounterFieldOptions {
  weather?: WeatherId;
  /** Concrete spawn/slot, never a template lookup at resolution time. */
  owner?: EntityId;
}

export interface Warning {
  id: string;
  kind: 'lair' | 'storm';
  owner?: EntityId;
  pattern: string;
  action: ActionId;
  anchor: string;
  at: Vec3;
  dueRound: number;
}

export interface FieldState {
  weather: WeatherId;
  owner?: EntityId;
  last20: number;
  warnings: Warning[];
  lastPattern?: string;
  usedRound: Partial<Record<PropId, number>>;
}

/** No array index survives a replay: despawning a summon can splice the order. */
export interface Field20Continuation {
  round: number;
  phase: 'beforeFirst' | 'afterHigh';
  next: 'low' | 'wrap';
  hops: number;
}
