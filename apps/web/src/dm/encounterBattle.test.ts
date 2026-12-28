import { buildBattleScenario, validateBattleConfig } from '@luprodo/game';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { appContent, appT } from '../content';
import { dmLoc } from '../i18n/dmLoc';
import { EncounterPanel } from './EncounterPanel';
import { buildEncounterBattleConfig } from './encounterBattle';

const content = appContent();
const t = appT('en');
const encounter = {
  players: 4,
  level: 16,
  templateIds: ['wolf', 'adultCrimsonDragon', 'wolf', 'bandit', 'wolf', 'wolf'],
};

describe('DM encounter battle', () => {
  it('starts combat at both team limits with distinct local heroes and the exact ordered AI wave', () => {
    const config = buildEncounterBattleConfig(encounter, content, t);
    if (!config) throw Error('Expected a playable encounter');
    expect(validateBattleConfig(config, content).errors).toEqual([]);
    expect(config).toMatchObject({ mode: 'pve', localPlayerId: 'p1', arenaId: 'academyHall' });
    expect(config.alpha).toHaveLength(4);
    expect(new Set(config.alpha.map((s) => s.displayName)).size).toBe(4);
    expect(config.alpha[0]?.displayName).toBe(t('ui.archetype.vanguard'));
    for (const hero of config.alpha) {
      expect(hero).toMatchObject({ team: 'alpha', controller: 'p1', source: { kind: 'custom', draft: { level: 16 } } });
    }
    expect(config.beta.map((s) => s.source)).toEqual(
      encounter.templateIds.map((templateId) => ({ kind: 'template', templateId })),
    );
    const { state } = buildBattleScenario(config);
    expect(state.mode).toBe('combat');
    for (const slot of [...config.alpha, ...config.beta]) {
      expect(state.entities[slot.slotId]?.controller).toBe(slot.team === 'alpha' ? 'p1' : 'ai');
    }
  });

  it('supports a level-one solo party and skips arenas without sufficient spawns', () => {
    const hall = content.maps.academyHall;
    if (!hall) throw Error('Missing Academy Hall');
    const maps = { ...content.maps, academyHall: { ...hall, spawns: [] } };
    const solo = { players: 1, level: 1, templateIds: ['wolf'] };
    const config = buildEncounterBattleConfig(solo, { ...content, maps }, appT('ru'));
    expect(config).toMatchObject({
      arenaId: 'provincialRoad',
      alpha: [{ displayName: appT('ru')('ui.archetype.vanguard'), source: { draft: { level: 1 } } }],
    });
    expect(buildEncounterBattleConfig(solo, { ...content, maps: { academyHall: maps.academyHall } }, t)).toBeNull();
  });

  it('rejects invalid party sizes, levels, unavailable enemies and oversized waves without truncating', () => {
    for (const players of [0, 1.5, 5, 8, Number.NaN]) {
      expect(buildEncounterBattleConfig({ ...encounter, players }, content, t)).toBeNull();
    }
    for (const level of [0, 2.5, 21, Number.NaN]) {
      expect(buildEncounterBattleConfig({ ...encounter, level }, content, t)).toBeNull();
    }
    for (const templateIds of [
      [],
      ['wolf', 'missing'],
      ['pim'],
      ['spiritualWeaponToken'],
      new Array(1),
      Array(7).fill('wolf'),
    ]) {
      expect(buildEncounterBattleConfig({ ...encounter, templateIds }, content, t)).toBeNull();
    }
  });

  it.each(['ru', 'en'] as const)('shows launch only with a host and disables it for an empty wave (%s)', (lang) => {
    const props = { t: appT(lang), participants: [], load: vi.fn() };
    const standalone = renderToStaticMarkup(createElement(EncounterPanel, props));
    const hosted = renderToStaticMarkup(createElement(EncounterPanel, { ...props, launch: vi.fn() }));
    expect(standalone).not.toContain(dmLoc(lang, 'launch'));
    expect(standalone).toContain(dmLoc(lang, 'load'));
    expect(hosted).toContain(`disabled="">${dmLoc(lang, 'launch')}</button>`);
    expect(hosted).toContain(dmLoc(lang, 'battleParty'));
  });
});
