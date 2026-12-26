import { evaluateCondition } from '../conditions/evaluate';
import { charmedBy, relationOf } from '../conditions/predicates';
import { isBanished, isEnclosedSphere } from '../modifiers/collect';
import { creatureDistance, flatDistance } from '../spatial/footprint';
import { groundHeightAt } from '../spatial/height';
import type { Creature, GameState } from '../types/state';
import { validateAction } from './declare';
import type { Session, UseActionCommand } from './session';

// The legendary pool replaces ordinary action and slot costs, never targeting checks.
export function pickLegendaryAction(state: GameState, session: Session, boss: Creature): UseActionCommand | undefined {
  const { content, map } = session;
  const enemies = Object.values(state.entities)
    .filter(
      (t) =>
        t.life.state === 'alive' &&
        !t.fled &&
        relationOf(boss, t) === 'enemy' &&
        !isBanished(state, t, content) &&
        !isEnclosedSphere(state, t, content) &&
        !charmedBy(boss, t.id, content) &&
        evaluateCondition(
          { p: 'canSee', who: 'self', target: 'target' },
          { state, content, roles: { self: boss.id, target: t.id } },
          'fast',
        ).ok,
    )
    .sort((a, b) => a.hp.current - b.hp.current);
  if (!enemies.length) return;
  const legal = (action: string, targets: UseActionCommand['targets']): UseActionCommand | undefined =>
    validateAction(state, boss.id, action, targets, {}, content, map, 'legendary').ok
      ? { t: 'useAction', actor: boss.id, action, targets }
      : undefined;
  const attack = (id: string) => {
    for (const t of enemies) {
      const cmd = legal(id, { entities: [t.id] });
      if (cmd) return cmd;
    }
  };
  switch (boss.templateId) {
    case 'youngObsidianDragon': {
      const near = enemies.filter(
        (t) => creatureDistance(boss, t) <= 4.5 + 1e-6 && legal('tailPush', { entities: [t.id] }),
      );
      if (near.length > 1) return legal('wingGust', {});
      return attack('tailPush');
    }
    case 'archmageOfEclipse': {
      if (enemies.some((t) => creatureDistance(boss, t) <= 1.5)) {
        let best: UseActionCommand | undefined;
        let clearance = 3;
        for (const [dx, dz] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
          [0.7, 0.7],
          [-0.7, 0.7],
          [0.7, -0.7],
          [-0.7, -0.7],
        ] as const) {
          const x = boss.pos.x + dx * 8.5,
            z = boss.pos.z + dz * 8.5;
          const point = { x, z, y: map ? groundHeightAt(map, x, z) : boss.pos.y };
          const dist = Math.min(...enemies.map((t) => flatDistance(point, t.pos)));
          if (dist <= clearance) continue;
          const cmd = legal('mistyStep', { point });
          if (cmd) {
            best = cmd;
            clearance = dist;
          }
        }
        if (best) return best;
      }
      return attack('arcaneBolt');
    }
    case 'hornedAbyssalFiend':
      return attack('abyssalFork') ?? attack('hurlFlame');
    case 'arcaneArchon':
      return attack('radiantLance');
    case 'titanIronGolem':
      return attack('titanSlam');
  }
}
