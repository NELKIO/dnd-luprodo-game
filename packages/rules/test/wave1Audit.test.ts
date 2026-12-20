import { describe, expect, it } from 'vitest';
import {
  applyCommand,
  applyStatus,
  applyStoryEffects,
  BASE_REACH,
  checkCombatEnd,
  compileMap,
  type GameEvent,
  isGameState,
  moveTo,
  resetUsage,
  usageOf,
} from '../src';
import { releaseGrapples } from '../src/combat/grapple';
import { parseResume } from '../src/pipeline/session';
import { EPS, BASE_REACH as REACH } from '../src/pipeline/targets';
import { campaign, meta, required } from './fixtures/campaign';
import { duelContent, seedWhere } from './fixtures/duel';
import { FLOOR, ladderDef, makeMapDef, v } from './fixtures/miniMap';

describe('Wave-1 audit P1 fixes', () => {
  describe('1. recursive rng.bias guard, safe parseResume, and strengthened isGameState', () => {
    it('rejects nested rng.bias in isGameState and strips it recursively on applyCommand', () => {
      const { s, content, map } = campaign();
      const inner = JSON.parse(JSON.stringify(s));
      inner.rng.bias = 'max';
      const middle = JSON.parse(JSON.stringify(s));
      middle.pendingReaction = {
        id: 'rp1',
        who: 'a',
        reaction: 'brace',
        window: 'beforeDamage',
        trigger: {},
        resume: { op: { t: 'turnEnd', who: 'a' }, snapshot: inner, decisions: [], seq: 0 },
      };
      const outer = JSON.parse(JSON.stringify(s));
      outer.pendingReaction = {
        id: 'rp2',
        who: 'a',
        reaction: 'brace',
        window: 'beforeDamage',
        trigger: {},
        resume: { op: { t: 'turnEnd', who: 'a' }, snapshot: middle, decisions: [], seq: 0 },
      };

      expect(isGameState(outer)).toBe(false);

      // Declining strips nested bias cleanly and produces a valid state without mutating input
      const res = applyCommand(outer, { t: 'reaction', promptId: 'rp2', accept: false }, content, map);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.state.rng.bias).toBeUndefined();
        expect(isGameState(res.state)).toBe(true);
      }
      expect(outer.pendingReaction.resume.snapshot.pendingReaction.resume.snapshot.rng.bias).toBe('max');

      const cleanWithNested = JSON.parse(JSON.stringify(outer));
      expect(isGameState(cleanWithNested)).toBe(false);
      delete cleanWithNested.pendingReaction.resume.snapshot.pendingReaction.resume.snapshot.rng.bias;
      expect(isGameState(cleanWithNested)).toBe(true);
    });

    it('rejects deeply nested resume chains (>64) in isGameState without crashing', () => {
      const { s } = campaign();
      let node: Record<string, unknown> = JSON.parse(JSON.stringify(s));
      for (let i = 0; i < 66; i++) {
        const next = JSON.parse(JSON.stringify(s));
        next.pendingReaction = {
          id: `rp${i}`,
          who: 'a',
          reaction: 'brace',
          window: 'beforeDamage',
          trigger: {},
          resume: { op: { t: 'turnEnd', who: 'a' }, snapshot: node, decisions: [], seq: 0 },
        };
        node = next;
      }
      expect(isGameState(node)).toBe(false);
    });

    it('strips nested rng.bias when a reaction command resumes a valid snapshot', () => {
      const { s, content, map, start, play } = campaign(seedWhere([20, 20], ([a, b]) => required(a) > required(b) + 1));
      content.reactions.brace = required(duelContent().reactions.brace);
      const actor = required(s.entities.a);
      actor.reactions.push('brace');
      actor.reactionPolicy.brace = 'ask';
      content.hazards.fire = {
        ...meta,
        id: 'fire',
        layer: 'ground',
        onTurnEnd: [{ e: 'damage', to: 'target', amount: 3, type: 'fire' }],
      };
      s.hazards.push({ id: 'h', hazard: 'fire', ownerId: 'x', center: actor.pos, radius: 1 });
      start();
      const pause = play({ t: 'endTurn', actor: 'a' });
      const withBias = JSON.parse(JSON.stringify(pause.state));
      withBias.pendingReaction.resume.snapshot.rng.bias = 'max';
      withBias.pendingReaction.resume.snapshot.pendingReaction = {
        id: 'rp0',
        who: 'a',
        reaction: 'brace',
        window: 'beforeDamage',
        trigger: {},
        resume: {
          op: { t: 'turnEnd', who: 'a' },
          snapshot: { ...JSON.parse(JSON.stringify(s)), rng: { ...s.rng, bias: 'min' } },
          decisions: [],
          seq: 0,
        },
      };
      expect(isGameState(withBias)).toBe(false);
      const res = applyCommand(
        withBias,
        { t: 'reaction', promptId: required(withBias.pendingReaction).id, accept: true },
        content,
        map,
      );
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.state.rng.bias).toBeUndefined();
        expect(isGameState(res.state)).toBe(true);
      }
      // Input state is not mutated
      expect(withBias.pendingReaction.resume.snapshot.rng.bias).toBe('max');
    });

    it('parseResume rejects malformed resume/snapshot/rng with invalidTarget', () => {
      for (const bad of [
        undefined,
        null,
        [],
        { op: { t: 'turnEnd' }, snapshot: null, decisions: [], seq: 0 },
        { op: { t: 'turnEnd' }, snapshot: [], decisions: [], seq: 0 },
        { op: { t: 'turnEnd' }, snapshot: {}, decisions: [], seq: 0 },
        { op: { t: 'turnEnd' }, snapshot: { rng: { seed: 's', s: [1, 2, 3] } }, decisions: [], seq: 0 },
        { op: { t: 'turnEnd' }, snapshot: { rng: { seed: 's', s: [1, 2, 3, Number.NaN] } }, decisions: [], seq: 0 },
        { op: null, snapshot: { rng: { seed: 's', s: [1, 2, 3, 4] } }, decisions: [], seq: 0 },
        { op: { t: 'turnEnd' }, snapshot: { rng: { seed: 's', s: [1, 2, 3, 4] } }, decisions: 'no', seq: 0 },
        {
          op: { t: 'turnEnd' },
          snapshot: { rng: { seed: 's', s: [1, 2, 3, 4] } },
          decisions: [],
          seq: Number.POSITIVE_INFINITY,
        },
      ]) {
        expect(() => parseResume(bad as never)).toThrow('invalidTarget');
      }

      const { s, content, map } = campaign();
      s.pendingReaction = {
        id: 'rp1',
        who: 'a',
        reaction: 'brace',
        window: 'beforeDamage',
        trigger: {},
        resume: { op: { t: 'turnEnd', who: 'a' }, snapshot: {}, decisions: [], seq: 0 },
      };
      expect(applyCommand(s, { t: 'reaction', promptId: 'rp1', accept: false }, content, map)).toEqual({
        ok: false,
        reasons: [{ code: 'invalidTarget' }],
      });
    });

    it('isGameState validates combat, dialogue, pendingReaction, hazards, props, items, and flags', () => {
      const { s, start } = campaign();
      start();
      expect(isGameState(s)).toBe(true);
      expect(isGameState({ ...s, combat: {} })).toBe(false);
      expect(isGameState({ ...s, combat: { ...s.combat, round: 'one' } })).toBe(false);
      expect(isGameState({ ...s, combat: { ...s.combat, order: 'bad' } })).toBe(false);
      expect(isGameState({ ...s, combat: { ...s.combat, turn: { actorId: 'a' } } })).toBe(false);
      expect(
        isGameState({
          ...s,
          combat: { ...required(s.combat), turn: { ...required(s.combat).turn, reactionUsed: { a: 'yes' } } },
        }),
      ).toBe(false);

      expect(isGameState({ ...s, dialogue: {} })).toBe(false);
      expect(isGameState({ ...s, dialogue: { dialogueId: 'd', nodeId: 'n', actor: 'a' } })).toBe(true);
      expect(isGameState({ ...s, dialogue: { dialogueId: 'd', nodeId: 'n', actor: 1 } })).toBe(false);

      expect(isGameState({ ...s, pendingReaction: {} })).toBe(false);
      expect(
        isGameState({
          ...s,
          pendingReaction: { id: 'rp1', who: 'a', reaction: 'r', window: 'beforeDamage', trigger: {} },
        }),
      ).toBe(true);
      expect(
        isGameState({
          ...s,
          pendingReaction: { id: 'rp1', who: 'a', reaction: 'r', window: 'beforeDamage', trigger: 'bad' },
        }),
      ).toBe(false);

      expect(isGameState({ ...s, hazards: ['bad'] })).toBe(false);
      expect(isGameState({ ...s, props: { p: 'bad' } })).toBe(false);
      expect(isGameState({ ...s, items: { i: null } })).toBe(false);
      expect(isGameState({ ...s, flags: [] })).toBe(false);
    });
  });

  describe('2. rest resets usage only for living resting party members', () => {
    it('does not reset hostile or dead entity usage on rest, while resetUsage without entityIds resets all', () => {
      const { s, play } = campaign();
      const a = required(s.entities.a);
      const b = required(s.entities.b);
      const x = required(s.entities.x);
      a.usage = { 'shortRest|featA': 1, 'longRest|featLong': 1 };
      b.life.state = 'dead';
      b.hp.current = 0;
      b.usage = { 'shortRest|featB': 1 };
      x.usage = { 'shortRest|enemyShort': 1, 'longRest|enemyLong': 1 };

      const afterShort = play({ t: 'rest', kind: 'short' }).state;
      expect(usageOf(required(afterShort.entities.a), 'shortRest', 'featA')).toBe(0);
      expect(usageOf(required(afterShort.entities.a), 'longRest', 'featLong')).toBe(1);
      expect(usageOf(required(afterShort.entities.b), 'shortRest', 'featB')).toBe(1);
      expect(usageOf(required(afterShort.entities.x), 'shortRest', 'enemyShort')).toBe(1);
      expect(usageOf(required(afterShort.entities.x), 'longRest', 'enemyLong')).toBe(1);

      const afterLong = applyCommand(afterShort, { t: 'rest', kind: 'long' }, campaign().content, campaign().map);
      expect(afterLong.ok).toBe(true);
      if (afterLong.ok) {
        expect(usageOf(required(afterLong.state.entities.a), 'longRest', 'featLong')).toBe(0);
        expect(usageOf(required(afterLong.state.entities.b), 'shortRest', 'featB')).toBe(1);
        expect(usageOf(required(afterLong.state.entities.x), 'shortRest', 'enemyShort')).toBe(1);
        expect(usageOf(required(afterLong.state.entities.x), 'longRest', 'enemyLong')).toBe(1);

        resetUsage(afterLong.state, ['shortRest', 'longRest']);
        expect(usageOf(required(afterLong.state.entities.x), 'shortRest', 'enemyShort')).toBe(0);
        expect(usageOf(required(afterLong.state.entities.x), 'longRest', 'enemyLong')).toBe(0);
      }
    });
  });

  describe('3. checkCombatEnd skips fled enemies for XP', () => {
    it('awards XP only for defeated enemies, not fled ones', () => {
      const { s, content, map, start } = campaign();
      content.creatures['test.bandit'] = { ...required(content.creatures['test.bandit']), xp: 100 };
      const y = JSON.parse(JSON.stringify(required(s.entities.x)));
      y.id = 'y';
      s.entities.y = y;
      start(['a', 'x', 'y']);
      required(s.entities.x).life.state = 'dead';
      required(s.entities.x).hp.current = 0;
      required(s.entities.y).fled = true;
      const before = s.xp;
      const out: GameEvent[] = [];
      expect(checkCombatEnd({ s, content, map, out })).toBe(true);
      expect(s.xp).toBe(before + 100);
      expect(out).toContainEqual(expect.objectContaining({ t: 'combatEnded', result: 'victory' }));
    });
  });

  describe('4. releaseGrapples & despawn cleanup', () => {
    it('releaseGrapples removes grappled status whose sourceId is missing', () => {
      const { s, content } = campaign();
      applyStatus(s, 'a', 'grappled', { sourceId: 'ghost' }, content, []);
      expect(s.entities.a?.statuses.some((st) => st.statusId === 'grappled')).toBe(true);
      const out: GameEvent[] = [];
      releaseGrapples(s, content, out);
      expect(s.entities.a?.statuses.some((st) => st.statusId === 'grappled')).toBe(false);
      expect(out).toContainEqual(expect.objectContaining({ t: 'statusRemoved', target: 'a', statusId: 'grappled' }));
    });

    it('despawn removes grapples sourced by despawned entity and advances active combat turn', () => {
      const { s, content, map, start } = campaign();
      const y = JSON.parse(JSON.stringify(required(s.entities.x)));
      y.id = 'y';
      s.entities.y = y;
      start(['a', 'x', 'y']);
      const combat = required(s.combat);
      const xIdx = combat.order.findIndex((o) => o.entityId === 'x');
      combat.index = xIdx;
      combat.turn.actorId = 'x';
      applyStatus(s, 'a', 'grappled', { sourceId: 'x' }, content, []);
      const out: GameEvent[] = [];
      applyStoryEffects({ s, content, map, out }, 'a', [{ e: 'despawn', entity: 'x' }]);
      expect(s.entities.x).toBeUndefined();
      expect(s.entities.a?.statuses.some((st) => st.statusId === 'grappled')).toBe(false);
      expect(s.combat).toBeDefined();
      expect(s.combat?.turn.actorId).not.toBe('x');
      expect(out).toContainEqual(expect.objectContaining({ t: 'despawned', who: 'x' }));
    });

    it('despawn ends combat cleanly when the last hostile on its own turn is despawned', () => {
      const { s, content, map, start } = campaign();
      start(['a', 'x']);
      const combat = required(s.combat);
      combat.index = combat.order.findIndex((o) => o.entityId === 'x');
      combat.turn.actorId = 'x';
      const out: GameEvent[] = [];
      applyStoryEffects({ s, content, map, out }, 'a', [{ e: 'despawn', entity: 'x' }]);
      expect(s.entities.x).toBeUndefined();
      expect(s.combat).toBeUndefined();
      expect(s.mode).toBe('exploration');
    });
  });

  describe('5. items.ts reach, destroyed container, combat turn/alive guards, re-equip noop', () => {
    it('allows BASE_REACH + EPS tolerance and rejects destroyed non-pickup containers', () => {
      const { s, content, map } = campaign();
      s.props.safe = { locked: false, open: true, lootIds: ['itm1'] };
      s.items.itm1 = { id: 'itm1', defId: 'shield' };
      const safePos = required(map.def.props.find((p) => p.id === 'safe')).pos;
      // Place hero 'a' at exact BASE_REACH + EPS/2 (within tolerance) — wait, hero radius is 0.45, so center distance = BASE_REACH + 0.45 + EPS/2
      required(s.entities.a).pos = v(safePos.x, safePos.y, safePos.z + REACH + 0.45 + EPS / 2);
      const ok = applyCommand(s, { t: 'transferItem', itemId: 'itm1', from: { prop: 'safe' }, to: 'a' }, content, map);
      expect(ok.ok).toBe(true);

      // Destroyed non-pickup container rejected
      const destroyed = JSON.parse(JSON.stringify(s));
      destroyed.props.safe.destroyed = true;
      expect(
        applyCommand(destroyed, { t: 'transferItem', itemId: 'itm1', from: { prop: 'safe' }, to: 'a' }, content, map),
      ).toEqual({ ok: false, reasons: [{ code: 'propDestroyed' }] });

      // Pickup marked destroyed is still lootable
      destroyed.pickups = { p1: v(safePos.x, safePos.y, safePos.z) };
      destroyed.props.p1 = { open: true, destroyed: true, lootIds: ['itm1'] };
      expect(
        applyCommand(destroyed, { t: 'transferItem', itemId: 'itm1', from: { prop: 'p1' }, to: 'a' }, content, map).ok,
      ).toBe(true);
    });

    it('guards transferItem in combat by active turn actor and alive state', () => {
      const { s, content, map, start } = campaign();
      s.props.safe = { locked: false, open: true, lootIds: ['itm1'] };
      s.items.itm1 = { id: 'itm1', defId: 'shield' };
      required(s.entities.a).pos = v(4, 0, 4);
      required(s.entities.b).pos = v(4, 0, 4);
      start(['a', 'b', 'x']);
      const combat = required(s.combat);
      combat.index = combat.order.findIndex((o) => o.entityId === 'a');
      combat.turn.actorId = 'a';

      // Inactive party member cannot loot
      expect(
        applyCommand(s, { t: 'transferItem', itemId: 'itm1', from: { prop: 'safe' }, to: 'b' }, content, map),
      ).toEqual({ ok: false, reasons: [{ code: 'notYourTurn' }] });

      // Active alive party member can loot
      const looted = applyCommand(
        s,
        { t: 'transferItem', itemId: 'itm1', from: { prop: 'safe' }, to: 'a' },
        content,
        map,
      );
      expect(looted.ok).toBe(true);
      if (!looted.ok) throw Error();

      // Active alive party member can give item to teammate
      expect(
        applyCommand(looted.state, { t: 'transferItem', itemId: 'itm1', from: 'a', to: 'b' }, content, map).ok,
      ).toBe(true);

      // Downed active actor cannot transfer/loot
      required(s.entities.a).life.state = 'downed';
      expect(
        applyCommand(s, { t: 'transferItem', itemId: 'itm1', from: { prop: 'safe' }, to: 'a' }, content, map),
      ).toEqual({ ok: false, reasons: [{ code: 'actorDown' }] });

      // Dead active actor cannot transfer/loot
      required(s.entities.a).life.state = 'dead';
      expect(
        applyCommand(s, { t: 'transferItem', itemId: 'itm1', from: { prop: 'safe' }, to: 'a' }, content, map),
      ).toEqual({ ok: false, reasons: [{ code: 'actorDead' }] });
    });

    it('short-circuits re-equipping an already-equipped item in the same slot', () => {
      const { s, content, map } = campaign();
      s.items.sh = { id: 'sh', defId: 'shield' };
      required(s.entities.a).equipment.offHand = 'sh';
      const r = applyCommand(s, { t: 'equip', actor: 'a', itemId: 'sh', slot: 'offHand' }, content, map);
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.events).toEqual([]);
        expect(r.state.entities.a?.equipment.offHand).toBe('sh');
      }
    });
  });

  describe('6. interact.ts locked use guard and bidirectional 3D ladder climb', () => {
    it('rejects verb use on locked prop without key and allows with key', () => {
      const { s, content } = campaign();
      const map = compileMap(
        makeMapDef({
          brushes: [FLOOR],
          props: [
            {
              id: 'lever',
              kind: 'lever',
              pos: v(4, 0, 4),
              rotY: 0,
              state: { locked: true, active: false },
              interact: ['use'],
            },
          ],
          spawns: [],
        }),
      );
      s.props.lever = { locked: true, active: false };
      required(s.entities.a).pos = v(4, 0, 4.5);
      expect(
        applyCommand(s, { t: 'interact', actor: 'a', verb: 'use', target: { prop: 'lever' } }, content, map),
      ).toEqual({
        ok: false,
        reasons: [{ code: 'locked' }],
      });

      content.items.leverKey = {
        ...required(content.items.shield),
        id: 'leverKey',
        kind: 'key',
        key: { props: ['lever'] },
      };
      s.items.lk = { id: 'lk', defId: 'leverKey' };
      required(s.entities.a).inventory.push('lk');
      const ok = applyCommand(s, { t: 'interact', actor: 'a', verb: 'use', target: { prop: 'lever' } }, content, map);
      expect(ok.ok).toBe(true);
      if (ok.ok) expect(ok.state.props.lever?.active).toBe(true);
    });

    it('climbs ladder bidirectionally in 3D and checks vertical reach', () => {
      const { s, content } = campaign();
      const map = compileMap({
        ...ladderDef,
        props: [
          { id: 'ladBottom', kind: 'ladder', pos: v(7.75, 0, 5.25), rotY: 0, interact: ['climb'] },
          { id: 'ladTop', kind: 'ladder', pos: v(8.25, 3, 5.25), rotY: 0, interact: ['climb'] },
          { id: 'ladBadY', kind: 'ladder', pos: v(7.75, 6, 5.25), rotY: 0, interact: ['climb'] },
        ],
      });
      s.props.ladBottom = {};
      s.props.ladTop = {};
      s.props.ladBadY = {};
      required(s.entities.a).pos = v(7.25, 0, 5.25);

      const up = applyCommand(
        s,
        { t: 'interact', actor: 'a', verb: 'climb', target: { prop: 'ladBottom' } },
        content,
        map,
      );
      expect(up.ok).toBe(true);
      if (!up.ok) throw Error();
      expect(up.state.entities.a?.pos.y).toBeCloseTo(3, 5);

      const down = applyCommand(
        up.state,
        { t: 'interact', actor: 'a', verb: 'climb', target: { prop: 'ladTop' } },
        content,
        map,
      );
      expect(down.ok).toBe(true);
      if (!down.ok) throw Error();
      expect(down.state.entities.a?.pos.y).toBeCloseTo(0, 5);

      // Too far vertically from both ladder endpoints
      required(s.entities.a).pos = v(7.75, 6, 5.25);
      const bad = applyCommand(
        s,
        { t: 'interact', actor: 'a', verb: 'climb', target: { prop: 'ladBadY' } },
        content,
        map,
      );
      expect(bad).toEqual({ ok: false, reasons: [{ code: 'noPath' }] });
      expect(BASE_REACH).toBe(1.5);
    });
  });

  describe('7. exploration.ts stops follower loop on pendingReaction / combat and refreshes mapView', () => {
    it('stops remaining followers when a follower triggers a reaction pause', () => {
      const { s, content, map } = campaign();
      s.party.groups = [['a', 'b', 'c']];
      required(s.entities.a).pos = v(3, 0, 4);
      required(s.entities.b).pos = v(4.5, 0, 4);
      required(s.entities.c).pos = v(6, 0, 4);
      const b = required(s.entities.b);
      const c = required(s.entities.c);
      const cStart = { ...c.pos };
      content.reactions.brace = required(duelContent().reactions.brace);
      b.reactions.push('brace');
      b.reactionPolicy.brace = 'ask';
      content.hazards.fire = {
        ...meta,
        id: 'fire',
        layer: 'ground',
        onEnter: [{ e: 'damage', to: 'target', amount: 3, type: 'fire' }],
      };
      // Позиция 1-го спутника в клине при движении лидера в (3, 0, 10) по +Z: (4.15, 0, 8.55).
      s.hazards.push({ id: 'h', hazard: 'fire', ownerId: 'x', center: v(4.15, 0, 8.55), radius: 0.5 });

      const out: GameEvent[] = [];
      moveTo({ s, content, map, out }, 'a', v(3, 0, 10), true);
      expect(s.pendingReaction).toBeDefined();
      expect(s.pendingReaction?.who).toBe('b');
      expect(b.pos).not.toEqual(v(4.5, 0, 4));
      expect(c.pos).toEqual(cStart);
    });
  });

  describe('8. progression.ts mastery cap, { minutes } expiration, and long rest tempHp event', () => {
    it('uses highest weaponMastery count across levels, ignores undefined kinds, and deduplicates choices', () => {
      const { s, content, map } = campaign();
      content.classes.fighter = {
        ...required(content.classes.fighter),
        levels: [
          { level: 1, choices: [{ c: 'weaponMastery', count: 2, kinds: {}, swapOn: 'longRest' }] },
          { level: 4, choices: [{ c: 'weaponMastery', count: 3, kinds: {}, swapOn: 'longRest' }] },
        ],
      };
      content.items.dagger = {
        ...required(content.items.longsword),
        id: 'dagger',
        weapon: { ...required(content.items.longsword?.weapon), kind: 'dagger' },
      };
      content.items.mace = {
        ...required(content.items.longsword),
        id: 'mace',
        weapon: { ...required(content.items.longsword?.weapon), kind: 'mace' },
      };
      // Ensure a non-weapon item exists (whose weapon?.kind is undefined)
      expect(content.items.shield?.weapon).toBeUndefined();
      s.xp = 2700; // level 4 threshold
      const ok = applyCommand(
        s,
        {
          t: 'levelUp',
          actor: 'a',
          choice: { weaponMasteries: ['longsword', 'dagger', 'mace', 'longsword'] },
        },
        content,
        map,
      );
      expect(ok.ok).toBe(true);
      if (ok.ok) {
        expect(ok.state.entities.a?.weaponMasteries).toEqual(['longsword', 'dagger', 'mace']);
      }

      const tooMany = applyCommand(
        s,
        { t: 'levelUp', actor: 'a', choice: { weaponMasteries: ['longsword', 'dagger', 'mace', 'invalid'] } },
        content,
        map,
      );
      expect(tooMany).toEqual({ ok: false, reasons: [{ code: 'notKnown' }] });
    });

    it('decrements { minutes } durations on short (60) and long (480) rests', () => {
      const { s, content, map } = campaign();
      applyStatus(s, 'a', 'sapped', { sourceId: 'a' }, content, []);
      applyStatus(s, 'a', 'vexed', { sourceId: 'a' }, content, []);
      applyStatus(s, 'a', 'slowed', { sourceId: 'a' }, content, []);
      for (const st of required(s.entities.a).statuses) {
        if (st.statusId === 'sapped') st.duration = { minutes: 120 };
        if (st.statusId === 'vexed') st.duration = { minutes: 60 };
        if (st.statusId === 'slowed') st.duration = { minutes: 500 };
      }

      const shortRes = applyCommand(s, { t: 'rest', kind: 'short' }, content, map);
      expect(shortRes.ok).toBe(true);
      if (!shortRes.ok) throw Error();
      const afterShort = required(shortRes.state.entities.a).statuses;
      expect(afterShort.find((st) => st.statusId === 'vexed')).toBeUndefined();
      expect(afterShort.find((st) => st.statusId === 'sapped')?.duration).toEqual({ minutes: 60 });
      expect(afterShort.find((st) => st.statusId === 'slowed')?.duration).toEqual({ minutes: 440 });

      const longRes = applyCommand(shortRes.state, { t: 'rest', kind: 'long' }, content, map);
      expect(longRes.ok).toBe(true);
      if (!longRes.ok) throw Error();
      expect(required(longRes.state.entities.a).statuses).toEqual([]);
    });

    it('emits tempHp 0 on long rest only when temp HP was > 0', () => {
      const { s, content, map } = campaign();
      required(s.entities.a).hp.temp = 5;
      required(s.entities.b).hp.temp = 0;
      const res = applyCommand(s, { t: 'rest', kind: 'long' }, content, map);
      expect(res.ok).toBe(true);
      if (!res.ok) throw Error();
      expect(res.state.entities.a?.hp.temp).toBe(0);
      expect(res.events).toContainEqual(expect.objectContaining({ t: 'tempHp', target: 'a', amount: 0 }));
      expect(res.events.filter((e) => e.t === 'tempHp' && e.target === 'b')).toHaveLength(0);
    });
  });
});
