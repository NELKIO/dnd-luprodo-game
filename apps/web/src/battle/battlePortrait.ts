import { createArt } from '@luprodo/ui';
import { assetUrl } from '../baseUrl';
import { portraitUrl as paintedPortrait } from '../content';

// Standalone boss portraits are served by the UI art resolver outside the painted atlas.
const standalone = createArt({}, assetUrl('assets'), 'painted');
export const portraitUrl = (id: string | undefined) => standalone.portrait(id) ?? paintedPortrait(id);
