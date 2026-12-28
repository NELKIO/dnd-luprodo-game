import {
  type Ability,
  type ContentBundle,
  checkFeatPrerequisite,
  featuresOf,
  type GameState,
  INVOCATION_MIN_LEVEL,
  INVOCATION_PREREQUISITE,
  mysticArcanumOptions,
  signatureSpellOptions,
} from '@luprodo/rules';
import { featAbilitiesFor } from '../creator/catalog';
import { levelUpTo } from './common';

/** A level can grant automatic features without offering another ASI. */
export function levelChoices(s: GameState, content: ContentBundle, id: string) {
  const c = s.entities[id];
  const cl = c?.classes[0];
  const def = cl && content.classes[cl.classId];
  if (!c || !cl || !def) return;
  const sub = content.subclasses[cl.subclassId ?? ''];
  const levels = [...def.levels, ...(sub?.levels ?? [])].filter((l) => l.level === cl.level + 1);
  const choices = levels.flatMap((l) => l.choices ?? []);
  const existing = new Set(featuresOf(c, content));
  const slot = choices.find((ch) => ch.c === 'feature' && (ch.id === 'feat' || ch.id === 'epicBoon'));
  const pool = new Set(slot?.c === 'feature' ? (content.lists[slot.from]?.items ?? []) : []);
  if (cl.level === 18) {
    for (const id of content.lists.levelFourFeats?.items ?? []) pool.add(id);
    for (const feat of Object.values(content.features)) if (feat.category === 'epicBoon') pool.add(feat.id);
  }
  const feats = [...pool].flatMap((featId) => {
    const feat = content.features[featId];
    if (
      !feat ||
      featId === 'asi' ||
      existing.has(featId) ||
      (featId === 'magicInitiateWizard' && existing.has('magicInitiate'))
    )
      return [];
    if (
      !checkFeatPrerequisite(featId, {
        spellcasting: !!(def.spellcasting || sub?.spellcasting),
        armor: c.proficiencies.armor,
        abilities: c.abilities,
      })
    )
      return [];
    const abilities: Ability[] = featAbilitiesFor(content, featId).filter(
      (a) => featId !== 'resilient' || !c.proficiencies.saves.includes(a),
    );
    if (featId === 'resilient' && !abilities.length) return [];
    return [
      {
        id: featId,
        name: feat.name,
        description: feat.description,
        abilities,
        category: feat.category,
        abilityCap: feat.category === 'epicBoon' ? 30 : 20,
      },
    ];
  });
  const arcanum = choices.find((ch) => ch.c === 'mysticArcanum');
  const mysticArcanum = arcanum && {
    circle: arcanum.circle,
    spells: mysticArcanumOptions(content, arcanum.circle).flatMap((id) => {
      const spell = content.actions[id];
      return spell ? [{ id, name: spell.name, description: spell.description }] : [];
    }),
  };
  const invocation = choices.find((ch) => ch.c === 'feature' && ch.id === 'invocations' && ch.count === 1);
  const invocations =
    invocation?.c === 'feature'
      ? (content.lists[invocation.from]?.items ?? [])
          .flatMap((id) => {
            const feature = content.features[id];
            const required = INVOCATION_PREREQUISITE[id];
            if (
              !feature ||
              existing.has(id) ||
              (INVOCATION_MIN_LEVEL[id] ?? 1) > cl.level + 1 ||
              (required && !existing.has(required))
            )
              return [];
            return [{ id, name: feature.name, description: feature.description }];
          })
          .sort((a, b) => Number(b.id === 'devouringBlade') - Number(a.id === 'devouringBlade'))
      : [];
  const grants = levels.flatMap((l) =>
    (l.grants ?? []).flatMap((g) => {
      const name =
        'feature' in g
          ? content.features[g.feature]?.name
          : 'action' in g
            ? content.actions[g.action]?.name
            : undefined;
      return name ? [name] : [];
    }),
  );
  const canConfirm =
    !!levelUpTo(s, c) &&
    !s.combat &&
    (s.mode === 'exploration' || s.mode === 'ended') &&
    s.party.members.includes(id) &&
    c.life.state === 'alive';
  return {
    canConfirm:
      canConfirm && (!mysticArcanum || mysticArcanum.spells.length > 0) && (!invocation || invocations.length > 0),
    mysticArcanum,
    invocations,
    grants,
    feats,
    signatureOptions:
      cl.classId === 'wizard' && cl.level === 19 ? signatureSpellOptions(content, c.spellbook ?? []) : undefined,
    asi: pool.has('asi') || choices.some((ch) => ch.c === 'abilityScoreImprovement'),
    auto: choices.some(
      (ch) =>
        ch !== slot &&
        ch !== arcanum &&
        ch !== invocation &&
        ch.c !== 'abilityScoreImprovement' &&
        !(invocation && ch.c === 'feature' && ch.id === 'invocationsL7'),
    ),
  };
}
