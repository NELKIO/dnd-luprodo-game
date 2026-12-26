import {
  type Ability,
  type ContentBundle,
  checkFeatPrerequisite,
  FEAT_ABILITY_OPTIONS,
  featuresOf,
  type GameState,
  INVOCATION_MIN_LEVEL,
  INVOCATION_PREREQUISITE,
  mysticArcanumOptions,
} from '@luprodo/rules';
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
  const slot = choices.find((ch) => ch.c === 'feature' && ch.id === 'feat');
  const pool = slot?.c === 'feature' ? (content.lists[slot.from]?.items ?? []) : [];
  const feats = pool.flatMap((featId) => {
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
    const abilities: Ability[] = (FEAT_ABILITY_OPTIONS[featId] ?? []).filter(
      (a) => featId !== 'resilient' || !c.proficiencies.saves.includes(a),
    );
    if (featId === 'resilient' && !abilities.length) return [];
    return [{ id: featId, name: feat.name, description: feat.description, abilities }];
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
    asi: pool.includes('asi') || choices.some((ch) => ch.c === 'abilityScoreImprovement'),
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
