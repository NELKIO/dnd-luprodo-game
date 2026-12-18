import type { HouseRules } from './types/content';

/** Домашние правила кампании по умолчанию (спецификация §5): удобства BG3 включены, кармические кости и авто-20 — нет. */
export const DEFAULT_HOUSE_RULES: Readonly<HouseRules> = {
  highGroundAdvantage: true,
  bonusActionPotions: true,
  shoveAsBonusAction: true,
  jumpAsBonusAction: true,
  helpRevivesDowned: true,
  karmicDice: false,
  nat20AutoSuccessChecks: false,
};
