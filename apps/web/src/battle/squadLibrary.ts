import {
  ALL_BATTLE_PRESETS,
  type BattleConfig,
  type CharacterDraft,
  type CombatantSlot,
  MAX_PLAYABLE_LEVEL,
  type TeamSide,
  validateBattleConfig,
  validateCharacterDraft,
} from '@luprodo/game';
import type { ContentBundle } from '@luprodo/rules';
import { defaultSaveStorage, getSaveStorageStatus, type SaveStorage, writeLocalValue } from '../saves';
import {
  arenaCaps,
  MAX_BETA_SLOTS,
  makeArchetypeSlot,
  makeCustomSlot,
  makeTemplateSlot,
  resolveArenas,
  resolveEnemies,
  resolveHeroes,
  slotPresetInfo,
} from './lobbyModel';

export const SQUADS_KEY = 'luprodo.squads.v1';
interface Member {
  kind: 'template' | 'archetype' | 'custom';
  id: string;
  level?: number;
  controller: string;
}
export interface Squad {
  revision: 1;
  name: string;
  savedAt: number;
  slots: Member[];
}

/** No character sheets, online seat identifiers, map, rules or seed in the library. */
export function snapshotSquad(name: string, slots: readonly CombatantSlot[]): Squad {
  return {
    revision: 1,
    name: name.trim(),
    savedAt: Date.now(),
    slots: slots.map((slot): Member => {
      const { source, controller } = slot;
      if (source.kind === 'template') return { kind: 'template', id: source.templateId, controller };
      const preset = slotPresetInfo(slot);
      return {
        kind: preset ? 'archetype' : 'custom',
        id: preset?.id ?? source.draft.id,
        level: source.draft.level,
        controller,
      };
    }),
  };
}

function validSquad(s: Squad): boolean {
  return (
    s?.revision === 1 &&
    typeof s.name === 'string' &&
    !!s.name.trim() &&
    s.name.length <= 40 &&
    Number.isSafeInteger(s.savedAt) &&
    Array.isArray(s.slots) &&
    s.slots.length > 0 &&
    s.slots.length <= MAX_BETA_SLOTS &&
    s.slots.every(
      (m) =>
        m &&
        typeof m.id === 'string' &&
        !!m.id &&
        m.id.length <= 128 &&
        ['p1', 'p2', 'ai'].includes(m.controller) &&
        (m.kind === 'template' ||
          ((m.kind === 'custom' || m.kind === 'archetype') &&
            typeof m.level === 'number' &&
            Number.isInteger(m.level) &&
            m.level >= 1 &&
            m.level <= MAX_PLAYABLE_LEVEL)),
    )
  );
}

/** null means unreadable, not an empty library: don't silently replace it. */
export function readSquads(storage: SaveStorage = defaultSaveStorage()): Squad[] | null {
  try {
    const raw = JSON.parse(storage.getItem(SQUADS_KEY) ?? '[]');
    return Array.isArray(raw) && raw.every(validSquad) ? raw : null;
  } catch {
    return null;
  }
}

export function updateSquad(entry: Squad | string, storage = defaultSaveStorage()) {
  const library = readSquads(storage);
  if (!library || getSaveStorageStatus(storage).storage === 'memory') return null;
  const name = typeof entry === 'string' ? entry : entry.name;
  const next = library.filter((s) => s.name !== name);
  if (typeof entry !== 'string') {
    if (!validSquad(entry)) return null;
    next.unshift(entry);
  }
  return writeLocalValue(storage, SQUADS_KEY, JSON.stringify(next));
}

/** Build into an isolated team, rebinding every ID, then validate before a single lobby update. */
export function restoreSquad(
  squad: Squad,
  config: BattleConfig,
  team: TeamSide,
  roster: readonly CharacterDraft[],
  content: ContentBundle,
) {
  if (!validSquad(squad)) return null;
  const cap = arenaCaps(resolveArenas(content).find((a) => a.id === config.arenaId))[team];
  const next: BattleConfig = { ...config, [team]: [] };
  const missing: string[] = [];
  const changed: string[] = [];
  const candidates = roster.filter((d) => d.level <= MAX_PLAYABLE_LEVEL && validateCharacterDraft(d, content).ok);
  const available = candidates.filter((d) => !squad.slots.some((m) => m.kind === 'custom' && m.id === d.id));
  const templates = team === 'beta' && config.mode !== 'pvp' ? resolveEnemies(content) : resolveHeroes(content);
  const fallback = templates.filter((t) => !squad.slots.some((m) => m.kind === 'template' && m.id === t.templateId));
  for (const m of squad.slots) {
    let slot: CombatantSlot | undefined;
    if (m.kind === 'custom') {
      const draft = candidates.find((d) => d.id === m.id);
      if (draft) {
        if (draft.level !== m.level) changed.push(m.id);
        slot = makeCustomSlot(next, team, draft);
      }
    } else if (m.kind === 'archetype') {
      const preset = ALL_BATTLE_PRESETS.find((p) => p.id === m.id);
      if (preset) slot = makeArchetypeSlot(next, team, preset.id, content, undefined, m.level);
    } else if (Object.hasOwn(content.creatures, m.id)) slot = makeTemplateSlot(next, team, m.id);
    if (!slot) {
      missing.push(m.id);
      const draft = m.kind === 'custom' ? available.shift() : undefined;
      const template = fallback.shift() ?? templates[0];
      if (draft) slot = makeCustomSlot(next, team, draft);
      else if (template) slot = makeTemplateSlot(next, team, template.templateId);
      else return null;
    }
    if (next[team].length < cap)
      next[team].push({ ...slot, controller: config.mode === 'spectate' ? 'ai' : m.controller });
  }
  if (validateBattleConfig(next, content).errors.some((e) => e.field === team || e.field.startsWith(`${team}.`)))
    return null;
  return { config: next, missing, changed, truncated: squad.slots.length - next[team].length };
}
