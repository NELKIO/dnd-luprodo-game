import { autoLevelUpDraft } from '@luprodo/game';

export type { LevelUpOptions, LevelUpSummary } from '@luprodo/game';
export { autoLevelUpDraft };
export type LevelResult = ReturnType<typeof autoLevelUpDraft>;

export const trainingFields = [
  'fightingStyleId',
  'secondFightingStyleId',
  'divineOrderId',
  'primalOrderId',
  'blessedStrikesId',
  'elementalAffinityId',
  'elementalFuryId',
  'studentSkill',
] as const;
