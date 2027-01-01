import type { GameSession } from '@luprodo/game';
import { type ActionOutcomes, footprintRadius, toMeters, type Vec3 } from '@luprodo/rules';
import type { OverlayState } from '../types';

/** Read only the active choice and presentation data; the input overlay owns validity and geometry. */
export interface TargetingSource {
  input: Pick<GameSession['input'], 'mode'>;
  content: Pick<GameSession['content'], 'actions' | 'creatures'>;
  live: Pick<GameSession['live'], 'get'>;
}

export type SpellTone = 'fire' | 'cold' | 'lightning' | 'radiant' | 'control' | 'heal';
export type PointTarget = { at: Vec3; radius: number } & ({ kind: 'teleport'; from?: Vec3 } | { kind: 'summon' });

function areaTone(outcomes: ActionOutcomes): SpellTone | undefined {
  let fallback: SpellTone | undefined;
  for (const effects of [outcomes.onSaveFail, outcomes.onHit, outcomes.always, outcomes.once]) {
    if (!effects) continue;
    for (const effect of effects) {
      if (effect.e === 'damage') {
        const type = effect.type;
        if (type === 'fire' || type === 'cold' || type === 'lightning' || type === 'radiant') return type;
      } else if (effect.e === 'heal' || effect.e === 'massHeal') return 'heal';
      else if (effect.e === 'applyStatus' || effect.e === 'hazard') fallback = 'control';
    }
  }
  return fallback;
}

export function targetPreview(
  source: TargetingSource | undefined,
  overlay: OverlayState,
): { tone?: SpellTone; point?: PointTarget } | undefined {
  const mode = source?.input.mode;
  if (!source || mode?.kind !== 'targeting') return;
  const base = source.content.actions[mode.choice.action];
  if (!base) return;
  const patch = base.variants?.find((v) => v.id === mode.choice.variant)?.patch;
  const outcomes = patch?.outcomes ?? base.outcomes;
  if (overlay.aoe || overlay.aoes?.length) return { tone: areaTone(outcomes) };
  if (mode.targeting !== 'point') return;
  // Invalid landings and independent vision-risk crosses must remain ordinary markers.
  const at = overlay.markers.find((m) => m.kind === 'jumpArc')?.at;
  if (!at) return;
  for (const effects of [outcomes.once, outcomes.always]) {
    if (!effects) continue;
    for (const effect of effects) {
      if (effect.e === 'move' && effect.kind === 'teleport' && effect.who === 'self') {
        const from = mode.castFrom ?? overlay.path?.points.at(-1) ?? source.live.get(mode.actor)?.pos;
        return { point: { kind: 'teleport', at, from, radius: 0.62 } };
      }
      if (effect.e === 'summon') {
        const template = source.content.creatures[effect.creature];
        return { point: { kind: 'summon', at, radius: footprintRadius(template?.size ?? 'medium') } };
      }
      // The aimed blade is a movable hazard rather than a creature. Its paired attack defines the footprint.
      if (
        effect.e === 'hazard' &&
        effect.op !== 'transform' &&
        effect.hazard === 'bladeOfDisaster' &&
        base.targeting.type === 'area'
      ) {
        return { point: { kind: 'summon', at, radius: toMeters(base.targeting.size) } };
      }
    }
  }
}
