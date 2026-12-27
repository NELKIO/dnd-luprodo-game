import { type CoverDegree, canLand, coverBetween, OCCUPANT_RADIUS } from '@luprodo/rules';
import { Glyph } from '@luprodo/ui';
import { memo, type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import type { EditorText } from '../i18n/mapEditorLoc';
import {
  type Analysis,
  type Brush,
  type EditorMap,
  type Mirror,
  mirroredCells,
  openTile,
  paintCells,
  type Tile,
  tilePoint,
} from './editorModel';

const tileKey = (i: number, w: number) => `${i % w}:${Math.floor(i / w)}`;
const S = 40;
const ground = { academy: '#89674b', throne: '#736177', forest: '#476448', road: '#6c673f', ruins: '#586782' };
const colors = {
  rise: '#b89a67',
  peak: '#dfb974',
  pit: '#171728',
  water: '#347d99',
  rough: '#805f49',
  blocked: '#433d43',
};
const sightColors = { none: '#a1edbd', half: '#ffdb65', threeQuarters: '#ff994c', full: '#f07376' };
const paths: Partial<Record<Brush, string>> = {
  flat: 'M5 21 20 13 35 21 20 29Z',
  rise: 'M6 26 20 14 34 26',
  peak: 'M6 30 20 18 34 30 M6 20 20 8 34 20',
  pit: 'M5 10 13 17 20 10 31 16 35 11 29 28 18 33 11 25Z',
  blocked: 'M7 25 25 7M15 33 33 15M6 15 15 6M25 34 34 25',
  water: 'M4 13q4-5 8 0t8 0t8 0t8 0M4 21q4-5 8 0t8 0t8 0t8 0M4 29q4-5 8 0t8 0t8 0t8 0',
  rough: 'M5 23 11 15 17 23 13 30 6 29ZM19 15 23 6 30 10 29 17ZM23 28 31 21 36 31 27 34Z',
  wall: 'M3 5H37V35H3ZM3 15H37M3 25H37M20 5V15M12 15V25M28 15V25M20 25V35',
  low: 'M2 13H38V27H2ZM14 13V27M26 13V27',
  pillar: 'M6 6H34V34H6ZM20 10A10 10 0 1 0 20 30A10 10 0 1 0 20 10Z',
  crate: 'M6 6H34V34H6ZM6 6 34 34M34 6 6 34',
  bridge: 'M2 5H38V35H2ZM2 12H38M2 28H38M10 12V28M20 12V28M30 12V28',
  wagon: 'M3 10H35V30H3ZM8 6H15M23 6H30M8 34H15M23 34H30M20 10V30M35 20H39',
  rune: 'M7 29 11 10 21 4 31 10 34 32 19 36ZM20 29V11L26 16 15 23',
  oil: 'M9 10Q20 5 31 10V31Q20 36 9 31ZM9 14H31M9 27H31M20 17 23 21 20 24 17 21Z',
  torch: 'M13 20H27L22 34H18Z',
  brazier: 'M5 21H35L29 29H11ZM15 29 11 35H29L25 29',
  erase: 'M5 23 22 5 35 18 19 34H15ZM13 15 26 28M18 34H36',
};
function SymbolPath({ brush }: { brush: Brush }) {
  if (brush === 'player' || brush === 'enemy')
    return (
      <g
        fill={brush === 'player' ? '#2256a0' : '#b42d36'}
        stroke={brush === 'player' ? '#9ae2ff' : '#ffb3ab'}
        strokeWidth="2.5"
      >
        <circle cx="20" cy="20" r="16" />
        <path
          fill="white"
          stroke="none"
          d={brush === 'player' ? 'M12 12 20 10 28 12V19Q28 25 20 30Q12 25 12 19Z' : 'M20 8 30 20 20 32 10 20Z'}
        />
      </g>
    );
  if (brush === 'tree' || brush === 'sakura')
    return (
      <g
        fill={brush === 'tree' ? '#397054' : '#bd6285'}
        stroke={brush === 'tree' ? '#b4d097' : '#ffd1dd'}
        strokeWidth="2"
      >
        <path d="M11 11Q18 -3 27 9Q41 10 34 24Q35 36 21 33Q10 40 7 28Q-2 17 11 11Z" />
        <path d="M13 15 20 21 28 16M20 21V28" />
        <path d="M9 18Q6 13 14 12Q18 4 24 11M29 24Q31 28 25 29" strokeWidth="1.3" fill="none" />
      </g>
    );
  const tint =
    brush === 'oil'
      ? '#a13220'
      : brush === 'rune'
        ? '#433973'
        : brush === 'low' || brush === 'wall' || brush === 'pillar'
          ? '#494150'
          : brush === 'pit'
            ? '#181524'
            : '#694326';
  return (
    <g
      stroke={brush === 'rune' ? '#bdb3ff' : brush === 'water' ? '#91dcff' : '#f3d9a1'}
      strokeWidth="2.2"
      strokeLinejoin="round"
      strokeLinecap="round"
      fill={tint}
    >
      <path d={paths[brush]} fill={['water', 'rise', 'peak', 'blocked'].includes(brush) ? 'none' : tint} />
      {brush === 'pillar' && (
        <g fill="none" strokeWidth="1.2">
          <circle cx="20" cy="20" r="7" fill="#8b7055" />
          <path d="M7 7l5 5m16 0 5-5M7 33l5-5m16 0 5 5M17 20l3-3 3 3-3 3Z" />
        </g>
      )}
      {(brush === 'torch' || brush === 'brazier') && (
        <path d="M13 18Q10 12 17 9L18 13Q23 10 22 3Q31 13 26 18Z" fill="#ff7e33" stroke="#ffdf62" />
      )}
    </g>
  );
}
export function BrushIcon({ brush }: { brush: Brush }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 40 40" width="26" height="26">
      <SymbolPath brush={brush} />
    </svg>
  );
}
export const MiniMap = memo(function MiniMap({ map }: { map: EditorMap }) {
  return (
    <svg className="me-mini" aria-hidden="true" viewBox={`0 0 ${map.width} ${map.height}`}>
      <rect width={map.width} height={map.height} fill={ground[map.theme]} />
      {map.tiles.map((tile, i) => {
        const fill = tile.spawn
          ? tile.spawn === 'player'
            ? '#85daff'
            : '#ff827a'
          : tile.object
            ? '#372829'
            : tile.terrain !== 'flat'
              ? colors[tile.terrain]
              : null;
        return (
          fill && (
            <rect
              key={tileKey(i, map.width)}
              x={i % map.width}
              y={Math.floor(i / map.width)}
              width="1"
              height="1"
              fill={fill}
            />
          )
        );
      })}
    </svg>
  );
});

const Compass = memo(function Compass({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`} stroke="#ffdc8d" fill="none" opacity=".4" pointerEvents="none">
      <circle r="69" />
      <circle r="64" strokeWidth="3" strokeDasharray="1 4.027" />
      <circle r="58" />
      <circle r="28" />
      <path d="M-34-34 34 34M34-34-34 34" />
      {[0, 90, 180, 270].map((angle) => (
        <g key={angle} transform={`rotate(${angle})`}>
          <path d="M0-78 10-10 0-5-10-10Z" />
          <path d="M0-78 10-10 0-5Z" fill="#ffdc8d" fillOpacity=".55" />
          <path d="M-5-52 0-60 5-52" />
        </g>
      ))}
    </g>
  );
});

const Cell = memo(function Cell({
  t,
  i,
  width,
  height,
  theme,
}: {
  t: Tile;
  i: number;
  width: number;
  height: number;
  theme: EditorMap['theme'];
}) {
  const x = (i % width) * S,
    y = Math.floor(i / width) * S;
  const strip = Math.abs(Math.floor(i / width) + 0.5 - height / 2) * 1.5 < 1.6;
  const base = strip && theme === 'road' ? '#ad8d62' : strip && theme === 'throne' ? '#913f55' : ground[theme];
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect width={S} height={S} fill={t.terrain === 'flat' ? base : colors[t.terrain]} />
      <rect className="me-tile" width={S} height={S} fill="url(#me-stone)" stroke="#281b1e" strokeOpacity=".7" />
      {t.terrain !== 'flat' && (
        <g opacity={t.object || t.spawn ? 0.35 : 0.85}>
          <SymbolPath brush={t.terrain} />
        </g>
      )}
      {t.object && t.object !== 'wagon' && (
        <g className="me-piece" transform={t.object === 'cartEnd' ? 'translate(-40 0) scale(2 1)' : undefined}>
          {(t.object === 'torch' || t.object === 'brazier') && <circle cx="20" cy="14" r="23" fill="url(#me-ember)" />}
          <SymbolPath brush={t.object === 'cartEnd' ? 'wagon' : t.object} />
        </g>
      )}
      {t.spawn && (
        <g className="me-piece">
          <SymbolPath brush={t.spawn} />
        </g>
      )}
      {(t.terrain === 'rise' || t.terrain === 'peak') && (
        <g>
          <rect width="17" height="13" fill="#332828" />
          <text x="1" y="10" fontSize="11" fill="#ffe4a0">
            {t.terrain === 'rise' ? '+1' : '+2'}
          </text>
        </g>
      )}
    </g>
  );
});

interface Props {
  map: EditorMap;
  analysis: Analysis;
  brush: Brush;
  mode: 'pan' | 'sight' | 'paint';
  setMode: (mode: 'pan' | 'sight' | 'paint') => void;
  mirror: Mirror;
  t: EditorText;
  onChange: (map: EditorMap) => void;
  onReject: () => void;
  dimensions: string;
}
type Drag = {
  pointer: number;
  startX: number;
  startY: number;
  view: View;
  brush: Brush | null;
  last: number | null;
  painted: Set<number>;
  preview: EditorMap;
};
type View = { x: number; y: number; zoom: number };
const initialView = { x: 0, y: 0, zoom: 1 };
const center = (i: number, w: number) => ({ x: ((i % w) + 0.5) * S, y: (Math.floor(i / w) + 0.5) * S });
function line(a: number, b: number, w: number) {
  const x = a % w,
    y = Math.floor(a / w),
    dx = (b % w) - x,
    dy = Math.floor(b / w) - y;
  const n = Math.max(Math.abs(dx), Math.abs(dy), 1);
  return Array.from(
    { length: n },
    (_, i) => Math.round(x + (dx * (i + 1)) / n) + w * Math.round(y + (dy * (i + 1)) / n),
  );
}
export function MapCanvas({ map, analysis, brush, mode, setMode, mirror, t, onChange, onReject, dimensions }: Props) {
  const [view, setView] = useState(initialView);
  const [grid, setGrid] = useState(true);
  const [cover, setCover] = useState(false);
  const [cursor, setCursor] = useState<number | null>(null);
  const [origin, setOrigin] = useState<number | null>(null);
  const [preview, setPreview] = useState<EditorMap>();
  const drag = useRef<Drag | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const w = map.width,
    h = map.height,
    W = w * S,
    H = h * S;
  const shown = preview ?? map;
  const from =
    origin !== null && openTile(map.tiles[origin] as Tile)
      ? origin
      : (analysis.playerSpawns[0] ?? map.tiles.findIndex(openTile));
  const { compiled } = analysis;
  // Match the tactical report, including geometry that blocks neighbouring cells.
  const coverTiles = useMemo(() => {
    if (!cover || !compiled) return [];
    return map.tiles.flatMap((tile, i) =>
      tile.terrain !== 'pit' && (!openTile(tile) || !canLand(compiled, tilePoint(map, i), OCCUPANT_RADIUS)) ? [i] : [],
    );
  }, [cover, compiled, map]);
  const sight = useMemo(() => {
    if (mode !== 'sight' || !compiled || from < 0) return null;
    const source = tilePoint(map, from);
    return map.tiles.map(
      (tile, i): CoverDegree => (openTile(tile) ? coverBetween(compiled, source, tilePoint(map, i)) : 'full'),
    );
  }, [mode, compiled, map, from]);
  function zoom(factor: number) {
    setView((v) => (v.zoom * factor <= 1 ? initialView : { ...v, zoom: Math.min(5, v.zoom * factor) }));
  }
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    function wheel(event: WheelEvent) {
      if (event.metaKey || event.ctrlKey || !event.deltaY) return;
      const ctm = el?.getScreenCTM();
      if (!ctm) return;
      event.preventDefault();
      const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse());
      setView((v) => {
        const zoom = Math.min(5, Math.max(1, v.zoom * (event.deltaY < 0 ? 1.12 : 1 / 1.12)));
        if (zoom === 1) return initialView;
        const offset = (coord: number, pan: number, size: number) => {
          const limit = size * 0.49;
          return Math.max(-limit, Math.min(limit, pan + (coord - size / 2 - pan) * (1 - v.zoom / zoom)));
        };
        return { zoom, x: offset(p.x, v.x, W), y: offset(p.y, v.y, H) };
      });
    }
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [W, H]);
  function locate(e: PointerEvent<SVGSVGElement>) {
    const ctm = svg.current?.getScreenCTM();
    if (!ctm) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    return p.x < 0 || p.y < 0 || p.x >= W || p.y >= H ? null : Math.floor(p.x / S) + Math.floor(p.y / S) * w;
  }
  function paint(d: Drag, i: number) {
    if (!d.brush) return;
    const path = (d.last === null ? [i] : line(d.last, i, w)).filter((j) => !d.painted.has(j));
    d.last = i;
    if (!path.length) return;
    for (const j of path) for (const k of mirroredCells(map, j, mirror, d.brush === 'wagon' ? 2 : 1)) d.painted.add(k);
    const next = paintCells(d.preview, path, d.brush, mirror);
    if (
      next === d.preview &&
      (d.brush === 'player' || d.brush === 'enemy' || d.brush === 'wagon') &&
      map.tiles[i]?.spawn !== d.brush
    )
      onReject();
    d.preview = next;
    setPreview(next);
  }
  function down(e: PointerEvent<SVGSVGElement>) {
    if (drag.current || e.button > 2) return;
    e.preventDefault();
    svg.current?.focus({ preventScroll: true });
    const i = locate(e);
    setCursor(i);
    const pan = e.button === 1 || e.altKey || (mode === 'pan' && e.button === 0);
    if (!pan && mode === 'sight' && e.button === 0) {
      if (i !== null && openTile(map.tiles[i] as Tile)) setOrigin(i);
      return;
    }
    if (!pan && i === null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      pointer: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      view,
      brush: pan ? null : e.button === 2 ? 'erase' : brush,
      last: null,
      painted: new Set(),
      preview: map,
    };
    if (i !== null) paint(drag.current, i);
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    const i = locate(e);
    setCursor(i);
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    if (!d.brush) {
      const scale = svg.current?.getScreenCTM()?.a ?? 1;
      const clamp = (n: number, max: number) => Math.max(-max, Math.min(n, max));
      setView({
        ...d.view,
        x: clamp(d.view.x - (e.clientX - d.startX) / scale, W * 0.49),
        y: clamp(d.view.y - (e.clientY - d.startY) / scale, H * 0.49),
      });
    } else if (i !== null) paint(d, i);
    else d.last = null;
  }
  function end(e: PointerEvent<SVGSVGElement>) {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    drag.current = null;
    setPreview(undefined);
    if (e.type === 'pointerup' && d.preview !== map) onChange(d.preview);
  }
  const current = cursor !== null ? shown.tiles[cursor] : null;
  const source = center(from, w),
    target = center(cursor ?? from, w);
  const aim = cursor !== null ? sight?.[cursor] : undefined;
  return (
    <section className="me-stage" aria-label={t('canvas')}>
      <div className="me-layers">
        <button
          type="button"
          title={t('pan')}
          aria-label={t('pan')}
          aria-pressed={mode === 'pan'}
          onClick={() => setMode(mode === 'pan' ? 'paint' : 'pan')}
        >
          <Glyph name="hand" />
        </button>
        <button type="button" aria-pressed={grid} onClick={() => setGrid(!grid)}>
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
          >
            <path d="M2 2H18V18H2Z M2 7.3H18 M2 12.7H18 M7.3 2V18 M12.7 2V18" />
          </svg>
          {t('grid')}
        </button>
        <button type="button" title={t('coverLayer')} aria-pressed={cover} onClick={() => setCover(!cover)}>
          <Glyph name="shield" />
          {t('cover')}
        </button>
        <button
          type="button"
          title={t('sight')}
          aria-label={`${t('los')} · ${t('sight')}`}
          aria-pressed={mode === 'sight'}
          onClick={() => setMode(mode === 'sight' ? 'paint' : 'sight')}
        >
          <Glyph name="eye" />
          {t('los')}
        </button>
      </div>
      <div className="me-zoom">
        <button type="button" aria-label={t('zoomOut')} disabled={view.zoom <= 1} onClick={() => zoom(0.8)}>
          −
        </button>
        <output>{Math.round(view.zoom * 100)}%</output>
        <button type="button" aria-label={t('zoomIn')} disabled={view.zoom >= 5} onClick={() => zoom(1.25)}>
          +
        </button>
        <button type="button" onClick={() => setView(initialView)}>
          {t('fit')}
        </button>
      </div>
      <div className="me-board" data-mode={mode} data-grid={grid}>
        <svg
          ref={svg}
          role="application"
          aria-label={`${t('canvas')}. ${t('shortcuts')}`}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the SVG is a keyboard-operated paint surface, not a static image.
          tabIndex={0}
          viewBox={`${view.x + (W - W / view.zoom) / 2} ${view.y + (H - H / view.zoom) / 2} ${W / view.zoom} ${H / view.zoom}`}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          onLostPointerCapture={end}
          onPointerLeave={() => setCursor(null)}
          onContextMenu={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            const i = cursor ?? 0;
            if (e.key === 'Escape') {
              setMode('paint');
              setView(initialView);
              return;
            }
            const keys: Record<string, number> = {
              ArrowUp: Math.max(i % w, i - w),
              ArrowDown: Math.min((h - 1) * w + (i % w), i + w),
              ArrowLeft: i % w ? i - 1 : i,
              ArrowRight: i % w < w - 1 ? i + 1 : i,
            };
            if (Object.hasOwn(keys, e.key)) {
              e.preventDefault();
              setCursor(keys[e.key] ?? 0);
            }
            if (e.key === 'Enter' || e.key === 'Delete' || e.key === 'Backspace') {
              e.preventDefault();
              if (mode === 'sight') {
                if (openTile(map.tiles[i] as Tile)) setOrigin(i);
              } else onChange(paintCells(map, [i], e.key === 'Enter' ? brush : 'erase', mirror));
            }
          }}
        >
          <title>{t('canvas')}</title>
          <defs>
            <linearGradient id="me-stone" x2=".35" y2="1">
              <stop stopColor="#ffebbc" stopOpacity=".32" />
              <stop offset=".07" stopColor="#ffe9c3" stopOpacity=".15" />
              <stop offset=".8" stopColor="#351b21" stopOpacity=".09" />
              <stop offset="1" stopColor="#1a0c12" stopOpacity=".35" />
            </linearGradient>
            <radialGradient id="me-ember">
              <stop stopColor="#fff3a0" />
              <stop offset=".48" stopColor="#ffa027" stopOpacity=".55" />
              <stop offset="1" stopColor="#ff581d" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="me-light">
              <stop stopColor="#ffe3a2" stopOpacity=".16" />
              <stop offset=".65" stopColor="#ffdb92" stopOpacity="0" />
              <stop offset="1" stopColor="#1f0c16" stopOpacity=".24" />
            </radialGradient>
          </defs>
          <rect width={W} height={H} fill={ground[map.theme]} />
          {shown.tiles.map((tile, i) => (
            <Cell key={tileKey(i, w)} t={tile} i={i} width={w} height={h} theme={map.theme} />
          ))}
          <g pointerEvents="none">
            {map.theme === 'academy' && !sight && <Compass x={W / 2} y={H / 2} />}
            <rect width={W} height={H} fill="url(#me-light)" />
            <rect x="1" y="1" width={W - 2} height={H - 2} fill="none" stroke="#e9bb76" strokeWidth="2" />
            {coverTiles.map((i) => (
              <rect
                key={i}
                x={(i % w) * S + 2}
                y={Math.floor(i / w) * S + 2}
                width="36"
                height="36"
                fill="#ffbc4340"
                stroke="#ffe284"
                strokeWidth="3"
              />
            ))}
            {sight?.map((c, i) => (
              <rect
                key={tileKey(i, w)}
                x={(i % w) * S}
                y={Math.floor(i / w) * S}
                width={S}
                height={S}
                fill={sightColors[c]}
                opacity={c === 'none' ? 0.12 : 0.42}
              />
            ))}
            {sight && <circle cx={source.x} cy={source.y} r="18" fill="none" stroke="#fff" strokeWidth="3" />}
            {aim && (
              <line
                x1={source.x}
                y1={source.y}
                x2={target.x}
                y2={target.y}
                stroke={sightColors[aim]}
                strokeWidth="3"
                strokeDasharray={aim === 'full' ? '5 3' : undefined}
              />
            )}
            {analysis.unreachable.map((i) => (
              <rect
                key={i}
                x={(i % w) * S + 2}
                y={Math.floor(i / w) * S + 2}
                width="36"
                height="36"
                stroke="#ffcc48"
                fill="none"
                strokeWidth="4"
                strokeDasharray="5 2"
              />
            ))}
            {mode === 'paint' && mirror.x && (
              <path d={`M${W / 2} 0v${H}`} stroke="#ffe2a2" strokeWidth="2" strokeDasharray="6 5" />
            )}
            {mode === 'paint' && mirror.y && (
              <path d={`M0 ${H / 2}h${W}`} stroke="#ffe2a2" strokeWidth="2" strokeDasharray="6 5" />
            )}
            {cursor !== null &&
              mode !== 'pan' &&
              mirroredCells(
                map,
                cursor,
                mode === 'paint' ? mirror : {},
                mode === 'paint' && brush === 'wagon' ? 2 : 1,
              ).map((i) => (
                <rect
                  key={i}
                  x={(i % w) * S + 1}
                  y={Math.floor(i / w) * S + 1}
                  width={mode === 'paint' && brush === 'wagon' ? 78 : 38}
                  height="38"
                  fill="#ffe7a43a"
                  stroke="#fff5cc"
                  strokeWidth="2"
                />
              ))}
          </g>
        </svg>
      </div>
      <div className="me-readout">
        <span>
          {cursor !== null && current ? (
            `${(cursor % w) + 1} · ${Math.floor(cursor / w) + 1} / ${t(current.spawn ?? (current.object === 'cartEnd' ? 'wagon' : current.object) ?? current.terrain)}`
          ) : (
            <>
              <b>{dimensions}</b> · {t('scale')}
            </>
          )}
        </span>
        {aim && <strong style={{ color: sightColors[aim] }}>{t(aim)}</strong>}
      </div>
      {sight ? (
        <div className="me-legend">
          {(Object.keys(sightColors) as CoverDegree[]).map((k) => (
            <span key={k} style={{ color: sightColors[k] }}>
              ● {t(k)}
            </span>
          ))}
        </div>
      ) : (
        mode === 'paint' && <small className="me-desktop-hint">{t('hint')}</small>
      )}
    </section>
  );
}
