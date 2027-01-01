import type { Ability, ContentBundle } from '@luprodo/rules';
import { type CharacterDraft, computeCharacterPreview } from './builder';

export const BUILD_HINT_CODES = [
  'primary',
  'lowPrimary',
  'lowCon',
  'armor',
  'lowAc',
  'armorStrength',
  'missingNinth',
  'missingSubclass',
  'signatureSpells',
  'spellMastery',
  'concentrationAdvantage',
  'concentrationRisk',
  'concentrationSave',
  'heavyStrike',
  'missingHeavyWeapon',
  'missingBow',
  'marksman',
  'shieldDuelist',
  'blast',
  'scout',
] as const;

export interface BuildHint {
  /** Stable identifier for UI localization; message is a standalone tabletop tip. */
  code: (typeof BUILD_HINT_CODES)[number];
  message: string;
}
export interface DraftBuildEvaluation {
  primary: Ability;
  strengths: BuildHint[];
  synergies: BuildHint[];
  warnings: BuildHint[];
}

const abilityNames = {
  str: 'Сила',
  dex: 'Ловкость',
  con: 'Телосложение',
  int: 'Интеллект',
  wis: 'Мудрость',
  cha: 'Харизма',
};

/** Tactical advice, not a legality check. Evaluate the active loadout, not every spell in a wizard's book. */
export function evaluateDraftBuild(content: ContentBundle, draft: CharacterDraft): DraftBuildEvaluation {
  const p = computeCharacterPreview(draft, content);
  const { abilities: a, ac, features } = p;
  const has = (id: string) => features.includes(id);
  const main = content.items[draft.equipment.mainHand ?? '']?.weapon;
  const ranged = content.items[draft.equipment.ranged ?? '']?.weapon;
  const armor = content.items[draft.equipment.body ?? '']?.armor;
  const shield = content.items[draft.equipment.offHand ?? '']?.shield;
  const martialDex =
    (draft.classId === 'fighter' || draft.classId === 'paladin') &&
    a.dex > a.str &&
    (main?.properties.includes('finesse') || ranged?.range === 'ranged');
  const rangerStr =
    draft.classId === 'ranger' && a.str > a.dex && (main?.range === 'melee' || ranged?.range === 'melee');
  const primary = martialDex ? 'dex' : rangerStr ? 'str' : (content.classes[draft.classId]?.primary[0] ?? 'str');
  const strengths: BuildHint[] = [],
    synergies: BuildHint[] = [],
    warnings: BuildHint[] = [];
  const target = draft.level >= 8 ? 20 : draft.level >= 4 ? 18 : 16;
  const stat = `${abilityNames[primary]} ${a[primary]}`;
  if (a[primary] >= target)
    strengths.push({
      code: 'primary',
      message: `${stat}: основной модификатор +${p.mods[primary]} уже на уровне лучших сборок.`,
    });
  else
    warnings.push({
      code: 'lowPrimary',
      message: `${stat}. Следующий ориентир — ${target}. ${a[primary] % 2 ? 'Даже +1 уже повысит модификатор.' : 'Для следующего модификатора нужно +2.'}`,
    });
  if (a.con < 14)
    warnings.push({
      code: 'lowCon',
      message: `Телосложение ${a.con}. Подняв его до 14, получишь ещё ${draft.level * (2 - p.mods.con)} хитов и улучшишь спасброски.`,
    });
  if (ac >= 18)
    strengths.push({
      code: 'armor',
      message: `КД ${ac}. Прикрывай союзника в узком проходе: врагу придётся пройти через тебя.`,
    });
  if (ac < 14)
    warnings.push({
      code: 'lowAc',
      message: `КД ${ac}. ${p.actions.includes('mageArmor') && !armor ? 'До боя наложи «Доспехи мага».' : 'Держись за укрытием и не заканчивай ход рядом с противником.'}`,
    });
  if (armor?.strReq && a.str < armor.strReq)
    warnings.push({
      code: 'armorStrength',
      message: `Для этого доспеха нужна Сила ${armor.strReq}. Более лёгкая броня вернёт скорость.`,
    });
  // Preview resolves missing choices to defaults; an unfinished Arcanum still needs a selection.
  const ninth = draft.mysticArcanum?.[9];
  const missingArcanum = has('mysticArcanum9') && (!ninth || ninth !== p.mysticArcanum?.[9]);
  if (missingArcanum || (p.spellSlots[8] && !p.actions.some((id) => content.actions[id]?.spell?.level === 9)))
    warnings.push({
      code: 'missingNinth',
      message: missingArcanum
        ? 'Выбери заклинание IX круга для мистического арканума.'
        : 'Есть ячейка IX круга, но нет подготовленного заклинания этого круга.',
    });
  if (!draft.subclassId && draft.level >= (content.classes[draft.classId]?.subclassLevel ?? 3))
    warnings.push({ code: 'missingSubclass', message: 'Выбери подкласс: без него недоступны его особенности.' });
  if (p.signatureSpells?.length === 2)
    synergies.push({
      code: 'signatureSpells',
      message:
        'Каждое фирменное заклинание можно сотворить на III круге без ячейки один раз до короткого или долгого отдыха.',
    });
  if (draft.spellMastery)
    synergies.push({
      code: 'spellMastery',
      message: 'Заклинания мастерства всегда подготовлены и на базовом круге не требуют ячейки.',
    });
  if (p.actions.some((id) => content.actions[id]?.spell?.concentration)) {
    const advantage = has('warCaster') || has('eldritchMind');
    const fail = Math.max(0, Math.min(20, 9 - p.saves.con)) / 20;
    const chance = Math.round(100 * (1 - (advantage ? fail * fail : fail)));
    const message = `Шанс удержать концентрацию при Сл 10 — ${chance}%.`;
    if (advantage)
      synergies.push({
        code: 'concentrationAdvantage',
        message: `${message} При получении урона бросай два к20 и бери лучший.`,
      });
    else if (chance < 80)
      warnings.push({
        code: 'concentrationRisk',
        message: `${message} «Боевой заклинатель» даст преимущество на проверку.`,
      });
    else strengths.push({ code: 'concentrationSave', message });
  }
  if (has('greatWeaponMaster')) {
    if (main?.properties.includes('heavy'))
      synergies.push({
        code: 'heavyStrike',
        message: `Тяжёлое оружие активирует «Мастера большого оружия»: +${p.proficiencyBonus} к урону в ближнем бою.`,
      });
    else
      warnings.push({
        code: 'missingHeavyWeapon',
        message: 'Бонус к урону не работает без тяжёлого оружия в основной руке. Возьми двуручный меч или секиру.',
      });
  }
  if (has('archery') || has('sharpshooter')) {
    if (ranged?.range !== 'ranged')
      warnings.push({
        code: 'missingBow',
        message: 'Стрелку не хватает дальнобойного оружия. Экипируй лук или арбалет.',
      });
    else if (has('archery') && has('sharpshooter'))
      synergies.push({
        code: 'marksman',
        message: 'Стрельба и «Меткий стрелок» позволяют бить по целям за укрытием. Не трать ход на сближение.',
      });
  }
  if (shield && has('dueling') && main)
    synergies.push({
      code: 'shieldDuelist',
      message: 'Щит не мешает «Дуэлянту»: сохраняешь и защиту, и бонус к урону одноручного оружия.',
    });
  if (has('agonizingBlast') && p.actions.includes('eldritchBlast'))
    synergies.push({
      code: 'blast',
      message: `При попадании каждым лучом «Потустороннего разряда» учитывай модификатор Харизмы (${p.mods.cha}).`,
    });
  if (p.skills.stealth >= 6 && p.skills.perception >= 6)
    strengths.push({
      code: 'scout',
      message: `Бери разведку на себя: Скрытность +${p.skills.stealth}, Восприятие +${p.skills.perception}.`,
    });
  return { primary, strengths, synergies, warnings };
}
