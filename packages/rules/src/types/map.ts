/**
 * Карта (контракты §6): `MapDef` в данных → `CompiledMap` (A3, `spatial/compileMap`).
 */
import type { LocKey, PropId, Vec2, Vec3 } from './core';
import type { FieldDef } from './encounterField';
import type { Creature, PropState } from './state';

export type InteractKind = 'open' | 'loot' | 'pickLock' | 'climb' | 'use';

export interface MapBrush {
  id: string;
  kind: 'floor' | 'platform' | 'ramp' | 'stairs' | 'wall' | 'pillar' | 'block' | 'rubble';
  min: Vec3;
  max: Vec3;
  rotY?: 0 | 90 | 180 | 270;
  material: string;
  tags?: string[];
}

export interface MapProp {
  id: PropId;
  /** chest, barrel_oil, torch, door, ladder, statue, brazier, banner, crate, debris… */
  kind: string;
  pos: Vec3;
  rotY: number;
  blocks?: { min: Vec3; max: Vec3 };
  interact?: InteractKind[];
  state?: PropState;
  hazardOnBreak?: string;
  lockDc?: number;
  lootTable?: string;
}

export interface MapSpawn {
  id: string;
  entityTemplate: string;
  pos: Vec3;
  facing: number;
  faction: Creature['faction'];
  hidden?: boolean;
}

export interface MapZone {
  id: string;
  kind: 'trigger' | 'exit' | 'cameraBounds';
  poly: Vec2[];
}

export interface MapDef {
  field?: FieldDef;
  id: string;
  name: LocKey;
  size: { w: number; d: number };
  cell: 0.5;
  /** Absolute underside of the roof in metres; omitted for open sky. */
  ceilingY?: number;
  brushes: MapBrush[];
  props: MapProp[];
  spawns: MapSpawn[];
  zones: MapZone[];
  lighting: { timeOfDay: 'dawn' | 'day' | 'dusk' | 'night'; sunDir?: Vec3; fog?: number; mood?: string };
  climbLinks?: { from: Vec3; to: Vec3; kind: 'ladder' | 'jump' }[];
}

export type CoverLevel = 'half' | 'threeQuarters' | 'full';

export interface CompiledMap {
  def: MapDef;
  height: Float32Array;
  walkable: Uint8Array;
  cols: number;
  rows: number;
  blockers: { min: Vec3; max: Vec3; cover: CoverLevel; propId?: PropId }[];
}
