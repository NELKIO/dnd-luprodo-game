import type { CompiledMap } from '../types/map';
import type { GameState } from '../types/state';
import { compileMap } from './compileMap';
import { stonePanel } from './walls';

// Кэш по исходной карте, а не по черновику: состояние меняется и внутри операции (цепной взрыв).
const roots = new WeakMap<CompiledMap, CompiledMap>();
const views = new WeakMap<CompiledMap, Map<string, CompiledMap>>();

/** Перерастеризация только при смене набора препятствий. Так пересекающиеся боксы и стены сохраняют свои клетки. */
export function mapView(
  map: CompiledMap,
  state: Pick<GameState, 'props'> & Partial<Pick<GameState, 'hazards'>>,
): CompiledMap {
  const base = roots.get(map) ?? map;
  const changes = new Map<string, boolean>();
  for (const p of base.def.props) {
    if (!p.blocks) continue;
    const st = state.props[p.id];
    if (!st) continue;
    const door = /door|gate/.test(p.kind) || st.passableWhenOpen === true;
    const before = !!(p.state?.destroyed || (p.state?.open && /door|gate/.test(p.kind)));
    const after = !!((st.destroyed ?? p.state?.destroyed) || (door && (st.open ?? p.state?.open)));
    if (before !== after) changes.set(p.id, after);
  }
  const panels = state.hazards?.flatMap((h) => stonePanel(h) ?? []) ?? [];
  if (!changes.size && !panels.length) return base;
  const key = JSON.stringify([[...changes], panels]);
  const cache = views.get(base) ?? new Map<string, CompiledMap>();
  const hit = cache.get(key);
  if (hit) return hit;
  const view = compileMap({
    ...base.def,
    props: base.def.props.map((p) =>
      changes.has(p.id) ? { ...p, state: { ...p.state, destroyed: changes.get(p.id) === true, open: false } } : p,
    ),
  });
  // Геймплей читает исходные определения; runtime-состояние всегда берётся из GameState.
  view.def = panels.length ? { ...base.def, props: [...base.def.props, ...panels] } : base.def;
  if (cache.size >= 16) cache.clear();
  cache.set(key, view);
  views.set(base, cache);
  roots.set(view, base);
  return view;
}
