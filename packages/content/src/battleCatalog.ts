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
  readonly role: 'melee' | 'ranged' | 'caster' | 'skirmisher' | 'beast' | 'boss';
}

export interface BattleHeroPresetMeta {
  readonly templateId: string;
  readonly classId: string;
  readonly role: 'tank' | 'striker' | 'healer' | 'caster';
}

export const BATTLE_ARENAS: readonly BattleArenaMeta[] = [
  {
    id: 'trialCourtyard',
    nameKey: 'content.campaign-stage0.map.trialCourtyard.name',
    indoor: false,
    size: { w: 32, d: 32 },
    teamASpawnIds: ['kairen', 'ilvera', 'tamir', 'pim'],
    teamBSpawnIds: ['corvin', 'bandit1', 'bandit2', 'wolf', 'lissa', 'skeleton1', 'skeleton2'],
    defaultAtmosphere: 'sakura',
  },
  {
    id: 'academyHall',
    nameKey: 'content.campaign-stage0.map.academyHall.name',
    indoor: true,
    size: { w: 28, d: 28 },
    teamASpawnIds: ['teamA_1', 'teamA_2', 'teamA_3', 'teamA_4'],
    teamBSpawnIds: ['teamB_1', 'teamB_2', 'teamB_3', 'teamB_4', 'teamB_5', 'teamB_6'],
    defaultAtmosphere: 'sakura',
  },
  {
    id: 'provincialRoad',
    nameKey: 'content.campaign-stage0.map.provincialRoad.name',
    indoor: false,
    size: { w: 32, d: 32 },
    teamASpawnIds: ['teamA_1', 'teamA_2', 'teamA_3', 'teamA_4'],
    teamBSpawnIds: ['teamB_1', 'teamB_2', 'teamB_3', 'teamB_4', 'teamB_5', 'teamB_6'],
    defaultAtmosphere: 'sakura',
  },
  {
    id: 'throneHall',
    nameKey: 'content.campaign-stage0.map.throneHall.name',
    indoor: true,
    size: { w: 30, d: 30 },
    teamASpawnIds: ['teamA_1', 'teamA_2', 'teamA_3', 'teamA_4'],
    teamBSpawnIds: ['teamB_1', 'teamB_2', 'teamB_3', 'teamB_4', 'teamB_5', 'teamB_6'],
    defaultAtmosphere: 'sakura',
  },
] as const;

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
  { templateId: 'battleMage', cr: 2, role: 'caster' },
  { templateId: 'assassin', cr: 2, role: 'ranged' },
  { templateId: 'banditCaptain', cr: 2, role: 'boss' },
] as const;

export const BATTLE_HERO_PRESETS: readonly BattleHeroPresetMeta[] = [
  { templateId: 'kairen', classId: 'fighter', role: 'tank' },
  { templateId: 'ilvera', classId: 'rogue', role: 'striker' },
  { templateId: 'tamir', classId: 'cleric', role: 'healer' },
  { templateId: 'pim', classId: 'wizard', role: 'caster' },
] as const;
