import {
  type Ability,
  type ContentBundle,
  checkFeatPrerequisite,
  FEAT_ABILITY_OPTIONS,
  featuresOf,
  type GameState,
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
    canConfirm,
    grants,
    feats,
    asi: pool.includes('asi') || choices.some((ch) => ch.c === 'abilityScoreImprovement'),
    auto: choices.some((ch) => ch !== slot && ch.c !== 'abilityScoreImprovement'),
  };
}
