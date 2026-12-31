import { type ContentBundle, type Creature, createRng, MAX_CHARACTER_LEVEL, rollDie } from '@luprodo/rules';
import { buildCreatureTemplate, type CharacterDraft } from '../creator/builder';
import { autoLevelUpDraft } from '../creator/levelUp';
import type { TowerBoonId } from './towerBoons';

export const TOWER_DIFFICULTIES = ['normal', 'trial', 'iron'] as const;
export type TowerDifficulty = (typeof TOWER_DIFFICULTIES)[number];
export const ASCENT_LEVELS = [3, 5, 7, 9, 11, 13, 16, 17, 18, 19, MAX_CHARACTER_LEVEL] as const;
export const ascentLevel = (floor: number) => ASCENT_LEVELS[floor - 1] ?? MAX_CHARACTER_LEVEL;
export const POTION = 'potionOfHealing';
export interface TowerHero
  extends Pick<Creature, 'wishStress' | 'wishLost' | 'divineInterventionCooldown' | 'portentDice'> {
  slotId: string;
  draft: CharacterDraft;
  hp: number;
  maxHp: number;
  resources: Creature['resources'];
  usage: Record<string, number>;
  hitDiceSpent: number;
  /** Creator relic IDs, not volatile inventory instance IDs. */
  charges: Record<string, number>;
}
export interface TowerRunState {
  runId: string;
  seed: string;
  difficulty: TowerDifficulty;
  startLevel: 'ascending' | number;
  party: TowerHero[];
  floor: number;
  /** Floor remains the cleared floor until the shrine is resolved. */
  phase: 'ready' | 'boon' | 'shrine' | 'summit' | 'retired' | 'fallen';
  boons: TowerBoonId[];
  score: number;
  turns: number;
}
export interface TowerOptions {
  party: readonly CharacterDraft[];
  seed: string;
  runId?: string;
  startLevel?: 'ascending' | number;
  difficulty?: TowerDifficulty;
}

/** Creator items register runtime definitions; isolate those writes from the app's shared registry. */
export function towerContent(content: ContentBundle): ContentBundle {
  return {
    ...content,
    loc: { en: { ...content.loc.en }, ru: { ...content.loc.ru } },
    features: { ...content.features },
    items: { ...content.items },
    actions: { ...content.actions },
  };
}

export function createTowerRun(options: TowerOptions, content: ContentBundle): TowerRunState {
  const { party, startLevel = 'ascending', difficulty = 'normal' } = options;
  const seed = options.seed.trim();
  const level = startLevel === 'ascending' ? ASCENT_LEVELS[0] : startLevel;
  if (
    !seed ||
    seed.length > 128 ||
    party.length < 1 ||
    party.length > 4 ||
    !TOWER_DIFFICULTIES.includes(difficulty) ||
    !Number.isInteger(level) ||
    level < 3 ||
    level > MAX_CHARACTER_LEVEL
  )
    throw new Error('tower.invalidSetup');
  // Match the first floor's party spawn rolls, including multiple Diviners in slot order.
  const rng = createRng(`${seed}:spire:1`);
  return {
    runId:
      options.runId ??
      Array.from(globalThis.crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(36)).join('-'),
    seed,
    difficulty,
    startLevel,
    floor: 1,
    phase: 'ready',
    boons: [],
    score: 0,
    turns: 0,
    party: party.map((source, i) => {
      const { draft } = autoLevelUpDraft(content, source, level);
      const template = buildCreatureTemplate(draft, towerContent(content));
      const portent = template.resources?.portentDice;
      return {
        slotId: `spire_${i}`,
        draft,
        hp: template.hp.max,
        maxHp: template.hp.max,
        resources: structuredClone(template.resources ?? {}),
        ...(portent ? { portentDice: Array.from({ length: portent.current }, () => rollDie(rng, 20)) } : {}),
        usage: {},
        hitDiceSpent: 0,
        charges: {},
      };
    }),
  };
}

/** Only level gains refill capacity. In particular a pact caster moves debt to the new circle. */
export function advanceTowerHero(hero: TowerHero, levels: number, content: ContentBundle, seed = hero.draft.id) {
  if (levels <= 0 || hero.draft.level >= MAX_CHARACTER_LEVEL) return;
  const { draft, summary } = autoLevelUpDraft(content, hero.draft, hero.draft.level + levels);
  const next = buildCreatureTemplate(draft, towerContent(content)).resources ?? {};
  for (const [id, fresh] of Object.entries(next)) {
    const old = hero.resources[id];
    const pool = structuredClone(fresh);
    if (old && pool.byLevelMax && old.byLevel) {
      const pact = content.classes[draft.classId]?.spellcasting?.progression === 'pact';
      const caps = [...pool.byLevelMax];
      if (old.createdSlots) {
        pool.createdSlots = caps.map((_, i) => old.createdSlots?.[i] ?? 0);
        old.createdSlots.forEach((amount, i) => {
          caps[i] = (caps[i] ?? 0) + amount;
        });
      }
      pool.byLevelMax = caps;
      pool.byLevel = caps.map((cap, i) => {
        const spent = pact ? old.max - old.current : (old.byLevelMax?.[i] ?? 0) - (old.byLevel?.[i] ?? 0);
        return Math.max(0, cap - spent);
      });
      pool.max = caps.reduce((a, b) => a + b, 0);
      pool.current = pool.byLevel.reduce((a, b) => a + b, 0);
    } else if (old) pool.current = Math.max(0, pool.max - (old.max - old.current));
    if (id === 'portentDice' && pool.max > (old?.max ?? 0)) {
      // Greater Portent grants one new die, never replacements for spent or retained dice.
      const rng = createRng(`${seed}:portent:${hero.slotId}:${pool.max}`);
      hero.portentDice ??= [];
      while (hero.portentDice.length < pool.current) hero.portentDice.push(rollDie(rng, 20));
    }
    hero.resources[id] = pool;
  }
  hero.draft = draft;
  hero.hp += summary.hpDelta;
  hero.maxHp += summary.hpDelta;
}

export function continueAboveSpire(run: TowerRunState): TowerRunState {
  if (run.phase !== 'summit') throw new Error('tower.notSummit');
  return { ...run, phase: 'boon' };
}

export function retireTowerRun(run: TowerRunState): TowerRunState {
  if (run.phase === 'fallen' || run.phase === 'retired') throw new Error('tower.finished');
  return { ...run, phase: 'retired' };
}
