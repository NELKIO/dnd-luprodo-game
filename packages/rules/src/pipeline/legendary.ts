import { evaluateCondition } from '../conditions/evaluate';
import { charmedBy, relationOf } from '../conditions/predicates';
import { isBanished, isEnclosedSphere } from '../modifiers/collect';
import { creatureDistance, flatDistance } from '../spatial/footprint';
import { groundHeightAt } from '../spatial/height';
import { wallBlocks } from '../spatial/walls';
import type { Creature, GameState } from '../types/state';
import { legendaryTemplateId, validateAction } from './declare';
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
        !charmedBy(boss, t.id, content, state) &&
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
      const cmd = legal(id, { entities: id === 'scorchingRay' ? [t.id, t.id, t.id] : [t.id] });
      if (cmd) return cmd;
    }
  };
  const grouped = (range = 6) =>
    enemies.filter(
      (t) =>
        creatureDistance(boss, t) <= range + 1e-6 && !wallBlocks(state, content, boss.pos, t.pos, 'blocksProjectiles'),
    ).length > 1;
  const closeGap = (id: string, range: number) => {
    for (const t of enemies) {
      const dist = flatDistance(boss.pos, t.pos);
      if (dist <= 2) continue;
      const step = Math.min(range, dist - 2) / dist;
      const x = boss.pos.x + (t.pos.x - boss.pos.x) * step,
        z = boss.pos.z + (t.pos.z - boss.pos.z) * step;
      const dash = legal(id, { point: { x, z, y: map ? groundHeightAt(map, x, z) : boss.pos.y } });
      if (dash) return dash;
    }
  };
  switch (legendaryTemplateId(boss, content)) {
    case 'solarSeraph':
      return (
        (grouped() ? legal('searingBurst', {}) : undefined) ?? attack('seraphLongbow') ?? closeGap('epicTeleport', 17.9)
      );
    case 'dreadLichSovereign':
      return (grouped() ? legal('disruptLife', {}) : undefined) ?? attack('lichTouch') ?? attack('lichBolt');
    case 'abyssalBalorOverlord':
      return attack('balorWhip') ?? closeGap('epicTeleport', 17.9);
    case 'imperialEclipseEmperor':
      return (
        (grouped() ? legal('eclipseWave', {}) : undefined) ?? attack('eclipseGreatsword') ?? closeGap('shadowDash', 8.9)
      );
    case 'stormTempestGiant':
      return (grouped(4.5) ? legal('thunderclapWave', {}) : undefined) ?? attack('tempestGreatsword');
    case 'vampireDreadLord': {
      const hit = attack(boss.hp.current < boss.hp.max ? 'vampireBite' : 'dreadClaw');
      return hit ?? closeGap('shadowDash', 8.9);
    }
    case 'starspawnBeholder': {
      const rays = ['eyeRayDisintegration', 'eyeRayEnervation', 'eyeRayFear', 'eyeRayTelekinetic', 'eyeRayParalyzing'];
      return attack(
        rays[((state.combat?.round ?? 0) + (boss.resources.legendaryActions?.current ?? 0)) % rays.length] ??
          'eyeRayFear',
      );
    }
    case 'adultCrimsonDragon': {
      return (
        (grouped(4.5) ? legal('crimsonWingAttack', {}) : undefined) ?? attack('crimsonRend') ?? attack('scorchingRay')
      );
    }
    case 'youngObsidianDragon': {
      const near = enemies.filter(
        (t) => creatureDistance(boss, t) <= 4.5 + 1e-6 && legal('tailPush', { entities: [t.id] }),
      );
      return (near.length > 1 ? legal('wingGust', {}) : undefined) ?? attack('tailPush');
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
