import { BATTLE_ENEMIES, type BattleArenaMeta, type BattleEnemyMeta } from '@luprodo/content';
import { type ContentBundle, createRng, type Modifier, nextU32 } from '@luprodo/rules';
import { type SpireBiome, spireBiome, spireTheme } from './spireBiomes';
import { generateSpireMap } from './spireGenerator';
import { ascentLevel, type TowerRunState } from './towerRun';

type Role = BattleEnemyMeta['role'];
interface Trial {
  arena: SpireBiome;
  lead: Role[];
  escort: Role[];
  pressure: number;
}
export const TOWER_FLOORS: readonly Trial[] = [
  { arena: spireBiome(1), lead: ['beast', 'melee'], escort: ['ranged', 'beast', 'caster'], pressure: 0.34 },
  { arena: spireBiome(2), lead: ['caster', 'beast', 'melee'], escort: ['melee', 'caster', 'ranged'], pressure: 0.46 },
  { arena: spireBiome(3), lead: ['skirmisher', 'boss', 'melee'], escort: ['tank', 'skirmisher'], pressure: 0.76 },
  { arena: spireBiome(4), lead: ['tank', 'melee'], escort: ['ranged', 'melee', 'tank'], pressure: 0.68 },
  { arena: spireBiome(5), lead: ['caster', 'beast'], escort: ['caster', 'skirmisher'], pressure: 0.83 },
  {
    arena: spireBiome(6),
    lead: ['tank', 'skirmisher', 'boss', 'melee'],
    escort: ['tank', 'caster', 'beast'],
    pressure: 0.94,
  },
  { arena: spireBiome(7), lead: ['boss'], escort: ['caster', 'melee', 'tank'], pressure: 1.12 },
];

export const TOWER_LAWS = {
  ambush: [{ m: 'rollBonus', on: { roll: 'initiative' }, value: 2 }],
  flame: [{ m: 'damageBonus', on: { attack: 'weapon' }, type: 'fire', value: 1 }],
  frost: [{ m: 'damageBonus', on: { attack: 'weapon' }, type: 'cold', value: 1 }],
  duel: [{ m: 'rollBonus', on: { roll: 'attack', side: 'by' }, value: 1 }],
  siege: [{ m: 'ac', add: 1 }],
  vortex: [{ m: 'damageBonus', on: { attack: 'spell' }, value: 2 }],
  throne: [{ m: 'rollBonus', on: { roll: 'save' }, value: 2 }],
  sovereign: [{ m: 'rollMode', on: { roll: 'save' }, mode: 'advantage' }],
} satisfies Record<string, Modifier[]>;
export type TowerLaw = keyof typeof TOWER_LAWS;

export function towerFloorPlan(run: TowerRunState, content: ContentBundle, floor = run.floor) {
  if (!Number.isSafeInteger(floor) || floor < 1) throw new Error('tower.invalidFloor');
  const seed = `${run.seed}:spire:${floor}`;
  const rng = createRng(seed);
  const random = () => nextU32(rng) / 4294967296;
  const endless = floor > 7;
  const theme = spireTheme(floor);
  const trial = TOWER_FLOORS[theme];
  const laws: TowerLaw[] = [
    'ambush',
    random() < 0.5 ? 'flame' : 'frost',
    'duel',
    'siege',
    'vortex',
    'throne',
    'sovereign',
  ];
  const law = laws[theme];
  if (!law || !trial) throw new Error('tower.noArena');
  const level = run.startLevel === 'ascending' ? ascentLevel(floor) : run.startLevel;
  const size = run.party.length;
  const boss = theme === 6;
  const duel = theme === 2;
  const extra = run.difficulty === 'iron' ? 2 : run.difficulty === 'trial' ? 1 : 0;
  const count = Math.min(
    6,
    Math.max(
      1,
      (duel ? Math.ceil(size / 2) : size + (theme === 3 || (theme === 0 && size > 1) ? 1 : 0)) +
        Math.floor((extra + Math.max(0, floor - 7)) / 2),
    ),
  );
  const target = level * (endless ? 1.1 : trial.pressure) * (0.53 + 0.135 * size + 0.105 * extra) * (duel ? 1.15 : 1);
  const enemies = BATTLE_ENEMIES.filter((e) => content.creatures[e.templateId]);
  const used = new Set<string>();
  const foes = Array.from({ length: count }, (_, i) => {
    const roles = i ? trial.escort : trial.lead;
    const cr = target * (i === 0 ? 1 : duel ? 0.8 : 0.38 + random() * 0.22);
    // Prefer thematic opponents inside a narrow threat band. Do not send a giant against a novice just for its role.
    const candidates = enemies
      // Legendary casters can lead the vortex, but never stack legendary pools behind a sovereign.
      .filter((e) => !i || !content.creatures[e.templateId]?.resources?.legendaryActions)
      .filter((e) => !boss || i > 0 || (e.role === 'boss' && e.cr >= 10) || e.templateId === 'eclipseArchmage')
      .map((e) => ({
        enemy: e,
        cost:
          Math.abs(e.cr - cr) +
          (roles.includes(e.role) ? 0 : Math.max(0.35, cr * 0.35)) +
          (used.has(e.templateId) ? Math.max(0.32, cr * 0.2) : 0) +
          random() * Math.max(0.32, cr * 0.3),
      }))
      .sort((a, b) => a.cost - b.cost);
    const pick = candidates[0]?.enemy;
    if (!pick) throw new Error('tower.noEnemy');
    used.add(pick.templateId);
    return pick;
  });
  const healthFactor = 0.84 + Math.min(7, floor) * 0.04 + extra * 0.12 + Math.max(0, floor - 7) * 0.09;
  return {
    floor,
    seed,
    theme,
    law,
    biome: trial.arena,
    foes,
    boss,
    healthFactor,
    threat: Math.round(foes.reduce((sum, e) => sum + e.cr, 0) * healthFactor * 10) / 10,
  };
}

export function generateTowerFloor(run: TowerRunState, content: ContentBundle, floor = run.floor) {
  const plan = towerFloorPlan(run, content, floor);
  const spireMap = generateSpireMap(run.seed, floor, content, {
    party: ['kairen', 'ilvera', 'tamir', 'pim'].slice(0, run.party.length),
    guards: plan.foes.map((e) => e.templateId),
  });
  const arena: BattleArenaMeta = {
    id: spireMap.id,
    nameKey: spireMap.name,
    size: spireMap.size,
    indoor: true,
    defaultAtmosphere: 'twilight',
    teamASpawnIds: run.party.map((h) => h.slotId),
    teamBSpawnIds: plan.foes.map((_, i) => `guard_${i}`),
  };
  return { ...plan, arena, spireMap };
}
