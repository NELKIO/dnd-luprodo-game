import type { GameSession } from '@luprodo/game';
import type { CompiledMap, GameEvent, GameState } from '@luprodo/rules';
import * as THREE from 'three';
import { fieldSetDressing } from './fieldSetDressing';
import { fieldTelegraphs } from './fieldTelegraphs';
import { fieldWeather } from './fieldWeather';

export interface FieldLayer {
  sync(state: Readonly<GameState>): void;
  update(dt: number): void;
  onImpact(events: readonly GameEvent[]): void;
  dispose(): void;
}

/** A seek replaces all transient effects. Normal presentation only advances on explicit facts. */
export function createFieldLayer({
  map,
  session,
  root,
  quality,
  reducedMotion = () => false,
}: {
  map: CompiledMap;
  session: GameSession;
  root: THREE.Object3D;
  quality: 'low' | 'high';
  reducedMotion?: () => boolean;
}): FieldLayer {
  if (!map.def.field) return { sync() {}, update() {}, onImpact() {}, dispose() {} };
  const group = new THREE.Group();
  group.name = 'field';
  root.add(group);
  const dressing = fieldSetDressing(group, map);
  const weather = fieldWeather(group, map, session, quality === 'high');
  const warnings = fieldTelegraphs(group, session);
  let disposed = false;
  function environment(state: Readonly<GameState>) {
    weather.sync(state);
    dressing.sync(state);
  }
  function sync(state: Readonly<GameState>) {
    if (disposed) return;
    environment(state);
    warnings.sync(state.mode === 'combat' ? (state.combat?.field?.warnings ?? []) : []);
  }
  function onImpact(events: readonly GameEvent[]) {
    if (disposed) return;
    warnings.onImpact(events, reducedMotion());
    if (
      events.some(
        (e) =>
          e.t === 'prop' ||
          e.t === 'roundStarted' ||
          e.t === 'fieldStarted' ||
          e.t === 'combatEnded' ||
          e.t === 'flag' ||
          e.t === 'dialogue',
      )
    )
      environment(session.getState());
  }
  return {
    sync,
    onImpact,
    update(dt) {
      if (disposed) return;
      const elapsed = reducedMotion() ? 0 : dt;
      weather.update(elapsed);
      dressing.update(elapsed);
      warnings.update(dt);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      group.removeFromParent();
      weather.dispose();
      dressing.dispose();
      warnings.dispose();
    },
  };
}
