/**
 * Заглушка мира для галереи UI: изометрический SVG двора (кисти карты, пропсы, стенди существ) и согласованная с
 * ним проекция `worldToScreen`. Наведение и клики передаются в `session.input` — галерея интерактивна без рендера.
 */
import type { GameSession } from '@luprodo/game';
import type { EntityId, Vec3 } from '@luprodo/rules';
import { type Art, createArt, parseArtIndex, type UiLayoutId, type WorldToScreen } from '@luprodo/ui';
import { type PointerEvent as ReactPointerEvent, useEffect, useMemo, useState } from 'react';
import { ASSETS_BASE } from '../baseUrl';

const COS = Math.cos(Math.PI / 6);
const SIN = 0.5;
const STANDEE_H = 1.9;

export interface IsoView {
  k: number;
  cx: number;
  cy: number;
}

export function project(v: IsoView, p: Vec3): { x: number; y: number } {
  return { x: v.cx + (p.x - p.z) * COS * v.k, y: v.cy - (p.x + p.z) * SIN * v.k - p.y * v.k };
}

export function unproject(v: IsoView, sx: number, sy: number): Vec3 {
  const a = (sx - v.cx) / (COS * v.k);
  const b = (v.cy - sy) / (SIN * v.k);
  return { x: (a + b) / 2, y: 0, z: (b - a) / 2 };
}

/** Кадр: камера смотрит на живых существ (в бою — на всех, вне боя — на отряд), с полями. */
export function fitView(session: GameSession, w: number, h: number): IsoView {
  const s = session.getState();
  const ids = Object.keys(s.entities).filter((id) => {
    const e = s.entities[id];
    return e && (s.mode === 'combat' || e.faction === 'party' || s.mode === 'dialogue');
  });
  const pts = ids.map((id) => s.entities[id]?.pos).filter((p): p is Vec3 => !!p && p.y < 2);
  const xs = pts.map((p) => p.x);
  const zs = pts.map((p) => p.z);
  const minX = Math.min(...xs, 13) - 2;
  const maxX = Math.max(...xs, 19) + 2;
  const minZ = Math.min(...zs, 9) - 2;
  const maxZ = Math.max(...zs, 15) + 2.5;
  const spanU = (maxX - minZ - (minX - maxZ)) * COS;
  const spanV = (maxX + maxZ - (minX + minZ)) * SIN;
  const k = Math.min((w * 0.78) / spanU, (h * 0.8) / spanV, 64);
  const mid = { x: (minX + maxX) / 2, y: 0, z: (minZ + maxZ) / 2 };
  const v0 = { k, cx: 0, cy: 0 };
  const m = project(v0, mid);
  return { k, cx: w * 0.5 - m.x, cy: h * 0.56 - m.y };
}

export function makeWorldToScreen(view: IsoView, w: number, h: number): WorldToScreen {
  return (p) => {
    const s = project(view, p);
    return { x: s.x, y: s.y, visible: s.x > -50 && s.y > -50 && s.x < w + 50 && s.y < h + 50 };
  };
}

const MATERIAL: Record<string, [string, string, string]> = {
  limestone_flagstones: ['#8f8778', '#6c665b', '#57524a'],
  crypt_slabs: ['#6f6a63', '#55514b', '#45413c'],
  limestone_blocks: ['#b3a891', '#8a8170', '#6e6759'],
  limestone_column: ['#c4b9a1', '#9a907c', '#7b7364'],
  limestone_balustrade: ['#bdb29a', '#968c78', '#787062'],
  limestone_rubble: ['#9d9482', '#7a7365', '#625c51'],
  limestone_steps: ['#aca18b', '#867d6c', '#6b6457'],
};

const THEMES: Record<UiLayoutId, { bg: string; tint: string; grid: string }> = {
  bg3: { bg: 'radial-gradient(ellipse at 50% 45%, #3a3a33 0%, #141411 75%)', tint: 'none', grid: 'rgba(0,0,0,.18)' },
  diablo: {
    bg: 'radial-gradient(ellipse at 50% 45%, #2d2620 0%, #0b0907 75%)',
    tint: 'sepia(.35) brightness(.8) contrast(1.1)',
    grid: 'rgba(0,0,0,.25)',
  },
  webtoon: {
    bg: 'linear-gradient(180deg, #dfe9f5, #f6efe6)',
    tint: 'saturate(.9) brightness(1.1)',
    grid: 'rgba(0,0,0,.25)',
  },
  pixel: {
    bg: 'linear-gradient(180deg, #1b1830, #2b2548)',
    tint: 'saturate(1.2) hue-rotate(-12deg)',
    grid: 'rgba(20,16,40,.35)',
  },
  tabletop: {
    bg: 'repeating-linear-gradient(92deg, #5b3a22 0 18px, #61402a 18px 40px, #573620 40px 58px), #5b3a22',
    tint: 'sepia(.25)',
    grid: 'rgba(60,35,15,.35)',
  },
};

function box(view: IsoView, min: Vec3, max: Vec3) {
  const P = (x: number, y: number, z: number) => project(view, { x, y, z });
  const pts = (arr: { x: number; y: number }[]) => arr.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const top = pts([P(min.x, max.y, min.z), P(max.x, max.y, min.z), P(max.x, max.y, max.z), P(min.x, max.y, max.z)]);
  // Видны грани −Z (правая нижняя) и −X (левая нижняя): камера смотрит с юго-запада.
  const front = pts([P(min.x, min.y, min.z), P(max.x, min.y, min.z), P(max.x, max.y, min.z), P(min.x, max.y, min.z)]);
  const side = pts([P(min.x, min.y, min.z), P(min.x, min.y, max.z), P(min.x, max.y, max.z), P(min.x, max.y, min.z)]);
  return { top, front, side };
}

function useArtIndex(style: 'painted' | 'manhwa'): Art {
  const [art, setArt] = useState<Art>(() => createArt({}, ASSETS_BASE, style));
  useEffect(() => {
    let live = true;
    fetch(`${ASSETS_BASE}/art/index.json`)
      .then((r) => r.json())
      .then((j) => live && setArt(createArt(parseArtIndex(j), ASSETS_BASE, style)))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [style]);
  return art;
}

export function WorldStub(props: {
  session: GameSession;
  layout: UiLayoutId;
  view: IsoView;
  w: number;
  h: number;
  tick: number;
}) {
  const { session, view, w, h, layout } = props;
  const art = useArtIndex('painted');
  const theme = THEMES[layout];
  const state = session.getState();
  const def = session.map.def;
  const input = session.input;

  const brushes = useMemo(
    () =>
      [...def.brushes]
        .sort((a, b) => b.max.x + b.max.z - (a.max.x + a.max.z) || a.min.y - b.min.y)
        .map((b) => ({ b, faces: box(view, b.min, b.max) })),
    [def, view],
  );

  const grid = useMemo(() => {
    const lines: string[] = [];
    for (let i = 0; i <= def.size.w; i += 1.5) {
      const a = project(view, { x: i, y: 0.01, z: 0 });
      const b = project(view, { x: i, y: 0.01, z: def.size.d });
      lines.push(`M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`);
    }
    for (let i = 0; i <= def.size.d; i += 1.5) {
      const a = project(view, { x: 0, y: 0.01, z: i });
      const b = project(view, { x: def.size.w, y: 0.01, z: i });
      lines.push(`M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`);
    }
    return lines.join('');
  }, [def, view]);

  const entities = Object.values(state.entities)
    .map((e) => ({ e, pos: session.live.get(e.id)?.pos ?? e.pos }))
    .sort((a, b) => b.pos.x + b.pos.z - (a.pos.x + a.pos.z));
  const sel = new Set(input.selection);
  const hover = input.hover?.entity;
  const turn = state.mode === 'combat' ? state.combat?.turn.actorId : undefined;

  const pick = (e: ReactPointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const target = (e.target as Element).closest('[data-entity]')?.getAttribute('data-entity') as EntityId | null;
    return target ? { entity: target } : { point: unproject(view, e.clientX - r.left, e.clientY - r.top) };
  };

  return (
    <div className="gal-world" style={{ background: theme.bg }} data-lp-world>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: мир — поверхность ввода, как canvas рендера */}
      <svg
        className="gal-world__svg"
        width={w}
        height={h}
        style={{ filter: theme.tint }}
        onPointerMove={(e) => input.pointerMove(pick(e))}
        onPointerDown={(e) => input.pointerDown(pick(e), e.button === 2 ? 'right' : 'left', { shift: e.shiftKey })}
        onContextMenu={(e) => e.preventDefault()}
        role="presentation"
      >
        <defs>
          <radialGradient id="gal-torch">
            <stop offset="0" stopColor="#ffcf7a" stopOpacity=".55" />
            <stop offset="1" stopColor="#ff9a3a" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="gal-shadow">
            <stop offset="0" stopColor="#000" stopOpacity=".55" />
            <stop offset="1" stopColor="#000" stopOpacity="0" />
          </radialGradient>
        </defs>
        {brushes
          .filter(({ b }) => b.kind === 'floor')
          .map(({ b, faces }) => {
            const c = MATERIAL[b.material] ?? MATERIAL.limestone_flagstones;
            return (
              <g key={b.id}>
                <polygon points={faces.front} fill={c?.[1]} />
                <polygon points={faces.side} fill={c?.[2]} />
                <polygon points={faces.top} fill={c?.[0]} />
              </g>
            );
          })}
        <path d={grid} stroke={theme.grid} strokeWidth={1} fill="none" />
        {brushes
          .filter(({ b }) => b.kind !== 'floor')
          .map(({ b, faces }) => {
            const c = MATERIAL[b.material] ?? MATERIAL.limestone_blocks;
            return (
              <g key={b.id} opacity={b.min.z < 6 && b.max.y > 2 ? 0.35 : 1}>
                <polygon points={faces.front} fill={c?.[1]} stroke="rgba(0,0,0,.25)" />
                <polygon points={faces.side} fill={c?.[2]} stroke="rgba(0,0,0,.25)" />
                <polygon points={faces.top} fill={c?.[0]} stroke="rgba(0,0,0,.2)" />
              </g>
            );
          })}
        {def.props.map((p) => {
          const s = project(view, p.pos);
          if (p.kind === 'torch' || p.kind === 'brazier')
            return (
              <g key={p.id}>
                <circle cx={s.x} cy={s.y - view.k * 1.4} r={view.k * 3} fill="url(#gal-torch)" />
                <circle cx={s.x} cy={s.y - view.k * 1.4} r={view.k * 0.14} fill="#ffd27a" />
              </g>
            );
          if (p.kind === 'chest' || p.kind === 'crate') {
            const f = box(
              view,
              { x: p.pos.x - 0.4, y: p.pos.y, z: p.pos.z - 0.3 },
              { x: p.pos.x + 0.4, y: p.pos.y + 0.6, z: p.pos.z + 0.3 },
            );
            return (
              <g key={p.id}>
                <polygon points={f.front} fill="#6b4524" />
                <polygon points={f.side} fill="#553519" />
                <polygon points={f.top} fill={p.kind === 'chest' ? '#a8742f' : '#8a5f33'} />
              </g>
            );
          }
          return null;
        })}
        {entities.map(({ e, pos }) => {
          const s = project(view, pos);
          const hgt = STANDEE_H * view.k * (e.size === 'large' ? 1.25 : e.size === 'small' ? 0.8 : 1);
          const img = art.standee(e.portrait);
          const ring =
            e.faction === 'party'
              ? '#5fd3c0'
              : e.faction === 'hostile'
                ? '#ff5a48'
                : e.faction === 'neutral'
                  ? '#e7c46a'
                  : '#ccc';
          const dead = e.life.state === 'dead';
          return (
            <g key={e.id} data-entity={e.id} className="gal-unit" opacity={dead ? 0.45 : 1}>
              <ellipse cx={s.x} cy={s.y} rx={view.k * 0.62} ry={view.k * 0.34} fill="url(#gal-shadow)" />
              <ellipse
                cx={s.x}
                cy={s.y}
                rx={view.k * 0.5}
                ry={view.k * 0.27}
                fill="none"
                stroke={ring}
                strokeWidth={sel.has(e.id) || hover === e.id || turn === e.id ? 3 : 1.5}
                opacity={sel.has(e.id) || hover === e.id || turn === e.id ? 1 : 0.7}
              />
              {img ? (
                <image
                  href={img}
                  x={s.x - hgt * 0.32}
                  y={s.y - hgt}
                  width={hgt * 0.64}
                  height={hgt}
                  preserveAspectRatio="xMidYMax meet"
                  style={{ filter: hover === e.id ? 'brightness(1.25) drop-shadow(0 0 6px #fff)' : undefined }}
                  transform={dead ? `rotate(-80 ${s.x} ${s.y})` : undefined}
                />
              ) : (
                <rect x={s.x - 8} y={s.y - hgt} width={16} height={hgt} rx={8} fill={ring} />
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
