/**
 * `@luprodo/skin-s5` — скин S5 «Настольная диорама»: карта среза — картонно-войлочный макет на деревянном столе,
 * персонажи — бумажные стенди на подставках, каждый бросок — физические кости в лотке (cannon-es, детерминированно,
 * «докатка» до результата ядра), UI — раскладка `tabletop` (пергамент, кожа, латунь).
 */
import type { SkinModule } from '@luprodo/render-core';
import type { UiOverrides } from '@luprodo/ui';
import { createTabletopRenderer } from './renderer';

export { DIE_KINDS, type DieKind, dieShape, parseDice, valueUp } from './dice/polyhedra';
export { type DiceTrack, hashSeed, mulberry32, simulateThrow } from './dice/sim';
export { DICE_SCHEMES, type DiceSchemeId, staticDie } from './dice/view';
export { BOARD_MARGIN, buildDiorama, TABLE_Y } from './diorama';
export { S5_OVERLAY_STYLE } from './overlayStyle';
export { damageDice, rollDice, rollLabel } from './present';
export {
  createTabletopRenderer,
  DEFAULT_INSET,
  type TabletopRenderer,
  type TabletopRendererOptions,
  type TabletopStats,
} from './renderer';
export { STANDEE_ART, type StandeeDef, standeeDefFor } from './standees';

export const s5Skin: SkinModule<UiOverrides> = {
  id: 's5-tabletop',
  title: 'ui.hub.skin.s5-tabletop.title',
  theme: {
    cssUrl: new URL('./theme.css', import.meta.url).href,
    layout: 'tabletop',
    fonts: ['Caveat', 'Literata'],
  },
  createRenderer: (ctx) => createTabletopRenderer(ctx),
};

export default s5Skin;
