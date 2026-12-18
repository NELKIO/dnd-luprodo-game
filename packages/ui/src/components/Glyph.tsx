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
  | 'bell'
  | 'concentration'
  | 'd20'
  | 'shield'
  | 'heart'
  | 'skull'
  | 'downed'
  | 'chain'
  | 'sword'
  | 'bag'
  | 'book'
  | 'scroll'
  | 'menu'
  | 'star'
  | 'inspiration'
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
  | 'check'
  | 'die';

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
  bell: (
    <g {...S}>
      <path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 2H5z" />
      <path d="M10 20.5a2 2 0 0 0 4 0" />
      <path className="lp-bell__strike" d="M4 4l16 17" strokeWidth={2.2} />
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
  shield: <path d="M12 2.8 19.5 5.5v6c0 4.6-3.2 8.2-7.5 9.7-4.3-1.5-7.5-5.1-7.5-9.7v-6z" fill="currentColor" />,
  heart: (
    <path
      d="M12 20.5s-7.8-4.6-7.8-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.8 2.7c0 5.6-7.8 10.2-7.8 10.2z"
      fill="currentColor"
    />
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
    <g {...S}>
      <path d="M14.5 4.5H19.5V9.5L9.5 19.5 4.5 14.5z" />
      <path d="M6.5 13.5 3 17l4 4 3.5-3.5" />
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
    <g {...S}>
      <path d="M6 3.5c7 2 11.5 7.5 14 14.5" />
      <path d="M6 3.5 20 18" strokeDasharray="1.5 2" />
      <path d="M3.5 20.5 14 10M3.5 20.5l.5-3.5M3.5 20.5l3.5-.5" />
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
