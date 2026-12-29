/**
 * Каталог арен, противников и архетипов героев для боевого симулятора и конструктора персонажей.
 * Позволяет UI и игровому слою запрашивать доступные арены и шаблоны без хардкода.
 */
import type { LocKey } from '@luprodo/rules';

export interface BattleArenaMeta {
  readonly id: string;
  readonly nameKey: LocKey;
  readonly indoor: boolean;
  readonly size: { readonly w: number; readonly d: number };
  readonly teamASpawnIds: readonly string[];
  readonly teamBSpawnIds: readonly string[];
  readonly defaultAtmosphere: 'sakura' | 'twilight';
}

export interface BattleEnemyMeta {
  readonly templateId: string;
  readonly cr: number;
  readonly role: 'tank' | 'melee' | 'ranged' | 'caster' | 'skirmisher' | 'beast' | 'boss';
}

export interface BattleHeroPresetMeta {
  readonly templateId: string;
  readonly classId: string;
  readonly role: 'tank' | 'striker' | 'healer' | 'caster';
}

export interface EncounterPresetMeta {
  readonly id: string;
  readonly nameKey: LocKey;
  readonly recommendedLevel: number;
  /** Four heroes unless the encounter explicitly targets a smaller party. */
  readonly partySize?: number;
  readonly tier: 'starter' | 'standard' | 'hard' | 'elite' | 'epic';
  readonly templateIds: readonly string[];
}

export const BATTLE_ARENAS: readonly BattleArenaMeta[] = [
  {
    id: 'academyHall',
    nameKey: 'content.campaign-stage0.map.academyHall.name',
    indoor: true,
    size: { w: 38, d: 36 },
    teamASpawnIds: ['teamA_1', 'teamA_2', 'teamA_3', 'teamA_4'],
    teamBSpawnIds: ['teamB_1', 'teamB_2', 'teamB_3', 'teamB_4', 'teamB_5', 'teamB_6'],
    defaultAtmosphere: 'sakura',
  },
  {
    id: 'provincialRoad',
    nameKey: 'content.campaign-stage0.map.provincialRoad.name',
    indoor: false,
    size: { w: 44, d: 36 },
    teamASpawnIds: ['teamA_1', 'teamA_2', 'teamA_3', 'teamA_4'],
    teamBSpawnIds: ['teamB_1', 'teamB_2', 'teamB_3', 'teamB_4', 'teamB_5', 'teamB_6'],
    defaultAtmosphere: 'sakura',
  },
  {
    id: 'throneHall',
    nameKey: 'content.campaign-stage0.map.throneHall.name',
    indoor: true,
    size: { w: 42, d: 34 },
    teamASpawnIds: ['teamA_1', 'teamA_2', 'teamA_3', 'teamA_4'],
    teamBSpawnIds: ['teamB_1', 'teamB_2', 'teamB_3', 'teamB_4', 'teamB_5', 'teamB_6'],
    defaultAtmosphere: 'sakura',
  },
  {
    id: 'astralBridge',
    nameKey: 'content.campaign-stage0.map.astralBridge.name',
    indoor: false,
    size: { w: 44, d: 34 },
    teamASpawnIds: ['teamA_1', 'teamA_2', 'teamA_3', 'teamA_4'],
    teamBSpawnIds: ['teamB_1', 'teamB_2', 'teamB_3', 'teamB_4', 'teamB_5', 'teamB_6'],
    defaultAtmosphere: 'twilight',
  },
  {
    id: 'caravanAmbush',
    nameKey: 'content.campaign-stage0.map.caravanAmbush.name',
    indoor: false,
    size: { w: 44, d: 36 },
    teamASpawnIds: ['kairen', 'ilvera', 'tamir', 'pim'],
    teamBSpawnIds: [
      'caravanCaptain',
      'caravanMage',
      'caravanGuard1',
      'caravanGuard2',
      'caravanScout1',
      'caravanScout2',
    ],
    defaultAtmosphere: 'sakura',
  },
  {
    id: 'trialCourtyard',
    nameKey: 'content.campaign-stage0.map.trialCourtyard.name',
    indoor: false,
    size: { w: 32, d: 32 },
    teamASpawnIds: ['kairen', 'ilvera', 'tamir', 'pim'],
    teamBSpawnIds: ['corvin', 'bandit1', 'bandit2', 'wolf', 'lissa', 'skeleton1', 'skeleton2'],
    defaultAtmosphere: 'sakura',
  },
  ...(
    [
      ['floodedArchive', 36, 28, true],
      ['skyOrrery', 44, 34, false],
      ['eclipseForge', 40, 32, true],
    ] as const
  ).map(
    ([id, w, d, indoor]): BattleArenaMeta => ({
      id,
      nameKey: `content.campaign-stage0.map.${id}.name`,
      indoor,
      size: { w, d },
      teamASpawnIds: ['teamA_1', 'teamA_2', 'teamA_3', 'teamA_4'],
      teamBSpawnIds: ['teamB_1', 'teamB_2', 'teamB_3', 'teamB_4', 'teamB_5', 'teamB_6'],
      defaultAtmosphere: 'twilight',
    }),
  ),
] as const;

export const MYTHIC_BOSSES = [
  { templateId: 'astralStarTitan', cr: 17, role: 'boss' },
  { templateId: 'pitFiendSovereign', cr: 18, role: 'boss' },
  { templateId: 'eclipseArchlich', cr: 19, role: 'boss' },
  { templateId: 'ancientMagmaWyrm', cr: 20, role: 'boss' },
] as const satisfies readonly BattleEnemyMeta[];

export const BATTLE_ENEMIES: readonly BattleEnemyMeta[] = [
  { templateId: 'bandit', cr: 0.125, role: 'melee' },
  { templateId: 'goblin', cr: 0.25, role: 'ranged' },
  { templateId: 'goblinArcher', cr: 0.25, role: 'ranged' },
  { templateId: 'skeleton', cr: 0.25, role: 'ranged' },
  { templateId: 'skeletonArcher', cr: 0.25, role: 'ranged' },
  { templateId: 'wolf', cr: 0.25, role: 'beast' },
  { templateId: 'scout', cr: 0.5, role: 'ranged' },
  { templateId: 'direWolf', cr: 1, role: 'beast' },
  { templateId: 'banditBruiser', cr: 1, role: 'melee' },
  { templateId: 'orcBerserker', cr: 1, role: 'melee' },
  { templateId: 'cultistPyromancer', cr: 1, role: 'caster' },
  { templateId: 'battleMage', cr: 2, role: 'caster' },
  { templateId: 'assassin', cr: 2, role: 'ranged' },
  { templateId: 'banditCaptain', cr: 2, role: 'boss' },
  { templateId: 'royalGuard', cr: 2, role: 'tank' },
  { templateId: 'spellbreakerKnight', cr: 3, role: 'skirmisher' },
  { templateId: 'minotaurCharger', cr: 3, role: 'melee' },
  { templateId: 'wraithReaper', cr: 3, role: 'skirmisher' },
  { templateId: 'eclipseArchmage', cr: 4, role: 'caster' },
  { templateId: 'stoneGargoyle', cr: 4, role: 'tank' },
  { templateId: 'manticoreHunter', cr: 4, role: 'ranged' },
  { templateId: 'flameElemental', cr: 5, role: 'melee' },
  { templateId: 'trollRegenerator', cr: 5, role: 'tank' },
  { templateId: 'usurperKing', cr: 5, role: 'boss' },
  { templateId: 'eclipsePaladin', cr: 6, role: 'tank' },
  { templateId: 'primordialBehemoth', cr: 6, role: 'beast' },
  { templateId: 'shadowBladeMaster', cr: 6, role: 'skirmisher' },
  { templateId: 'abyssalArchmage', cr: 7, role: 'caster' },
  { templateId: 'highInquisitor', cr: 7, role: 'boss' },
  { templateId: 'astralDreadKnight', cr: 8, role: 'tank' },
  { templateId: 'frostGiantJarlkyn', cr: 8, role: 'melee' },
  { templateId: 'eclipseGrandWarlock', cr: 9, role: 'caster' },
  { templateId: 'boneGolem', cr: 9, role: 'tank' },
  { templateId: 'abyssalHydra', cr: 10, role: 'beast' },
  { templateId: 'youngObsidianDragon', cr: 10, role: 'boss' },
  { templateId: 'hornedAbyssalFiend', cr: 11, role: 'melee' },
  { templateId: 'arcaneArchon', cr: 11, role: 'caster' },
  { templateId: 'archmageOfEclipse', cr: 12, role: 'boss' },
  { templateId: 'titanIronGolem', cr: 12, role: 'tank' },
  { templateId: 'stormTempestGiant', cr: 13, role: 'melee' },
  { templateId: 'vampireDreadLord', cr: 13, role: 'skirmisher' },
  { templateId: 'starspawnBeholder', cr: 14, role: 'boss' },
  { templateId: 'adultCrimsonDragon', cr: 14, role: 'boss' },
  { templateId: 'deathKnightMarshal', cr: 14, role: 'melee' },
  { templateId: 'solarSeraph', cr: 15, role: 'skirmisher' },
  { templateId: 'dreadLichSovereign', cr: 15, role: 'boss' },
  { templateId: 'abyssalBalorOverlord', cr: 16, role: 'boss' },
  { templateId: 'imperialEclipseEmperor', cr: 16, role: 'boss' },
  { templateId: 'chronoArchon', cr: 17, role: 'caster' },
  ...MYTHIC_BOSSES,
] as const;

export const BATTLE_HERO_PRESETS: readonly BattleHeroPresetMeta[] = [
  { templateId: 'kairen', classId: 'fighter', role: 'tank' },
  { templateId: 'ilvera', classId: 'rogue', role: 'striker' },
  { templateId: 'tamir', classId: 'cleric', role: 'healer' },
  { templateId: 'pim', classId: 'wizard', role: 'caster' },
] as const;

export const ENCOUNTER_PRESETS: readonly EncounterPresetMeta[] = [
  {
    id: 'skirmish',
    nameKey: 'ui.lobby.enc.skirmish',
    recommendedLevel: 1,
    tier: 'starter',
    templateIds: ['bandit', 'bandit', 'scout'],
  },
  {
    id: 'goblinAmbush',
    nameKey: 'ui.lobby.enc.goblinAmbush',
    recommendedLevel: 1,
    tier: 'starter',
    templateIds: ['goblin', 'goblin', 'goblinArcher'],
  },
  {
    id: 'wolfPack',
    nameKey: 'ui.lobby.enc.wolfPack',
    recommendedLevel: 2,
    tier: 'standard',
    templateIds: ['wolf', 'wolf', 'direWolf'],
  },
  {
    id: 'undeadCrypt',
    nameKey: 'ui.lobby.enc.undeadCrypt',
    recommendedLevel: 2,
    tier: 'standard',
    templateIds: ['skeleton', 'skeleton', 'skeletonArcher', 'skeletonArcher'],
  },
  {
    id: 'arcaneDuel',
    partySize: 2,
    nameKey: 'ui.lobby.enc.arcaneDuel',
    recommendedLevel: 3,
    tier: 'standard',
    templateIds: ['battleMage'],
  },
  {
    id: 'labyrinthRaiders',
    nameKey: 'content.original.enc.labyrinthRaiders',
    recommendedLevel: 3,
    tier: 'hard',
    templateIds: ['minotaurCharger', 'orcBerserker', 'cultistPyromancer'],
  },
  {
    id: 'mixedSquad',
    nameKey: 'ui.lobby.enc.mixedSquad',
    recommendedLevel: 3,
    tier: 'standard',
    templateIds: ['banditBruiser', 'skeletonArcher', 'assassin', 'skeleton'],
  },
  {
    id: 'assassinCell',
    nameKey: 'ui.lobby.enc.assassinCell',
    recommendedLevel: 4,
    tier: 'standard',
    templateIds: ['assassin', 'assassin', 'scout', 'goblinArcher'],
  },
  {
    id: 'bossFight',
    nameKey: 'ui.lobby.enc.bossFight',
    recommendedLevel: 4,
    tier: 'standard',
    templateIds: ['banditCaptain', 'banditBruiser', 'battleMage'],
  },
  {
    id: 'eliteVanguard',
    nameKey: 'ui.lobby.enc.eliteVanguard',
    recommendedLevel: 5,
    tier: 'standard',
    templateIds: ['banditCaptain', 'battleMage', 'assassin', 'banditBruiser', 'direWolf'],
  },
  {
    id: 'darkCoven',
    nameKey: 'ui.lobby.enc.darkCoven',
    recommendedLevel: 5,
    tier: 'standard',
    templateIds: ['battleMage', 'battleMage', 'skeletonArcher', 'banditBruiser', 'assassin'],
  },
  {
    id: 'inquisitionStrike',
    nameKey: 'ui.lobby.enc.inquisitionStrike',
    recommendedLevel: 4,
    tier: 'elite',
    templateIds: ['spellbreakerKnight', 'royalGuard', 'royalGuard', 'battleMage'],
  },
  {
    id: 'eclipseCoven',
    nameKey: 'ui.lobby.enc.eclipseCoven',
    recommendedLevel: 5,
    tier: 'standard',
    templateIds: ['eclipseArchmage', 'royalGuard', 'assassin', 'skeletonArcher', 'skeletonArcher'],
  },
  {
    id: 'royalCourt',
    nameKey: 'ui.lobby.enc.royalCourt',
    recommendedLevel: 5,
    tier: 'elite',
    templateIds: ['usurperKing', 'royalGuard', 'royalGuard', 'eclipseArchmage'],
  },
  {
    id: 'cinderAndSwamp',
    nameKey: 'content.original.enc.cinderAndSwamp',
    recommendedLevel: 6,
    tier: 'hard',
    templateIds: ['flameElemental', 'trollRegenerator', 'manticoreHunter'],
  },
  {
    id: 'primordialHunt',
    nameKey: 'ui.lobby.enc.primordialHunt',
    recommendedLevel: 6,
    tier: 'elite',
    templateIds: ['primordialBehemoth', 'shadowBladeMaster', 'direWolf', 'direWolf'],
  },
  {
    id: 'eclipseVanguard',
    nameKey: 'ui.lobby.enc.eclipseVanguard',
    recommendedLevel: 7,
    tier: 'elite',
    templateIds: ['eclipsePaladin', 'abyssalArchmage', 'spellbreakerKnight', 'royalGuard'],
  },
  {
    id: 'abyssalConclave',
    nameKey: 'ui.lobby.enc.abyssalConclave',
    recommendedLevel: 8,
    tier: 'elite',
    templateIds: ['highInquisitor', 'abyssalArchmage', 'eclipsePaladin', 'banditBruiser'],
  },
  {
    id: 'obsidianRoost',
    nameKey: 'ui.lobby.enc.obsidianRoost',
    recommendedLevel: 9,
    tier: 'elite',
    templateIds: ['youngObsidianDragon', 'royalGuard', 'astralDreadKnight'],
  },
  {
    id: 'frostRaiders',
    nameKey: 'ui.lobby.enc.frostRaiders',
    recommendedLevel: 10,
    tier: 'elite',
    templateIds: ['frostGiantJarlkyn', 'spellbreakerKnight', 'abyssalArchmage', 'astralDreadKnight'],
  },
  {
    id: 'ossuaryHydraLair',
    nameKey: 'content.original.enc.ossuaryHydraLair',
    recommendedLevel: 11,
    tier: 'elite',
    templateIds: ['boneGolem', 'abyssalHydra', 'wraithReaper'],
  },
  {
    id: 'fallenChoir',
    nameKey: 'ui.lobby.enc.fallenChoir',
    recommendedLevel: 11,
    tier: 'elite',
    templateIds: ['arcaneArchon', 'astralDreadKnight', 'eclipsePaladin', 'highInquisitor'],
  },
  {
    id: 'infernalFoundry',
    nameKey: 'ui.lobby.enc.infernalFoundry',
    recommendedLevel: 11,
    tier: 'elite',
    templateIds: ['titanIronGolem', 'eclipsePaladin', 'abyssalArchmage', 'shadowBladeMaster'],
  },
  {
    id: 'eclipseSanctum',
    nameKey: 'ui.lobby.enc.eclipseSanctum',
    recommendedLevel: 12,
    tier: 'elite',
    templateIds: ['archmageOfEclipse', 'titanIronGolem', 'eclipseArchmage', 'spellbreakerKnight'],
  },
  {
    id: 'tempestCourt',
    nameKey: 'ui.lobby.enc.tempestCourt',
    recommendedLevel: 13,
    tier: 'elite',
    templateIds: ['stormTempestGiant', 'eclipsePaladin', 'eclipseGrandWarlock', 'astralDreadKnight'],
  },
  {
    id: 'crimsonCataclysm',
    nameKey: 'ui.lobby.enc.crimsonCataclysm',
    recommendedLevel: 14,
    tier: 'elite',
    templateIds: ['adultCrimsonDragon', 'shadowBladeMaster', 'vampireDreadLord'],
  },
  {
    id: 'astralEyeCitadel',
    nameKey: 'ui.lobby.enc.astralEyeCitadel',
    recommendedLevel: 14,
    tier: 'elite',
    templateIds: ['starspawnBeholder', 'eclipsePaladin', 'archmageOfEclipse', 'usurperKing'],
  },
  {
    id: 'lichCitadel',
    nameKey: 'ui.lobby.enc.lichCitadel',
    recommendedLevel: 15,
    tier: 'epic',
    templateIds: ['dreadLichSovereign', 'highInquisitor', 'astralDreadKnight', 'vampireDreadLord'],
  },
  {
    id: 'chronoMarshalVanguard',
    nameKey: 'content.original.enc.chronoMarshalVanguard',
    recommendedLevel: 16,
    tier: 'epic',
    templateIds: ['deathKnightMarshal', 'chronoArchon', 'stoneGargoyle'],
  },
  {
    id: 'eclipseThrone',
    nameKey: 'ui.lobby.enc.eclipseThrone',
    recommendedLevel: 16,
    tier: 'epic',
    templateIds: ['imperialEclipseEmperor', 'abyssalBalorOverlord', 'archmageOfEclipse'],
  },
  // One legendary pool per battle. Four-hero Moderate budgets: 28,800 / 34,800 XP.
  {
    id: 'astralTitanSanctum',
    nameKey: 'ui.lobby.enc.astralTitanSanctum',
    recommendedLevel: 17,
    partySize: 4,
    tier: 'epic',
    templateIds: ['astralStarTitan', 'astralDreadKnight', 'eclipseGrandWarlock'],
  },
  {
    id: 'infernalSovereignCourt',
    nameKey: 'ui.lobby.enc.infernalSovereignCourt',
    recommendedLevel: 17,
    partySize: 4,
    tier: 'epic',
    templateIds: ['pitFiendSovereign', 'abyssalArchmage', 'shadowBladeMaster', 'eclipsePaladin'],
  },
  {
    id: 'archlichEclipseSpire',
    nameKey: 'ui.lobby.enc.archlichEclipseSpire',
    recommendedLevel: 18,
    partySize: 4,
    tier: 'epic',
    templateIds: ['eclipseArchlich', 'astralDreadKnight', 'eclipseGrandWarlock', 'shadowBladeMaster'],
  },
  {
    id: 'ancientWyrmCataclysm',
    nameKey: 'ui.lobby.enc.ancientWyrmCataclysm',
    recommendedLevel: 18,
    partySize: 4,
    tier: 'epic',
    templateIds: ['ancientMagmaWyrm'],
  },
  // Four heroes, one legendary pool: 39,800 / 42,800 and 47,800 / 52,800 XP (Moderate).
  {
    id: 'eclipsePantheonApex',
    nameKey: 'ui.lobby.enc.eclipsePantheonApex',
    recommendedLevel: 19,
    partySize: 4,
    tier: 'epic',
    templateIds: [
      'eclipseArchlich',
      'astralDreadKnight',
      'astralDreadKnight',
      'eclipseGrandWarlock',
      'eclipseGrandWarlock',
    ],
  },
  {
    id: 'wyrmSovereignCataclysm',
    nameKey: 'ui.lobby.enc.wyrmSovereignCataclysm',
    recommendedLevel: 20,
    partySize: 4,
    tier: 'epic',
    templateIds: [
      'ancientMagmaWyrm',
      'frostGiantJarlkyn',
      'frostGiantJarlkyn',
      'eclipseGrandWarlock',
      'eclipseGrandWarlock',
      'eclipseGrandWarlock',
    ],
  },
] as const;
