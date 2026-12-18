/**
 * Тактические оверлеи S5 — «мелом и карандашом по макету»: белый меловой путь с засечками по 1,5 м, шаблон AoE
 * штриховкой (как вырезанный из прозрачной плёнки шаблон с разметкой), пунктирные круги дальности.
 * Смешивание обычное (мел белый — `multiply` его бы съел).
 */
import { mergeOverlayStyle, OVERLAY_STYLES, type OverlayStyle } from '@luprodo/render-core';

export const S5_OVERLAY_STYLE: OverlayStyle = mergeOverlayStyle(OVERLAY_STYLES.tabletop, {
  blending: 'normal',
  depthTest: true,
  lift: 0.035,
  softness: 0.05,
  glow: { strength: 0.22, width: 0.14 },
  path: {
    reachable: '#fbf6e8',
    unreachable: '#e0694f',
    width: 0.13,
    dash: [0.24, 0.16],
    tickColor: '#2b2a3a',
    tickSpacing: 1.5,
  },
  aoe: {
    fill: '#ff8a4c',
    edge: '#fff4e0',
    fillOpacity: 0.5,
    edgeWidth: 0.12,
    pulse: 0,
    pattern: { kind: 'hatch', scale: 0.32, angle: 35 },
  },
  rings: { move: '#fbf6e8', action: '#f2cc8f', width: 0.08, dash: [0.38, 0.22], moveFillOpacity: 0.05 },
  highlight: {
    colors: {
      ally: '#7ee08f',
      enemy: '#ff5a48',
      neutral: '#ffd166',
      interactable: '#fff1c9',
      target: '#ffa62b',
      invalid: '#8a8a8a',
      selected: '#ffffff',
    },
    width: 0.1,
    gap: 0.1,
  },
  markers: { size: 0.8, iconSize: 0.62, iconHeight: 3.4 },
});
