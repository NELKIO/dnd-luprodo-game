/**
 * Реестр паков (статические импорты — `loadBundle` синхронный) и граф допустимых зависимостей между паками.
 */
import type { ContentLicense, PackId } from '@luprodo/rules';
import { campaignStage0 } from '../packs/campaign-stage0';
import { coreSrd521 } from '../packs/core-srd521';
import { extended2024 } from '../packs/extended-2024';
import { homerulesBg3style } from '../packs/homerules-bg3style';
import { original } from '../packs/original';
import type { ContentPack } from './pack';

export const STAGE0_PACKS = [
  'core-srd521',
  'original',
  'homerules-bg3style',
  'extended-2024',
  'campaign-stage0',
] as const;

export const PACKS: Readonly<Record<PackId, ContentPack>> = {
  'core-srd521': coreSrd521,
  original,
  'homerules-bg3style': homerulesBg3style,
  'extended-2024': extended2024,
  'campaign-stage0': campaignStage0,
};

/** Паки публичной сборки (юридический документ §8.3): без `extended-2024`. */
export const PUBLIC_PACKS: readonly PackId[] = ['core-srd521', 'original', 'homerules-bg3style'];

/** На записи каких паков может ссылаться запись пака (публичные паки не видят `extended-2024`). */
export const PACK_DEPS: Readonly<Record<PackId, readonly PackId[]>> = {
  'core-srd521': ['core-srd521'],
  original: ['core-srd521', 'original'],
  'homerules-bg3style': ['core-srd521', 'original', 'homerules-bg3style'],
  'extended-2024': ['core-srd521', 'original', 'extended-2024'],
  'campaign-stage0': ['core-srd521', 'original', 'homerules-bg3style', 'extended-2024', 'campaign-stage0'],
};

/** Допустимые лицензии записей пака. Кампания может нести статы SRD (CC-BY-4.0) под своими именами. */
export const PACK_LICENSES: Readonly<Record<PackId, readonly ContentLicense[]>> = {
  'core-srd521': ['CC-BY-4.0'],
  original: ['project'],
  'homerules-bg3style': ['project'],
  'extended-2024': ['proprietary-internal'],
  'campaign-stage0': ['project', 'CC-BY-4.0'],
};
