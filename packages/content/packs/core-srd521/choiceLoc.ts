const choices = [
  [
    'feature.deflectAttacks reaction.deflectAttacks',
    'Отражение атак',
    'Deflect Attacks',
    'Реакцией уменьшите физический урон от атаки на 1d10 + модификатор Ловкости + уровень монаха. При нулевом уроне можно перенаправить удар за 1 очко Фокуса.',
    'Use your reaction to reduce bludgeoning, piercing or slashing attack damage by 1d10 + DEX modifier + monk level. At zero damage, you may redirect the attack for 1 Focus.',
  ],
  [
    'reaction.deflectRedirect',
    'Перенаправить удар',
    'Redirect Attack',
    'Потратьте 1 очко Фокуса. Видимый враг в пределах 1,5 м (ближняя атака) или 18 м (дальняя) при провале спасброска Ловкости получает урон исходного типа: две кости Боевых искусств + модификатор Ловкости.',
    'Spend 1 Focus. A visible enemy within 1.5 m (melee) or 18 m (ranged) takes two Martial Arts dice + DEX modifier of the original damage type on a failed DEX save.',
  ],
  [
    'feature.uncannyMetabolism reaction.uncannyMetabolism',
    'Необычайный метаболизм',
    'Uncanny Metabolism',
    'Раз за долгий отдых при броске инициативы восстановите весь Фокус и ОЗ в размере уровня монаха плюс кость Боевых искусств.',
    'Once per long rest when rolling initiative, regain all Focus and heal for your monk level plus one Martial Arts die.',
  ],
  [
    'status.addled',
    'Замешательство',
    'Addled',
    'До начала своего следующего хода вы не можете совершать реакции.',
    'You cannot take reactions until the start of your next turn.',
  ],
  [
    'feature.openHandTechnique reaction.openHandTechnique',
    'Техника открытой ладони',
    'Open Hand Technique',
    'При каждом попадании Шквалом ударов выберите замешательство (без реакций до следующего хода цели), толчок на 4,5 м (спасбросок Силы), подсечку (спасбросок Ловкости) или отказ.',
    'On each Flurry of Blows hit, choose Addle (no reactions until the target’s next turn), Push (4.5 m, STR save), Topple (prone, DEX save), or none.',
  ],
  [
    'reaction.cunningStrike',
    'Хитрый удар',
    'Cunning Strike',
    'Цена в костях Скрытой атаки: подсечка, яд или немедленный отход — 1, ошеломление — 2, ослепление — 3, нокаут — 6. Откажитесь, чтобы сохранить оставшиеся кости.',
    'Trade Sneak Attack dice: Trip, Poison or immediate Withdraw (1 each), Daze (2), Obscure (3) or Knock Out (6). Decline to keep the remaining dice.',
  ],
  [
    'feature.magicalCunning action.magicalCunning',
    'Магическая хитрость',
    'Magical Cunning',
    'Раз за долгий отдых проведите минутный ритуал вне боя и восстановите до половины ячеек Магии договора с округлением вверх (на уровне 20 — все).',
    'Once per long rest, perform a one-minute rite outside combat to regain up to half your Pact Magic slots, rounded up (all at level 20).',
  ],
] as const;

export function choiceLoc(lang: 'ru' | 'en') {
  const loc: Record<string, string> = {};
  for (const [ids, ru, en, ruDesc, enDesc] of choices)
    for (const id of ids.split(' ')) {
      loc[`content.core-srd521.${id}.name`] = lang === 'ru' ? ru : en;
      loc[`content.core-srd521.${id}.desc`] = lang === 'ru' ? ruDesc : enDesc;
    }
  return loc;
}
