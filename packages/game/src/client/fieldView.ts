import {
  type ActionDef,
  activeStatusIds,
  type DevicePreview,
  type FieldCandidate,
  type FieldPatch,
  hasField20,
  patchActive,
  previewDevice,
  previewWarning,
  type ValueExpr,
  type Warning,
  type WeatherId,
} from '@luprodo/rules';
import type { GameSession, UiText } from '../types';

export interface FieldVM {
  weather: WeatherId;
  title: UiText;
  formula: UiText;
  next20?: number;
  warnings: (Warning & { radius: number; targets: string[]; formula: UiText; counter: UiText })[];
  patches: (FieldPatch & { active: boolean; next: boolean })[];
  devices: (DevicePreview & { prop: string; kind: DevicePreview['device']['kind']; formula: UiText })[];
}

function amountText(v: ValueExpr): string {
  if (typeof v === 'number') return String(v);
  if ('dice' in v) return v.dice;
  if ('sum' in v) return v.sum.map(amountText).join(' + ');
  if ('mul' in v) return `(${amountText(v.mul[0])}) × ${v.mul[1]}`;
  if ('half' in v) return `½ (${amountText(v.half)})`;
  if ('max' in v) return `max(${v.max.map(amountText).join(', ')})`;
  if ('min' in v) return `min(${v.min.map(amountText).join(', ')})`;
  return '—';
}

export function warningFormula(w: Warning, action: ActionDef | undefined): UiText {
  if (action?.resolution.kind !== 'save' || typeof action.resolution.dc !== 'number')
    return { key: 'ui.field.due', params: { round: w.dueRound } };
  const damage = action.outcomes.onSaveFail?.find((e) => e.e === 'damage');
  return {
    key: 'ui.field.warning',
    params: {
      round: w.dueRound,
      ability: { key: `rules.glossary.ability.${action.resolution.ability}.name` },
      dc: action.resolution.dc,
      dice: damage ? amountText(damage.amount) : '—',
      type: damage ? { key: `rules.glossary.damage.${damage.type}.name` } : '',
      half: action.outcomes.onSaveSuccess === 'half' ? ' · ½' : '',
    },
  };
}

type FieldSession = Pick<GameSession, 'getState' | 'map' | 'content'>;
// One snapshot per session. UiText holds translation keys; language is applied by the HUD.
const snapshots = new WeakMap<
  FieldSession,
  {
    state: ReturnType<FieldSession['getState']>;
    seq: number;
    actor: string;
    content: FieldSession['content'];
    value: FieldVM;
  }
>();

/** A snapshot, not an event stream: valid immediately after loading or changing presentation speed. */
export function fieldView(session: FieldSession, candidate?: FieldCandidate): FieldVM | undefined {
  const s = session.getState();
  const { content } = session;
  const b = s.combat;
  const field = b?.field;
  const def = content.maps[s.mapId]?.field;
  if (s.mode !== 'combat' || !b || !field || !def) return;
  // Hypothetical positions must neither replace nor read the authoritative forecast.
  const cached = !candidate && snapshots.get(session);
  if (
    cached &&
    cached.state === s &&
    cached.seq === s.seq &&
    cached.actor === b.turn.actorId &&
    cached.content === content
  )
    return cached.value;
  const map = session.map;
  const actor = s.entities[b.turn.actorId];
  const next20 = b.round + Number(field.last20 === b.round);
  const devices = actor
    ? def.devices.flatMap((d) => {
        const preview = previewDevice(s, content, actor, d.prop, map);
        if (!preview) return [];
        return [{ ...preview, prop: d.prop, kind: d.kind, formula: { key: `ui.field.${d.kind}` } }];
      })
    : [];
  const value: FieldVM = {
    weather: field.weather,
    title: { key: `ui.field.weather.${field.weather}` },
    formula: { key: `ui.field.rule.${field.weather}` },
    ...(hasField20(field) ? { next20 } : {}),
    patches: def.patches.map((p) => ({
      ...p,
      active: patchActive(s, content, p),
      next: patchActive(s, content, p, b.round + 1),
    })),
    devices,
    warnings: field.warnings.map((w) => {
      const { radius, targets } = previewWarning(s, content, map, w, candidate);
      return {
        ...w,
        at: { ...w.at },
        radius,
        targets: targets.filter((id) => {
          const c = s.entities[id];
          if (!c) return false;
          const statuses = activeStatusIds(c, content, s);
          return !statuses.has('hidden') && !statuses.has('invisible');
        }),
        formula: warningFormula(w, content.actions[w.action]),
        counter: {
          key: devices.some((d) => d.cancels.includes(w.id) && (d.ok || d.reason === 'outOfRange'))
            ? 'ui.field.leaveOrQuench'
            : 'ui.field.leave',
        },
      };
    }),
  };
  if (!candidate) snapshots.set(session, { state: s, seq: s.seq, actor: b.turn.actorId, content, value });
  return value;
}
