import {
  applyCommand,
  type Command,
  compileMap,
  createInitialState,
  findPath,
  type GameState,
  isGameState,
  mapView,
} from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { caravanAmbush, loadBundle, STAGE0_PACKS, validateBundle } from '../src';

const content = loadBundle(STAGE0_PACKS);

function requireValue<T>(x: T | undefined): T {
  if (x === undefined) throw Error('Missing caravan fixture');
  return x;
}

const scenario = requireValue(content.scenarios['stage0-caravan']);
const map = compileMap(requireValue(content.maps[scenario.mapId]));

function execute(s: GameState, cmd: Command) {
  const r = applyCommand(s, cmd, content, map);
  if (!r.ok) throw Error(`Command ${cmd.t} failed: ${JSON.stringify(r.reasons)}`);
  return r;
}

function advanceToChoice(seed: string): GameState {
  let s = createInitialState({ seed, scenario, content, map });
  expect(isGameState(s)).toBe(true);
  expect(s.mode).toBe('dialogue');
  expect(s.dialogue?.dialogueId).toBe('caravan_ambush_intro');
  for (let i = 0; i < 10 && s.mode === 'dialogue' && s.dialogue?.nodeId !== 'choice'; i++) {
    s = execute(s, { t: 'dialogueContinue' }).state;
  }
  expect(s.dialogue?.nodeId).toBe('choice');
  return s;
}

describe('Trial Chapter 2: Caravan Ambush (stage0-caravan)', () => {
  it('validates cleanly in STAGE0_PACKS with zero errors or warnings', () => {
    const res = validateBundle(content);
    expect(res.errors).toEqual([]);
    expect(res.warnings).toEqual([]);
    expect(content.maps.caravanAmbush).toBeDefined();
    expect(content.scenarios['stage0-caravan']).toBeDefined();
  });

  it('places two wagons in the center and surrounds them with walkable connected party & escort spawns', () => {
    const wagons = caravanAmbush.props.filter((p) => p.kind === 'wagon');
    expect(wagons.map((w) => w.id)).toEqual(['wagon_lead', 'wagon_rear']);
    expect(wagons[0]?.pos.x).toBeLessThan(wagons[1]?.pos.x ?? 0);

    const s = createInitialState({ seed: 'path', scenario, content, map });
    const view = mapView(map, s);
    const centerAnchor = { x: 22, y: 0, z: 18 };

    for (const sp of caravanAmbush.spawns) {
      const path = findPath(view, sp.pos, centerAnchor, { radius: 0.4 });
      expect(path, `spawn ${sp.id} must be connected to road center`).not.toBeNull();
    }
  });

  it('gives the deceiver advantage on initiative only and consumes the opening', () => {
    for (let i = 0; i < 24; i++) {
      const choice = advanceToChoice(`bluff-${i}`);
      const actor = requireValue(choice.dialogue).actor;
      const check = execute(choice, { t: 'dialogueChoose', optionId: 'deceive' }).state;
      const result = execute(check, { t: 'dialogueContinue' }).state;
      if (!result.flags.caravanSurprised) continue;
      const combat = execute(result, { t: 'dialogueContinue' });
      expect(combat.state.mode).toBe('combat');
      expect(combat.events).toContainEqual(
        expect.objectContaining({
          t: 'roll',
          roll: expect.objectContaining({ who: actor, kind: 'initiative', mode: 'advantage' }),
        }),
      );
      expect(combat.state.entities[actor]?.statuses.some((s) => s.statusId === 'caravanOpening')).toBe(false);
      return;
    }
    throw Error('No successful deception roll');
  });

  it.each([false, true])('resolves the heist to victory (manifest taken before Yas appears: %s)', (early) => {
    let s = advanceToChoice('caravan-fight');
    s = execute(s, { t: 'dialogueChoose', optionId: 'fight' }).state;
    expect(s.mode).toBe('combat');
    const hostiles = Object.values(s.entities).filter((e) => e.faction === 'hostile' && e.life.state === 'alive');
    expect(hostiles).toHaveLength(6);
    expect(s.entities.caravanDriver).toBeUndefined();

    // Simulate winning the battle and dropping back to exploration.
    const next = structuredClone(s);
    for (const e of Object.values(next.entities)) {
      if (e.faction === 'hostile') {
        e.hp.current = 0;
        e.life.state = 'dead';
      }
    }
    next.mode = 'exploration';
    delete next.combat;
    s = next;

    const revealDriver = () => {
      s = execute(s, { t: 'triggerZone', zoneId: 'caravanClear', actor: 'kairen' }).state;
      expect(s.entities.caravanDriver).toBeDefined();
      expect(s.dialogue?.dialogueId).toBe('caravan_clear');
      s = execute(s, { t: 'dialogueContinue' }).state;
      expect(s.mode).toBe('exploration');
    };
    if (!early) revealDriver();

    // Open and loot chest_caravan between the two wagons to obtain caravanManifest.
    const chestPos = requireValue(caravanAmbush.props.find((p) => p.id === 'chest_caravan')).pos;
    s = execute(s, { t: 'moveTo', actor: 'kairen', dest: { x: chestPos.x, y: 0, z: chestPos.z - 1.25 } }).state;
    s = execute(s, { t: 'interact', actor: 'kairen', target: { prop: 'chest_caravan' }, verb: 'open' }).state;
    const lootIds = [...(s.props.chest_caravan?.lootIds ?? [])];
    const manifestId = lootIds.find((id) => s.items[id]?.defId === 'caravanManifest');
    expect(manifestId).toBeDefined();
    s = execute(s, {
      t: 'transferItem',
      itemId: requireValue(manifestId),
      from: { prop: 'chest_caravan' },
      to: 'kairen',
    }).state;

    if (early) revealDriver();
    // Talk to Yas with the manifest to trigger caravan_victory -> victory EndScreen.
    const driverPos = requireValue(s.entities.caravanDriver).pos;
    s = execute(s, { t: 'moveTo', actor: 'kairen', dest: { x: driverPos.x - 1.5, y: 0, z: driverPos.z + 0.5 } }).state;
    s = execute(s, { t: 'interact', actor: 'kairen', target: { entity: 'caravanDriver' }, verb: 'talk' }).state;
    expect(s.mode).toBe('dialogue');
    expect(s.dialogue?.dialogueId).toBe('caravan_victory');
    const endEvents = [];
    for (let i = 0; i < 6 && s.mode === 'dialogue'; i++) {
      const res = execute(s, { t: 'dialogueContinue' });
      s = res.state;
      endEvents.push(...res.events);
    }
    expect(s.mode).toBe('ended');
    expect(endEvents).toContainEqual(expect.objectContaining({ t: 'sceneEnded', outcome: 'victory' }));
    expect(s.xp).toBeGreaterThanOrEqual(100);
  });
});
