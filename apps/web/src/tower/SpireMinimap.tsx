import type { MapDef } from '@luprodo/rules';
import { useId } from 'react';
import { towerLoc } from '../i18n/towerLoc';
import type { Lang } from '../url';

const symbols = {
  spireShrine: ['✦', '#fff2a1', 'M0-.5 .12-.13 .47 0 .12.13 0 .5 -.12.13 -.47 0 -.12-.13Z'],
  spireChest: ['▣', '#ffc974', 'M-.37-.28H.37V.28H-.37ZM-.37-.05H.37M0-.05V.1'],
  relay: ['◎', '#b6e4ff', 'M.38 0A.38.38 0 1 1-.38 0A.38.38 0 1 1 .38 0M-.08 0H.08'],
  drain: ['≋', '#85d9f9', 'M-.4-.15Q-.2-.3 0-.15T.4-.15M-.4.15Q-.2 0 0 .15T.4.15'],
  quench: ['⊘', '#edccff', 'M.38 0A.38.38 0 1 1-.38 0A.38.38 0 1 1 .38 0M-.26.26 .26-.26'],
  spireVat: ['!', '#ff9756', 'M0-.41V.1M0 .24V.4'],
  spireCrystal: ['♦', '#e4b7ff', 'M0-.46 .3 0 0 .46 -.3 0Z'],
  spireBrazier: ['▪', '#e69b61', 'M-.21-.21H.21V.21H-.21Z'],
  spireObelisk: ['⬥', '#d2bd9e', 'M0-.33 .29 0 0 .33 -.29 0Z'],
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
  // Pools sit below the platforms, but the summit's light seals are on the dais itself.
  const patches = (raised: boolean) =>
    def.field?.patches
      .filter((p) => p.floorY > 0 === raised)
      .map((p) => (
        <rect key={p.id} x={p.x0} y={p.z0} width={p.x1 - p.x0} height={p.z1 - p.z0} fill={ground[p.kind]} opacity=".8">
          <title>{t(p.kind)}</title>
        </rect>
      ));
  return (
    <figure className="tw-plan">
      <div className="tw-chart">
        <svg role="img" aria-label={`${t('plan')} · ${size}`} viewBox={`-0.65 -0.65 ${w + 1.3} ${d + 1.3}`}>
          <title>
            {t('plan')} · {size}
          </title>
          <defs>
            <radialGradient id={`${uid}-floor`} r="76%">
              <stop stopColor="var(--stone)" />
              <stop offset="1" stopColor="#20181e" />
            </radialGradient>
            <pattern id={uid} width="1" height="1" patternUnits="userSpaceOnUse">
              <path d="M0 1V0H1" fill="none" stroke="#eedbb3" strokeOpacity=".17" strokeWidth=".06" />
            </pattern>
          </defs>
          <rect x="-.45" y="-.45" width={w + 0.9} height={d + 0.9} fill="#150f13" stroke="#af8351" strokeWidth=".09" />
          <rect width={w} height={d} fill={`url(#${uid}-floor)`} stroke="#f1cc89" strokeWidth=".16" />
          <g
            transform={`translate(${w / 2} ${d / 2})`}
            fill="none"
            opacity=".26"
            stroke="var(--glow)"
            strokeWidth=".07"
          >
            <circle r={d * 0.38} />
            <circle r={d * 0.36} strokeDasharray=".17 .35" strokeWidth=".3" />
            <path d={`M0 ${-d * 0.38} ${d * 0.38} 0 0 ${d * 0.38} ${-d * 0.38} 0Z`} />
          </g>
          {patches(false)}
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
                    stroke={gap ? '#9282ac' : '#d7b681'}
                    strokeWidth=".1"
                    fill={gap ? '#0c0914' : raised ? '#795735' : ramp ? '#5d4834' : '#241d1c'}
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
                </g>
              );
            })}
          {patches(true)}
          <rect width={w} height={d} fill={`url(#${uid})`} />
          {wake !== undefined && (
            <path d={`M${wake} 0v${d}`} stroke="#ff9a76" strokeWidth=".15" strokeDasharray=".5 .35" />
          )}
          {def.brushes.map((b) => {
            if (b.kind !== 'platform' || b.max.x - b.min.x < 3 || b.max.z - b.min.z < 2) return null;
            const x = (b.min.x + b.max.x) / 2;
            const z = (b.min.z + b.max.z) / 2;
            if (def.spawns.some((p) => Math.abs(p.pos.x - x) < 2 && Math.abs(p.pos.z - z) < 1)) return null;
            return (
              <g key={b.id} transform={`translate(${x} ${z})`}>
                <rect x="-1.75" y="-.63" width="3.5" height="1.26" rx=".24" fill="#120e14" fillOpacity=".9" />
                <text y=".3" textAnchor="middle" fontSize=".86" fill="#fff1c6">
                  {height(b.max.y)}
                </text>
              </g>
            );
          })}
          {def.props.map((p) => {
            const kind = marks.find((k) => k === p.kind);
            if (!kind) return null;
            const [, color, path] = symbols[kind];
            return (
              <g key={p.id} transform={`translate(${p.pos.x} ${p.pos.z})`}>
                <title>{t(kind)}</title>
                <circle r=".7" fill="#180f16" stroke={color} strokeWidth=".09" />
                <path d={path} fill="none" stroke={color} strokeWidth=".15" strokeLinejoin="round" />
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
      </div>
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
