import type { ContentBundle } from '@luprodo/rules';
import type { CharacterDraft } from './builder';
import { importCharacterJson } from './storage';

const PREFIX = 'LUPRODO1:';
// Wire order is fixed for version 1. Short keys also compress nested feat and appearance records.
const keys = [
  'id',
  'name',
  'level',
  'classId',
  'subclassId',
  'speciesId',
  'backgroundId',
  'abilityMethod',
  'baseAbilities',
  'backgroundBonuses',
  'skills',
  'weaponMasteries',
  'cantrips',
  'spells',
  'equipment',
  'consumables',
  'appearance',
  'magicItems',
  'notes',
  'divineOrderId',
  'fightingStyleId',
  'secondFightingStyleId',
  'primalOrderId',
  'blessedStrikesId',
  'elementalFuryId',
  'elementalAffinityId',
  'maneuverIds',
  'invocationIds',
  'metamagicIds',
  'speciesLineageId',
  'originFeatId',
  'featId',
  'featAbility',
  'asiBonuses',
  'extraFeats',
  'expertiseSkills',
  'mysticArcanum',
  'preparedSpells',
  'savantSpells',
  'studentSkill',
  'magicalDiscoveriesSpells',
  'outfitStyle',
  'bodyType',
  'heightScale',
  'skinTone',
  'hairStyle',
  'hairColor',
  'eyeColor',
  'facialHair',
  'headgear',
  'cloakStyle',
  'faceMark',
  'outfitPrimary',
  'outfitSecondary',
  'accentColor',
  'cloakColor',
  'portraitId',
  'mainHand',
  'offHand',
  'ranged',
  'body',
  'ring1',
  'str',
  'dex',
  'con',
  'int',
  'wis',
  'cha',
  'spellMastery',
  'signatureSpells',
  'energyResistances',
  'boonExpertise',
];
const MAX_BYTES = 131072;
const tokens = new Map(keys.map((key, i) => [key, `~${i.toString(36)}`]));
const expanded = new Map([...tokens].map(([key, token]) => [token, key]));
function remap(value: unknown, dictionary: Map<string, string>, depth = 0): unknown {
  if (depth > 8) throw Error('creator.invalidCode');
  if (Array.isArray(value)) return value.map((v) => remap(v, dictionary, depth + 1));
  if (!value || typeof value !== 'object') return value;
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    const key = dictionary.get(k) ?? k;
    if (
      key.startsWith('~') ||
      Object.hasOwn(Object.prototype, key) ||
      key === 'prototype' ||
      Object.hasOwn(result, key)
    ) {
      if (dictionary !== tokens || !dictionary.has(k)) throw Error('creator.invalidCode');
    }
    result[key] = remap(v, dictionary, depth + 1);
  }
  return result;
}

// A transcription check, not an authenticity guarantee. Validate the build independently.
function checksum(bytes: Uint8Array) {
  let hash = 2166136261;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619);
  return (hash >>> 0).toString(36);
}
function base64Url(bytes: Uint8Array) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
export function encodeCharacterCode(draft: CharacterDraft): string {
  const bytes = new TextEncoder().encode(JSON.stringify(remap(draft, tokens)));
  if (bytes.length > MAX_BYTES) throw Error('creator.codeTooLong');
  return `${PREFIX}${base64Url(bytes)}.${checksum(bytes)}`;
}
export function decodeCharacterCode(input: string, content?: ContentBundle): CharacterDraft {
  if (typeof input !== 'string' || input.length > MAX_BYTES * 1.4) throw Error('creator.invalidCode');
  let code = input.trim();
  if (/^https?:\/\//i.test(code)) code = code.slice(code.indexOf('#') + 1);
  if (!code.startsWith(PREFIX))
    throw Error(/^LUPRODO\d+:/.test(code) ? 'creator.unsupportedVersion' : 'creator.invalidCode');
  try {
    const match = /^([\w-]+)\.([a-z0-9]{1,7})$/.exec(code.slice(PREFIX.length));
    if (!match?.[1]) throw Error();
    const bytes = Uint8Array.from(atob(match[1].replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
    if (bytes.length > MAX_BYTES || base64Url(bytes) !== match[1] || checksum(bytes) !== match[2]) throw Error();
    const draft = remap(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)), expanded);
    return importCharacterJson(JSON.stringify({ version: 1, draft }), content);
  } catch {
    throw Error('creator.invalidCode');
  }
}
