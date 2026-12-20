/**
 * SVG-глифы кита. Цвет — `currentColor` (задаёт тема), форма дублирует цвет (доступность, `09_ui_ux.md` §13):
 * действие ●, бонусное ▲, реакция ◆, движение — полоса.
 */
import type { ReactNode } from 'react';

export type GlyphName =
  | 'action'
  | 'bonus'
  | 'reaction'
  | 'movement'
  | 'concentration'
  | 'd20'
  | 'die'
  | 'dice'
  | 'shield'
  | 'shieldPlus'
  | 'heart'
  | 'heartPlus'
  | 'skull'
  | 'downed'
  | 'chain'
  | 'sword'
  | 'daggers'
  | 'spectralBlade'
  | 'fist'
  | 'bag'
  | 'book'
  | 'scroll'
  | 'menu'
  | 'star'
  | 'inspiration'
  | 'sparkles'
  | 'sun'
  | 'moon'
  | 'flame'
  | 'fireball'
  | 'inferno'
  | 'forkedBolt'
  | 'shatter'
  | 'web'
  | 'haste'
  | 'guardians'
  | 'counterspell'
  | 'divineSmite'
  | 'searingSmite'
  | 'layOnHands'
  | 'huntersMark'
  | 'entangle'
  | 'fogCloud'
  | 'goodberry'
  | 'eatBerry'
  | 'thornRain'
  | 'faithShield'
  | 'burningFan'
  | 'bolt'
  | 'lightning'
  | 'frost'
  | 'droplet'
  | 'magicBolt'
  | 'mistyStep'
  | 'burst'
  | 'wind'
  | 'wingedBoot'
  | 'disengage'
  | 'dodge'
  | 'stealth'
  | 'shove'
  | 'trip'
  | 'riposte'
  | 'leap'
  | 'flask'
  | 'target'
  | 'crosshair'
  | 'grapple'
  | 'hourglass'
  | 'ghost'
  | 'mask'
  | 'search'
  | 'chevron'
  | 'history'
  | 'coin'
  | 'weight'
  | 'lock'
  | 'palette'
  | 'close'
  | 'arrow'
  | 'boot'
  | 'swirl'
  | 'hand'
  | 'push'
  | 'status'
  | 'potion'
  | 'ring'
  | 'armor'
  | 'helm'
  | 'cloak'
  | 'glove'
  | 'amulet'
  | 'bow'
  | 'crown'
  | 'gear'
  | 'eye'
  | 'warning'
  | 'check';

const S = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

const PATHS: Record<GlyphName, ReactNode> = {
  action: <circle cx="12" cy="12" r="8" fill="currentColor" />,
  bonus: <path d="M12 3.5 21 19.5H3z" fill="currentColor" />,
  reaction: <path d="M12 3 20.5 12 12 21 3.5 12z" fill="currentColor" />,
  movement: (
    <g {...S}>
      <path d="M4 7h11M4 12h14M4 17h9" />
      <path d="m16 5 3 2-3 2" />
    </g>
  ),
  concentration: (
    <g {...S}>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none" />
    </g>
  ),
  d20: (
    <g {...S} strokeWidth={1.4}>
      <path d="M12 2.5 20.5 7.3v9.4L12 21.5l-8.5-4.8V7.3z" />
      <path d="M12 2.5 7.5 9.8h9zM7.5 9.8 3.5 16.7M16.5 9.8l4 6.9M7.5 9.8 12 17.5l4.5-7.7M12 17.5v4M3.5 16.7 12 17.5l8.5-.8" />
    </g>
  ),
  die: (
    <g {...S}>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <circle cx="9" cy="9" r="1.2" fill="currentColor" />
      <circle cx="15" cy="15" r="1.2" fill="currentColor" />
      <circle cx="15" cy="9" r="1.2" fill="currentColor" />
      <circle cx="9" cy="15" r="1.2" fill="currentColor" />
    </g>
  ),
  dice: (
    <g {...S}>
      <path d="M12 2.5 20 7.2v9.6L12 21.5 4 16.8V7.2z" />
      <path d="M12 2.5v9.5M20 7.2l-8 4.8-8-4.8" />
      <circle cx="12" cy="7.2" r="1" fill="currentColor" stroke="none" />
      <circle cx="8.4" cy="14.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="15.6" cy="14.5" r="1" fill="currentColor" stroke="none" />
    </g>
  ),
  shield: <path d="M12 2.8 19.5 5.5v6c0 4.6-3.2 8.2-7.5 9.7-4.3-1.5-7.5-5.1-7.5-9.7v-6z" fill="currentColor" />,
  shieldPlus: (
    <g {...S} strokeWidth={1.6}>
      <path
        d="M12 2.4 19.8 5.5v6c0 4.9-3.3 8.6-7.8 10.2-4.5-1.6-7.8-5.3-7.8-10.2v-6z"
        fill="currentColor"
        fillOpacity="0.22"
      />
      <path
        d="M12 4.6 17.5 6.8v4.6c0 3.7-2.3 6.5-5.5 7.9-3.2-1.4-5.5-4.2-5.5-7.9V6.8z"
        fill="currentColor"
        fillOpacity="0.14"
        strokeWidth={1.1}
      />
      <path d="M12 4.6v14.7" strokeOpacity={0.38} strokeWidth={1.1} />
      <path d="M12 7.8v6.8M8.6 11.2h6.8" strokeWidth={2.2} />
      <circle cx="12" cy="11.2" r="1.15" fill="currentColor" stroke="none" />
    </g>
  ),
  heart: (
    <path
      d="M12 20.5s-7.8-4.6-7.8-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.8 2.7c0 5.6-7.8 10.2-7.8 10.2z"
      fill="currentColor"
    />
  ),
  heartPlus: (
    <g {...S} strokeWidth={1.7}>
      <path
        d="M12 20.4s-7.8-4.5-7.8-10A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.8 2.8c0 5.5-7.8 10-7.8 10z"
        fill="currentColor"
        fillOpacity="0.22"
      />
      <path d="M12 9.4v5.6M9.2 12.2h5.6" strokeWidth={2.3} />
    </g>
  ),
  skull: (
    <g {...S}>
      <path d="M5.5 11.5a6.5 6.5 0 1 1 13 0c0 2.2-1 3.6-2.3 4.4V19H7.8v-3.1C6.5 15.1 5.5 13.7 5.5 11.5z" />
      <circle cx="9.4" cy="11.6" r="1.5" fill="currentColor" />
      <circle cx="14.6" cy="11.6" r="1.5" fill="currentColor" />
    </g>
  ),
  downed: (
    <g {...S}>
      <path d="M4 18h16" />
      <circle cx="7" cy="14.5" r="2" />
      <path d="M9.5 15.5h8.5" />
      <path d="M13 6l1.5 3M17.5 5l-1 3.2M9.5 6.5l2 2.5" />
    </g>
  ),
  chain: (
    <g {...S}>
      <rect x="3" y="8.5" width="10" height="7" rx="3.5" />
      <rect x="11" y="8.5" width="10" height="7" rx="3.5" />
    </g>
  ),
  sword: (
    <g {...S} strokeWidth={1.7}>
      <path d="M15.4 3.4 20.6 3.4 20.6 8.6 10.4 18.8 5.2 13.6z" fill="currentColor" fillOpacity="0.24" />
      <path d="M18.8 5.2 9.6 14.4" strokeWidth={1.2} />
      <path d="M4.2 12.4 11.6 19.8" strokeWidth={2.3} />
      <path d="M6.8 17.2 3.4 20.6" strokeWidth={2.4} />
      <circle cx="3.2" cy="20.8" r="1.2" fill="currentColor" stroke="none" />
    </g>
  ),
  daggers: (
    <g {...S} strokeWidth={1.7}>
      <path d="M19.8 3.6 12.4 11 10.2 8.8 17.6 3.6z" fill="currentColor" fillOpacity="0.25" />
      <path d="M4.2 3.6 11.6 11 13.8 8.8 6.4 3.6z" fill="currentColor" fillOpacity="0.25" />
      <path d="M19.8 3.6 9 14.4M4.2 3.6 15 14.4" strokeWidth={2} />
      <path d="M7.5 12.4 11.6 16.5M16.5 12.4 12.4 16.5" strokeWidth={2.1} />
      <path d="M8.8 15.2 4.8 19.2M15.2 15.2 19.2 19.2" strokeWidth={2.3} />
    </g>
  ),
  spectralBlade: (
    <g {...S}>
      <path d="M12 2.8 15 8v8.5l-3 2.5-3-2.5V8z" />
      <path d="M8 14.5h8M12 19v2.5" />
      <path d="M4.5 8.5 6.5 9.5M19.5 8.5 17.5 9.5M5 13l2-.5M19 13l-2-.5" strokeWidth={1.5} />
    </g>
  ),
  fist: (
    <g {...S}>
      <path d="M7.5 10.5V7.8a1.5 1.5 0 0 1 3 0v2.2M10.5 9.5V7a1.5 1.5 0 0 1 3 0v2.5M13.5 9.5V7.5a1.5 1.5 0 0 1 3 0v3M16.5 10.5V9a1.4 1.4 0 0 1 2.8 0v4.5a6 6 0 0 1-6 6H11a5.5 5.5 0 0 1-5.5-5.5v-2.2a1.8 1.8 0 0 1 2-1.8z" />
    </g>
  ),
  bag: (
    <g {...S}>
      <path d="M8 7.5c0-2.4 1.8-4 4-4s4 1.6 4 4" />
      <path d="M5.5 7.5h13l1 12.5h-15z" />
      <path d="M9 11.5h6" />
    </g>
  ),
  book: (
    <g {...S}>
      <path d="M4 5.5c3-1.5 5.5-1.5 8 .5v14c-2.5-2-5-2-8-.5z" />
      <path d="M20 5.5c-3-1.5-5.5-1.5-8 .5v14c2.5-2 5-2 8-.5z" />
    </g>
  ),
  scroll: (
    <g {...S}>
      <path d="M7 4h11a2 2 0 0 1 0 4h-1v10a2 2 0 0 1-2 2H6a2 2 0 0 1 0-4h1z" />
      <path d="M10 9h4M10 12.5h4" />
    </g>
  ),
  menu: (
    <g {...S}>
      <path d="M4.5 7h15M4.5 12h15M4.5 17h15" />
    </g>
  ),
  star: <path d="m12 3 2.6 5.7 6.2.7-4.6 4.2 1.3 6.1L12 16.6l-5.5 3.1 1.3-6.1-4.6-4.2 6.2-.7z" fill="currentColor" />,
  inspiration: (
    <path
      d="M12 2.5c1 3.5 4.5 5.3 4.5 9.6a4.5 4.5 0 0 1-9 0c0-1.9.9-3.3 2-4.2-.1 1.6.6 2.7 1.6 3.2.1-3.3.4-5.7.9-8.6z"
      fill="currentColor"
    />
  ),
  sparkles: (
    <g {...S}>
      <path d="M12 3 13.7 8.3 19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7z" fill="currentColor" stroke="none" />
      <path d="M18.5 14.5 19.3 17l2.5.8-2.5.8-.8 2.5-.8-2.5-2.5-.8 2.5-.8z" fill="currentColor" stroke="none" />
      <path d="M5.5 3.5 6.1 5.4 8 6 6.1 6.6 5.5 8.5 4.9 6.6 3 6l1.9-.6z" fill="currentColor" stroke="none" />
    </g>
  ),
  sun: (
    <g {...S}>
      <circle cx="12" cy="12" r="4" fill="currentColor" />
      <path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" />
    </g>
  ),
  moon: <path d="M18.8 14.5A7.5 7.5 0 0 1 9.5 5.2a7.5 7.5 0 1 0 9.3 9.3z" fill="currentColor" />,
  flame: (
    <g {...S}>
      <path
        d="M12.2 2.5c.9 3.8 5.5 5.4 5.5 10.3a5.7 5.7 0 0 1-11.4 0c0-2.7 1.3-4.8 2.9-6.2-.2 1.8.8 3.1 1.9 3.5-.3-3 .2-5.2 1.1-7.6z"
        fill="currentColor"
        stroke="none"
      />
      <path
        d="M12 18.6a2.4 2.4 0 0 1-2.4-2.4c0-1.4 1.3-2.6 2.4-3.8 1.1 1.2 2.4 2.4 2.4 3.8a2.4 2.4 0 0 1-2.4 2.4z"
        strokeWidth={1.3}
      />
    </g>
  ),
  fireball: (
    <g {...S} strokeWidth={1.6}>
      <path
        d="M12.5 2.4c1.6 2.8 5.6 4.2 6.8 8.3 1 3.5-.6 7.5-4.3 9.2a7.2 7.2 0 0 1-9.6-4.5c-.9-2.8.1-6.2 2.4-8.2-.2 1.8.8 2.8 1.9 3.2-.5-2.8.8-5.7 2.8-8z"
        fill="currentColor"
        fillOpacity="0.28"
      />
      <circle cx="12" cy="14.2" r="4" fill="currentColor" stroke="none" />
      <path d="M6 5.5 8 7.5M18.6 5.4 16.8 7.2" strokeWidth={1.8} />
    </g>
  ),
  inferno: (
    <g {...S}>
      <path d="M4 13Q2 8 2 2q6 4 12 3M5 5l5 5" />
      <circle cx="14" cy="14" r="7.5" fill="currentColor" fillOpacity=".22" />
      <path d="M13 9q0 3-2 5c-3 6 9 7 6-2l-1 2z" fill="currentColor" stroke="none" />
    </g>
  ),
  forkedBolt: (
    <g {...S}>
      <path d="M13 2 5 13h6l-3 9 11-13h-7l5-7z" fill="currentColor" stroke="none" />
      <path d="m3 5 2 5 3 1m8 2 4 1 1 5" />
    </g>
  ),
  shatter: (
    <g {...S} strokeWidth={1.6}>
      <path d="m9 3-4 8 4 9 3-6-4-2 4-5zM15 5l4 6-5 10 2-8-4-2z" fill="currentColor" fillOpacity=".35" />
      <path d="m3 5 1 1m16 0 1-1M2 14l1-1m18 0 1 1" />
    </g>
  ),
  web: (
    <g {...S} strokeWidth={1.4}>
      <path d="M12 2v20M2 7l20 10M2 17 22 7" />
      <path d="M12 3Q9 7 4 8q2 4 0 8 5 1 8 5 3-4 8-5-2-4 0-8-5-1-8-5zM12 8l4 2v4l-4 2-4-2v-4z" />
    </g>
  ),
  haste: (
    <g {...S}>
      <path d="M7 6h2M2 12h5m-3 5h4M10 5a8 8 0 1 1 0 14" />
      <path d="M13.5 7v5l4 2" strokeWidth={2.4} />
    </g>
  ),
  guardians: (
    <g {...S} strokeWidth={1.6}>
      <ellipse cx="12" cy="4" rx="4" ry="1.7" />
      <circle cx="12" cy="10" r="2" fill="currentColor" />
      <path d="M9 14 2 8q0 9 6 10l-1 3 5-2 5 2-1-3q6-1 6-10l-7 6z" fill="currentColor" fillOpacity=".32" />
    </g>
  ),
  counterspell: (
    <g {...S}>
      <circle cx="12" cy="12" r="9" />
      <path d="M6 18 18 6" strokeWidth={2.6} />
      <path
        d="m9 6 .8 2.2L12 9l-2.2.8L9 12l-.8-2.2L6 9l2.2-.8zM15 12l1 2 2 1-2 1-1 2-1-2-2-1 2-1z"
        fill="currentColor"
        stroke="none"
      />
    </g>
  ),
  divineSmite: (
    <g {...S}>
      <path d="M12 2 9.5 6v10l2.5 5 2.5-5V6z" fill="currentColor" fillOpacity=".4" />
      <path d="M6 7h12M3 13l3 2m15-2-3 2M2 19h4m12 0h4" />
    </g>
  ),
  searingSmite: (
    <g {...S} strokeWidth={1.7}>
      <path d="m3 21 5-5m-3-3 6 6M7 15l9-10 5-2-2 5L9 17z" fill="currentColor" fillOpacity=".35" />
      <path d="M3 11Q1 8 5 4l1 3q3-1 3-5l2 4M13 21q4 0 5-5l1 2 2-5q3 8-8 8" fill="currentColor" stroke="none" />
    </g>
  ),
  layOnHands: (
    <g {...S}>
      <path d="M13 2v8M9 6h8" strokeWidth={2.8} />
      <path d="M2 12h5l4 2h4q2 0 1 2l4-2q3-1 2 2l-8 5h-3l-5-2H2zM11 17h4l1-1" fill="currentColor" fillOpacity=".25" />
    </g>
  ),
  huntersMark: (
    <g {...S}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 2v4m0 12v4M2 12h4m12 0h4" />
      <path d="M7 9q5 3 10 0l-5 8z" fill="currentColor" stroke="none" />
    </g>
  ),
  entangle: (
    <g {...S}>
      <path d="M8 22C8 14 23 14 19 5q-2-4-5 0M16 22C16 14 2 14 5 2" />
      <path d="M7 12Q5 6 13 6q0 6-6 6M9 21q-7 1-7-6 6-1 7 6M15 20q1-6 7-5-1 6-7 5" fill="currentColor" stroke="none" />
    </g>
  ),
  fogCloud: (
    <g {...S}>
      <path d="M3 13a4 4 0 0 1 3-7 6 6 0 0 1 11 2 4 4 0 0 1 4 6M7 13h9M2 17h12m4 0h3M6 21h13" />
    </g>
  ),
  goodberry: (
    <g {...S}>
      <path d="M12 10Q2 11 3 3q9-1 9 7 1-8 9-7-1 8-9 7" fill="currentColor" fillOpacity=".3" />
      <circle cx="7" cy="14" r="3.4" />
      <circle cx="17" cy="14" r="3.4" />
      <circle cx="12" cy="19" r="2.6" fill="currentColor" />
    </g>
  ),
  eatBerry: (
    <g {...S}>
      <path d="M11 7q0-5 6-5M17 8q-5 2-1 6-2 4 3 4a8.6 8.6 0 1 1-2-10z" fill="currentColor" fillOpacity=".24" />
      <path d="M6 14h6m-3-3v6" />
    </g>
  ),
  thornRain: (
    <g fill="currentColor">
      <path d="M8 2 5 10l3-1-6 9 1-11 1 2zM16 4l-4 11 4-2-9 10L9 9l1 4zM22 2l-3 8 3-1-7 9 1-11 2 2z" />
    </g>
  ),
  faithShield: (
    <g {...S}>
      <path d="M12 5 19 8v4q0 6-7 10-7-4-7-10V8z" fill="currentColor" fillOpacity=".22" />
      <path d="M12 9v8m-3-5h6M3 3l2 2m7-4v1m9 1-2 2" />
    </g>
  ),
  burningFan: (
    <g {...S} strokeWidth={1.6}>
      <path d="M3.2 18.8 11.4 4.2 14 9.5 19.6 6.8 16.5 13 21 13.8 7.4 20.2z" fill="currentColor" fillOpacity="0.24" />
      <path
        d="M3.6 19.2c3-5.2 5.4-10.2 7.8-15M3.6 19.2c5.4-4 10.6-7.6 16-12.4M3.6 19.2c5.8-1.6 11.6-3.2 17.4-5.4"
        strokeWidth={1.9}
      />
      <circle cx="4.4" cy="18.8" r="2.2" fill="currentColor" stroke="none" />
    </g>
  ),
  bolt: <path d="M13.5 2.5 5.5 13h5.5l-1 8.5 8.5-11h-5.5z" fill="currentColor" />,
  lightning: (
    <g {...S}>
      <path d="M13.8 2.8 6.2 12.6h5.4l-1.4 8.6 7.6-9.8h-5.4z" />
      <path d="M4 6.5l2.2 1M19.8 16.5l-2.2 1" strokeWidth={1.5} />
    </g>
  ),
  frost: (
    <g {...S}>
      <path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9" />
      <path d="M10 5l2 2 2-2M10 19l2-2 2 2M5 10l2.5.5-.5 2.5M19 10l-2.5.5.5 2.5" strokeWidth={1.5} />
    </g>
  ),
  droplet: (
    <g {...S}>
      <path d="M12 3.2C8.8 7.8 6.2 11 6.2 14.5a5.8 5.8 0 0 0 11.6 0c0-3.5-2.6-6.7-5.8-11.3z" />
      <path d="M9.3 15a2.6 2.6 0 0 0 2.7 2.5" />
    </g>
  ),
  magicBolt: (
    <g {...S} strokeWidth={1.8}>
      <path d="M4 19.5 14.5 9M12.4 6.2 19.8 4.2 17.8 11.6 14.8 8.8z" fill="currentColor" fillOpacity="0.3" />
      <path d="M3.5 13.2 10 6.8M8.8 5.6 11.8 4.8 11 7.8z" />
      <path d="M10.8 20.5 17.2 14M16.2 12.8 19.2 12 18.4 15z" />
    </g>
  ),
  mistyStep: (
    <g {...S} strokeWidth={1.7}>
      <path d="M7.5 19.5c-2.8-2-4-5-3.4-8.2.8-4.1 4.6-7.1 8.8-7.1 3.7 0 6.8 2.2 7.8 5.4" strokeDasharray="2.5 2" />
      <path d="M13.5 8.5a3.5 3.5 0 1 1-4.8 4.8" />
      <path
        d="M16.5 12 17.7 15.2 21 16.4 17.7 17.6 16.5 20.8 15.3 17.6 12 16.4 15.3 15.2z"
        fill="currentColor"
        stroke="none"
      />
      <circle cx="8" cy="7.5" r="1.4" fill="currentColor" stroke="none" />
    </g>
  ),
  burst: (
    <g {...S}>
      <path d="M12 3 14 8.5 19.8 7.2 16 12l3.8 4.8-5.8-1.3L12 21l-2-5.5-5.8 1.3L8 12 4.2 7.2 10 8.5z" />
      <circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" />
    </g>
  ),
  wind: (
    <g {...S}>
      <path d="M3.5 9h11.5a2.5 2.5 0 1 0-2.5-2.5" />
      <path d="M3.5 13h14.5a2.2 2.2 0 1 1-2.2 2.2" />
      <path d="M5.5 17h7.5a1.8 1.8 0 1 1-1.8 1.8" />
    </g>
  ),
  wingedBoot: (
    <g {...S} strokeWidth={1.7}>
      <path
        d="M10.5 6.5h4.5v6.8l5 2.1c1 .4 1.5 1.2 1.5 2.2v1.9H8v-4.5l2.5-1.8z"
        fill="currentColor"
        fillOpacity="0.24"
      />
      <path d="M10.5 11.2 3.2 7.5c1.8-.8 4.3-.4 7.3 1.4M9.5 13.8 4 11.6c1.5-.3 3.4.2 5.5 1.2" strokeWidth={1.8} />
      <path d="M2.8 18.8h3.4M8 17h13.5" strokeWidth={1.5} />
    </g>
  ),
  disengage: (
    <g {...S} strokeWidth={1.8}>
      <path d="M19.5 16.5c-1.8-6.4-6.4-9.5-11.2-9.5-2.1 0-3.7.7-4.8 1.9" />
      <path d="M6.8 4.6 3.2 9.1 8.6 10.6" />
      <path d="M14.5 13.5 20.5 19.5M20.5 13.5 14.5 19.5" strokeWidth={1.9} />
    </g>
  ),
  dodge: (
    <g {...S} strokeWidth={1.7}>
      <circle cx="12" cy="7.2" r="2.3" fill="currentColor" stroke="none" />
      <path d="M12 10.6v4.6l-2.6 4.4M12 15.2l2.8 4.4M9.2 12.6l2.8-1.4 2.8 1.4" strokeWidth={1.9} />
      <path d="M4.2 8.2a9 9 0 0 1 4.2-4.6M19.8 8.2a9 9 0 0 0-4.2-4.6M3.5 14.2a9 9 0 0 0 2.5 5.2M20.5 14.2a9 9 0 0 1-2.5 5.2" />
    </g>
  ),
  stealth: (
    <g {...S} strokeWidth={1.7}>
      <path d="M12 3.2 4.4 12.8l2 7.4h11.2l2-7.4z" fill="currentColor" fillOpacity="0.22" />
      <path d="M7.4 13.6c1.4-1.5 3.1-2.2 4.6-2.2s3.2.7 4.6 2.2c-1.4 1.5-3.1 2.2-4.6 2.2s-3.2-.7-4.6-2.2z" />
      <circle cx="12" cy="13.6" r="1.4" fill="currentColor" stroke="none" />
    </g>
  ),
  shove: (
    <g {...S} strokeWidth={1.8}>
      <path
        d="M3.2 10.5h7.6l2.4-2.2a1.6 1.6 0 0 1 2.2 2.2l-1.5 1.5 1.5 1.5a1.6 1.6 0 0 1-2.2 2.2l-2.4-2.2H3.2z"
        fill="currentColor"
        fillOpacity="0.24"
      />
      <path d="M17.2 6.5c2.2 2.4 2.2 8.6 0 11M20.2 4.5c2.4 3.4 2.4 11.6 0 15" strokeWidth={1.9} />
    </g>
  ),
  trip: (
    <g {...S} strokeWidth={1.8}>
      <path d="M3.5 17.2c4.8 2.6 11.4 2.2 16.5-1.6" />
      <path d="M16.2 13.8 20.5 15.2 18.8 19.6" />
      <circle cx="11.8" cy="6.2" r="2.1" fill="currentColor" stroke="none" />
      <path d="M11.4 9.2 9.4 13.8M11.4 10.4 15.5 11.8M9.4 13.8 5.6 14.8" />
    </g>
  ),
  riposte: (
    <g {...S} strokeWidth={1.7}>
      <path d="M4.5 7.5 9.5 5.4v5.2c0 3.2-1.8 5.6-5 6.8" fill="currentColor" fillOpacity="0.2" />
      <path d="M10.5 17.5 19.8 4.8M15.2 5.2 19.8 4.8 19.5 9.4" strokeWidth={2.1} />
      <path d="M9.2 10.8 12.6 12.2" strokeWidth={1.6} />
    </g>
  ),
  leap: (
    <g {...S}>
      <path d="M4 18.5c2.2-6.5 6.2-11 11.5-11 2.2 0 3.7.8 4.8 2.2" />
      <path d="M16.5 6.2 20.5 9.8 16 11.5" />
      <path d="M3.5 19.5h5M16.5 19.5h4" />
    </g>
  ),
  flask: (
    <g {...S} strokeWidth={1.7}>
      <path
        d="M9.4 3.2h5.2M10.4 3.2v4.4L5.6 14.8a4.6 4.6 0 0 0 3.9 6.8h5a4.6 4.6 0 0 0 3.9-6.8l-4.8-7.2V3.2"
        fill="currentColor"
        fillOpacity="0.2"
      />
      <path d="M6.8 15.2h10.4" />
      <path d="M12 12.4v5.2M9.4 15h5.2" strokeWidth={2} />
    </g>
  ),
  target: (
    <g {...S}>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="4.2" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </g>
  ),
  crosshair: (
    <g {...S}>
      <circle cx="12" cy="12" r="6.5" />
      <path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
    </g>
  ),
  grapple: (
    <g {...S}>
      <path d="M6.5 9.5a4.5 4.5 0 0 1 7.5-3.3l1.5 1.5" />
      <path d="M17.5 14.5a4.5 4.5 0 0 1-7.5 3.3l-1.5-1.5" />
      <path d="M9 12h6M9.5 9.5 7 12l2.5 2.5M14.5 9.5 17 12l-2.5 2.5" />
    </g>
  ),
  hourglass: (
    <g {...S}>
      <path d="M6.5 3.5h11M6.5 20.5h11" />
      <path d="M7.5 3.5v3.2a4.5 4.5 0 0 0 2.3 3.9L12 12l-2.2 1.4a4.5 4.5 0 0 0-2.3 3.9v3.2" />
      <path d="M16.5 3.5v3.2a4.5 4.5 0 0 1-2.3 3.9L12 12l2.2 1.4a4.5 4.5 0 0 1 2.3 3.9v3.2" />
      <path d="M9.5 18.5h5" />
    </g>
  ),
  ghost: (
    <g {...S}>
      <path d="M6 19.5V11a6 6 0 1 1 12 0v8.5l-2-1.8-2 1.8-2-1.8-2 1.8-2-1.8z" />
      <circle cx="9.8" cy="10.8" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="14.2" cy="10.8" r="1.2" fill="currentColor" stroke="none" />
    </g>
  ),
  mask: (
    <g {...S}>
      <path d="M3.5 9.5c2.5-2.5 14.5-2.5 17 0 0 5-3.2 8.2-6 8.2-1.3 0-2-.8-2.5-1.7-.5.9-1.2 1.7-2.5 1.7-2.8 0-6-3.2-6-8.2z" />
      <ellipse cx="8.8" cy="12" rx="1.6" ry="1" fill="currentColor" stroke="none" />
      <ellipse cx="15.2" cy="12" rx="1.6" ry="1" fill="currentColor" stroke="none" />
    </g>
  ),
  search: (
    <g {...S}>
      <circle cx="10.8" cy="10.8" r="6" />
      <path d="m15.3 15.3 4.7 4.7" strokeWidth={2.2} />
    </g>
  ),
  chevron: <path d="M6.5 4.5 17.5 12 6.5 19.5 9.5 12z" fill="currentColor" />,
  history: (
    <g {...S}>
      <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9" />
      <path d="M4.5 4.5V9H9" />
      <path d="M12 8v4.2l2.8 1.8" />
    </g>
  ),
  coin: (
    <g {...S}>
      <ellipse cx="12" cy="12" rx="7.5" ry="7.5" />
      <path d="M12 7.5v9M9.5 9.5h4a1.5 1.5 0 0 1 0 3h-3a1.5 1.5 0 0 0 0 3h4" />
    </g>
  ),
  weight: (
    <g {...S}>
      <circle cx="12" cy="6" r="2.3" />
      <path d="M6.5 8.5h11l2.5 11.5H4z" />
    </g>
  ),
  lock: (
    <g {...S}>
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
    </g>
  ),
  palette: (
    <g {...S}>
      <path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.4 0 1.9-1 1.4-2.1-.6-1.3.2-2.4 1.6-2.4h2.2a3.3 3.3 0 0 0 3.3-3.4C20.5 7.2 16.7 3.5 12 3.5z" />
      <circle cx="8" cy="11" r="1.2" fill="currentColor" />
      <circle cx="11.5" cy="7.5" r="1.2" fill="currentColor" />
      <circle cx="16" cy="9" r="1.2" fill="currentColor" />
    </g>
  ),
  close: (
    <g {...S} strokeWidth={2.2}>
      <path d="M6 6l12 12M18 6 6 18" />
    </g>
  ),
  arrow: (
    <g {...S}>
      <path d="M4 12h15M14 7l5 5-5 5" />
    </g>
  ),
  boot: (
    <g {...S}>
      <path d="M8 3.5h5v9l6 2.5c1 .4 1.5 1.3 1.5 2.3V19.5H5.5V14L8 12z" />
      <path d="M5.5 16.5h15" />
    </g>
  ),
  swirl: (
    <g {...S}>
      <path d="M4 9.5c4-4 12-4 15 0M5 14c3-3 10-3 13 0M7.5 18.5c2-1.6 7-1.6 9 0" />
    </g>
  ),
  hand: (
    <g {...S}>
      <path d="M7.5 12.5V6.8a1.4 1.4 0 0 1 2.8 0v4.7M10.3 11V5a1.4 1.4 0 0 1 2.8 0v6M13.1 11V6.2a1.4 1.4 0 0 1 2.8 0v6.3" />
      <path d="M15.9 12.5V9.6a1.4 1.4 0 0 1 2.8 0v4.8c0 3.6-2.6 6.1-6.2 6.1-2.6 0-4-1.1-5.3-3.2L5 14.1a1.3 1.3 0 0 1 2.2-1.4l.3.4" />
    </g>
  ),
  push: (
    <g {...S}>
      <path d="M3.5 12h10M9.5 7.5l4.5 4.5-4.5 4.5" />
      <path d="M17.5 4.5v15M20.5 7v10" />
    </g>
  ),
  status: (
    <g {...S}>
      <path d="M12 3.2 20 8v8l-8 4.8L4 16V8z" />
      <circle cx="12" cy="12" r="2.6" fill="currentColor" />
    </g>
  ),
  potion: (
    <g {...S}>
      <path d="M10 3.5h4M10.5 3.5v4.2L6 13.4a6 6 0 1 0 12 0l-4.5-5.7V3.5" />
      <path d="M7 14.5h10" />
    </g>
  ),
  ring: (
    <g {...S}>
      <circle cx="12" cy="14" r="6" />
      <path d="M9.5 5.5 12 3l2.5 2.5L12 8z" fill="currentColor" />
    </g>
  ),
  armor: (
    <g {...S}>
      <path d="M8 3.5 5 5v6l2 1v8.5h10V12l2-1V5l-3-1.5c-.7 1.6-2.2 2.5-4 2.5s-3.3-.9-4-2.5z" />
      <path d="M9.5 12.5h5M9.5 16h5" />
    </g>
  ),
  helm: (
    <g {...S}>
      <path d="M4.5 14.5a7.5 7.5 0 0 1 15 0v5h-5v-4h-5v4h-5z" />
      <path d="M12 7v8.5" />
    </g>
  ),
  cloak: (
    <g {...S}>
      <path d="M9 3.5h6l1 3 3.5 14H4.5L8 6.5z" />
      <path d="M12 6.5v14" />
    </g>
  ),
  glove: (
    <g {...S}>
      <path d="M7 20.5v-5l-2-3.5a1.4 1.4 0 0 1 2.3-1.6L9 12.5V5a1.3 1.3 0 0 1 2.6 0v5-6.5a1.3 1.3 0 0 1 2.6 0V10V5a1.3 1.3 0 0 1 2.6 0v9c0 3-1.4 5-2.8 6.5z" />
    </g>
  ),
  amulet: (
    <g {...S}>
      <path d="M5 3.5c0 5 3 8.5 7 8.5s7-3.5 7-8.5" />
      <path d="M12 12 15.5 16 12 20.5 8.5 16z" fill="currentColor" />
    </g>
  ),
  bow: (
    <g {...S} strokeWidth={1.8}>
      <path d="M6.4 3.5c6.6 2.2 11.4 7.3 13.8 14.2" strokeWidth={2.2} />
      <path d="M6.4 3.5 20.2 17.7" strokeWidth={1.1} strokeDasharray="1.6 1.8" />
      <path d="M3.8 20.2 19.2 4.8" strokeWidth={2} />
      <path d="M14.2 4.8h5v5" strokeWidth={2} />
      <path d="M3.6 16.8 6.8 20M6.8 17.2 3.6 20.4" strokeWidth={1.4} />
    </g>
  ),
  crown: (
    <g {...S}>
      <path d="M4 17.5 3 7.5l5 4 4-6.5 4 6.5 5-4-1 10z" />
      <path d="M4.5 20.5h15" />
    </g>
  ),
  gear: (
    <g {...S}>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" />
    </g>
  ),
  eye: (
    <g {...S}>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" fill="currentColor" />
    </g>
  ),
  warning: (
    <g {...S}>
      <path d="M12 3.5 21.5 20h-19z" />
      <path d="M12 9.5v5M12 17.3v.2" />
    </g>
  ),
  check: (
    <g {...S} strokeWidth={2.4}>
      <path d="M4.5 12.5 9.5 17.5 19.5 6.5" />
    </g>
  ),
};

export function Glyph(props: { name: GlyphName; className?: string; title?: string }) {
  return (
    // biome-ignore lint/a11y/noSvgWithoutTitle: без `title` глиф декоративный (`aria-hidden`), с ним — `role="img"` и `<title>`
    <svg
      className={props.className ? `lp-glyph ${props.className}` : 'lp-glyph'}
      viewBox="0 0 24 24"
      aria-hidden={props.title ? undefined : true}
      role={props.title ? 'img' : undefined}
    >
      {props.title ? <title>{props.title}</title> : null}
      {PATHS[props.name]}
    </svg>
  );
}
