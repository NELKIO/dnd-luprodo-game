import { evaluateCondition } from '../conditions/evaluate';
import { activeStatusIds, relationOf } from '../conditions/predicates';
import { tempHpEffect } from '../effects/handlers/tempHp';
import { emit } from '../events/emit';
import { toMeters } from '../math/abilities';
import { isBanished, isEnclosedSphere } from '../modifiers/collect';
import type { resolveAreaEffects } from '../pipeline/resolve';
import type { Session } from '../pipeline/session';
import { EPS, lineOfSightFn } from '../pipeline/targets';
import { distanceToPoint, flatDistance, footprintRadius } from '../spatial/footprint';
import { groundHeightAt } from '../spatial/height';
import { mapView } from '../spatial/mapView';
import { canLand, findPath } from '../spatial/nav';
import type { ContentBundle } from '../types/content';
import type { Vec3 } from '../types/core';
import type { FieldDef, Warning } from '../types/encounterField';
import type { GameEvent } from '../types/events';
import type { CompiledMap } from '../types/map';
import type { Creature, GameState } from '../types/state';
import { fieldAt, previewWarning } from './fieldQueries';

export function cancelLostOwner(s: GameState, out: GameEvent[]) {
  const field = s.combat?.field;
  if (!field?.owner || !field.warnings.length) return;
  const owner = s.entities[field.owner];
  if (owner && !owner.fled && owner.life.state !== 'dead') return;
  field.warnings = field.warnings.filter((w) => {
    if (w.kind !== 'lair') return true;
    emit(s, out, { t: 'fieldCancelled', id: w.id, reason: owner?.fled ? 'fled' : 'dead' });
    return false;
  });
}

function activeOwner(s: GameState, content: ContentBundle) {
  const id = s.combat?.field?.owner;
  const c = id && s.entities[id];
  if (
    !c ||
    c.fled ||
    c.life.state !== 'alive' ||
    isBanished(s, c, content) ||
    isEnclosedSphere(s, c, content) ||
    activeStatusIds(c, content, s).has('incapacitated')
  )
    return;
  return c;
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const directions = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [Math.SQRT1_2, Math.SQRT1_2],
  [-Math.SQRT1_2, Math.SQRT1_2],
  [Math.SQRT1_2, -Math.SQRT1_2],
  [-Math.SQRT1_2, -Math.SQRT1_2],
] as const;

/** Test terrain, not transient occupants: nobody can make the director target a hidden creature by blocking a door. */
function hasExit(map: CompiledMap | undefined, zones: Warning[], radius: number, pos: Vec3, size: Creature['size']) {
  if (!map) return true;
  const body = footprintRadius(size);
  for (const step of [radius + body + 0.5, 5.75]) {
    if (step > 6) continue;
    for (const [dx, dz] of directions) {
      const x = pos.x + dx * step,
        z = pos.z + dz * step;
      const dest = { x, z, y: groundHeightAt(map, x, z) };
      if (!canLand(map, dest, body) || zones.some((w) => distanceToPoint({ pos: dest, size }, w.at) <= radius + EPS))
        continue;
      const path = findPath(map, pos, dest, { radius: body });
      if (path && path.length <= 6 + EPS) return true;
    }
  }
  return false;
}

interface Choice {
  zones: Warning[];
  score: number;
  victims: Set<string>;
}
function schedule(
  s: GameState,
  session: Session,
  def: FieldDef,
  round: number,
  owner: Creature | undefined,
): Warning[] {
  const { content } = session;
  const field = s.combat?.field;
  if (!field) return [];
  const disabled = new Set(
    def.devices.flatMap((d) => (d.kind === 'quench' && s.props[d.prop]?.active ? [d.anchor] : [])),
  );
  const anchors = def.anchors.filter((a) => !disabled.has(a.id)).sort((a, b) => compare(a.id, b.id));
  const map = session.map && mapView(session.map, s);
  const dueRound = round + 1;
  if (field.weather === 'storm' && round % 2 === 1) {
    const action = def.stormAction;
    const t = action && content.actions[action]?.targeting;
    if (!action || !t || t.type !== 'area') return [];
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[((round - 1) / 2 + i) % anchors.length];
      if (!a) continue;
      const zone: Warning = {
        id: '',
        kind: 'storm',
        action,
        pattern: 'storm',
        anchor: a.id,
        at: { ...a.at },
        dueRound,
      };
      if (hasExit(map, [zone], toMeters(t.size), a.at, 'medium')) return [zone];
    }
    return [];
  }
  if (!owner || !def.lair) return [];
  const los = lineOfSightFn(s, map);
  const visible = new Set(
    Object.values(s.entities)
      .filter(
        (c) =>
          c.life.state === 'alive' &&
          !c.fled &&
          relationOf(owner, c) === 'enemy' &&
          evaluateCondition(
            { p: 'canSee', who: 'self', target: 'target' },
            { state: s, content, roles: { self: owner.id, target: c.id }, ...(los ? { lineOfSight: los } : {}) },
            'fast',
          ).ok,
      )
      .map((c) => c.id),
  );
  const choices: Choice[] = [];
  for (const pattern of def.lair.patterns) {
    const t = content.actions[pattern.action]?.targeting;
    if (t?.type !== 'area') continue;
    const radius = toMeters(t.size);
    const nodes = anchors.filter((a) => pattern.anchors.includes(a.id));
    const candidates = nodes.map((a) => {
      const zone: Warning = {
        id: '',
        kind: 'lair',
        owner: owner.id,
        action: pattern.action,
        pattern: pattern.id,
        anchor: a.id,
        at: { ...a.at },
        dueRound,
      };
      const hits = previewWarning(s, content, map, zone).targets.filter(
        (id) => visible.has(id) || s.entities[id]?.faction === owner.faction,
      );
      return { zone, hits };
    });
    for (const [i, a] of candidates.entries()) {
      const add = (zones: Warning[], victims: Set<string>) => {
        const score = [...victims].reduce((n, id) => n + (visible.has(id) ? 2 : -1), 0);
        choices.push({ zones, score, victims });
      };
      add([a.zone], new Set(a.hits));
      // Large spheres are single strikes. Small paired seals share a single save packet.
      if (radius > 1.5 + EPS) continue;
      for (const b of candidates.slice(i + 1)) {
        if (flatDistance(a.zone.at, b.zone.at) < 2 * radius - EPS) continue;
        add([a.zone, b.zone], new Set([...a.hits, ...b.hits]));
      }
    }
  }
  const first = (choice: Choice) => choice.zones[0] as Warning;
  const cyclic = (w: Warning) =>
    (anchors.findIndex((a) => a.id === w.anchor) -
      (field.weather === 'storm' ? round / 2 : round) +
      1 +
      round * anchors.length) %
    anchors.length;
  choices.sort((a, b) => {
    const x = first(a),
      y = first(b);
    return (
      Number(x.pattern === field.lastPattern) - Number(y.pattern === field.lastPattern) ||
      (visible.size ? b.score - a.score : cyclic(x) - cyclic(y)) ||
      compare(x.pattern, y.pattern) ||
      b.zones.length - a.zones.length ||
      compare(x.anchor, y.anchor) ||
      compare(a.zones[1]?.anchor ?? '', b.zones[1]?.anchor ?? '')
    );
  });
  for (const { zones, victims } of choices) {
    const t = content.actions[(zones[0] as Warning).action]?.targeting;
    if (t?.type !== 'area') continue;
    const r = toMeters(t.size);
    if (
      zones.every((w) => hasExit(map, zones, r, w.at, 'medium')) &&
      [...victims].every((id) => {
        const c = s.entities[id];
        return !c || hasExit(map, zones, r, c.pos, c.size);
      })
    )
      return zones;
  }
  return [];
}

/** last20 and replay are owned by runOp. Never nest another operation in this handler. */
export function resolveField20(
  s: GameState,
  session: Session,
  out: GameEvent[],
  resolveAreas: typeof resolveAreaEffects,
) {
  const b = s.combat;
  const field = b?.field;
  const { content } = session;
  const def = content.maps[s.mapId]?.field;
  if (!b || !field || !def) return;
  cancelLostOwner(s, out);
  const owner = activeOwner(s, content);
  const due = field.warnings.filter((w) => w.dueRound <= b.round);
  field.warnings = field.warnings.filter((w) => w.dueRound > b.round);
  const sky = field.weather === 'storm' && b.round % 2 === 0;
  const volley: Warning[] = [];
  for (const w of due) {
    const first = volley[0];
    if (
      (sky ? w.kind !== 'storm' : w.kind !== 'lair' || !owner || w.owner !== owner.id) ||
      (first && (w.pattern !== first.pattern || w.dueRound !== first.dueRound || w.action !== first.action))
    ) {
      emit(s, out, { t: 'fieldCancelled', id: w.id, reason: 'inactive' });
      continue;
    }
    volley.push(w);
    emit(s, out, { t: 'fieldResolved', id: w.id, kind: w.kind, action: w.action, at: { ...w.at } });
  }
  const strike = volley[0];
  if (strike)
    resolveAreas(
      s,
      session,
      {
        action: strike.action,
        centers: volley,
        ...(strike.owner !== undefined ? { sourceId: strike.owner, exclude: strike.owner } : {}),
      },
      out,
    );
  if (field.weather === 'sakura')
    for (const { entityId } of b.order) {
      const c = s.entities[entityId];
      if (c?.life.state === 'alive' && c.hp.current > 0 && fieldAt(s, content, c, c.pos).petals)
        tempHpEffect(s, { e: 'tempHp', amount: 3 }, { roles: { target: c.id } }, content, out);
    }
  for (const w of schedule(s, session, def, b.round, activeOwner(s, content))) {
    if (w.kind === 'lair') field.lastPattern = w.pattern;
    w.id = String(s.seq + 1);
    emit(s, out, { t: 'fieldWarning', warning: { ...w, at: { ...w.at } } });
    field.warnings.push(w);
  }
}
