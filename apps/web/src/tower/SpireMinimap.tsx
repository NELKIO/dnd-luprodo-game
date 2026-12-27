import type { MapDef } from '@luprodo/rules';
import { useId } from 'react';
import { towerLoc } from '../i18n/towerLoc';
import type { Lang } from '../url';

const symbols = {
  spireShrine: ['✦', '#fdf2ae'],
  spireChest: ['▣', '#ffc974'],
  relay: ['◎', '#b6e4ff'],
  drain: ['≋', '#85d9f9'],
  quench: ['⊘', '#edccff'],
  spireVat: ['!', '#ff9756'],
  spireCrystal: ['♦', '#e4b7ff'],
  spireBrazier: ['▪', '#e69b61'],
  spireObelisk: ['⬥', '#d2bd9e'],
} as const;
const ground = { petals: '#e499bc', water: '#42768b', exposed: '#a88159', light: '#e6c46e' };
const allies = '#89ecce',
  enemies = '#ff8f83';

export function SpireMinimap({ def, lang }: { def: MapDef; lang: Lang }) {
  const { t } = towerLoc(lang);
  const uid = useId();
  const { w, d } = def.size;
  const wake = def.zones.find((z) => z.kind === 'trigger')?.poly[0]?.x;
  const heights = [...new Set(def.brushes.filter((b) => b.kind === 'platform').map((b) => b.max.y))];
  const height = (h: number) => `+${h.toLocaleString(lang)} ${t('metre')}`;
  const size = `${w} × ${d} ${t('metre')}`;
  const marks = (Object.keys(symbols) as (keyof typeof symbols)[]).filter((kind) =>
    def.props.some((p) => p.kind === kind),
  );
  return (
    <figure className="tw-plan">
      <svg role="img" aria-label={`${t('plan')} · ${size}`} viewBox={`-0.4 -0.4 ${w + 0.8} ${d + 0.8}`}>
        <title>
          {t('plan')} · {size}
        </title>
        <defs>
          <pattern id={uid} width="1" height="1" patternUnits="userSpaceOnUse">
            <path d="M0 1V0H1" fill="none" stroke="#eedbb3" strokeOpacity=".17" strokeWidth=".06" />
          </pattern>
        </defs>
        <rect width={w} height={d} fill="#493831" stroke="#997653" strokeWidth=".18" />
        {def.field?.patches.map((p) => (
          <rect
            key={p.id}
            x={p.x0}
            y={p.z0}
            width={p.x1 - p.x0}
            height={p.z1 - p.z0}
            fill={ground[p.kind]}
            opacity=".8"
          >
            <title>{t(p.kind)}</title>
          </rect>
        ))}
        {def.brushes
          .filter((b) => b.kind !== 'floor')
          .map((b) => {
            const gap = b.material === 'void',
              ramp = b.kind === 'stairs' || b.kind === 'ramp',
              raised = b.kind === 'platform';
            const x = b.min.x,
              z = b.min.z,
              width = b.max.x - x,
              depth = b.max.z - z;
            return (
              <g key={b.id}>
                <rect
                  x={x}
                  y={z}
                  width={width}
                  height={depth}
                  stroke={gap ? '#766b86' : '#b5976e'}
                  strokeWidth=".1"
                  fill={gap ? '#0c0914' : raised ? '#8f6c43' : ramp ? '#635039' : '#241d1c'}
                />
                {ramp && (
                  <path
                    d="M-.6 -.4L0 .3 .6 -.4"
                    transform={`translate(${x + width / 2} ${z + depth / 2}) rotate(${-(b.rotY ?? 0)})`}
                    stroke="#ffdf96"
                    strokeWidth=".16"
                    fill="none"
                  />
                )}
                {raised && width >= 3 && depth >= 2 && (
                  <text x={x + width / 2} y={z + depth / 2 + 0.3} textAnchor="middle" fontSize=".86" fill="#fff1c6">
                    {height(b.max.y)}
                  </text>
                )}
              </g>
            );
          })}
        <rect width={w} height={d} fill={`url(#${uid})`} />
        {wake !== undefined && (
          <path d={`M${wake} 0v${d}`} stroke="#ff9a76" strokeWidth=".15" strokeDasharray=".5 .35" />
        )}
        {def.props.map((p) => {
          const kind = marks.find((k) => k === p.kind);
          if (!kind) return null;
          const [mark, color] = symbols[kind];
          return (
            <g key={p.id} transform={`translate(${p.pos.x} ${p.pos.z})`}>
              <title>{t(kind)}</title>
              <circle r=".69" fill="#20171b" stroke={color} strokeWidth=".07" />
              <text y=".39" textAnchor="middle" fontSize="1.18" fill={color}>
                {mark}
              </text>
            </g>
          );
        })}
        {def.spawns.map((p) => {
          const party = p.faction === 'party',
            color = party ? allies : enemies;
          return (
            <g key={p.id} transform={`translate(${p.pos.x} ${p.pos.z})`}>
              <title>{t(party ? 'squad' : 'guards')}</title>
              <circle r="1.04" fill={color} fillOpacity=".17" />
              <path
                d={party ? 'M-.45 -.58L.58 0 -.45 .58Z' : 'M-.49 0L0 -.61 .49 0 0 .61Z'}
                stroke="#1c1219"
                strokeWidth=".1"
                fill={color}
              />
            </g>
          );
        })}
      </svg>
      <figcaption>
        <strong>
          {size} · {t(def.field?.weather ?? 'clear')}
        </strong>
        <div className="tw-legend">
          <span style={{ color: allies }}>▶ {t('squad')}</span>
          <span style={{ color: enemies }}>♦ {t('guards')}</span>
          {marks
            .filter((k) => k !== 'spireBrazier' && k !== 'spireObelisk')
            .map((k) => (
              <span style={{ color: symbols[k][1] }} key={k}>
                {symbols[k][0]} {t(k)}
              </span>
            ))}
          {def.brushes.some((b) => b.material === 'void') && <span>◼ {t('chasm')}</span>}
          {[...new Set(def.field?.patches.map((p) => p.kind))].map((k) => (
            <span key={k}>
              <i style={{ background: ground[k] }} /> {t(k)}
            </span>
          ))}
          {!!heights.length && (
            <span>
              △ {t('raised')} {heights.map(height).join(' / ')}
            </span>
          )}
        </div>
      </figcaption>
    </figure>
  );
}
