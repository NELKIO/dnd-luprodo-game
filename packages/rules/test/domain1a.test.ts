import { describe, expect, it } from 'vitest';
import {
  applyCommand,
  applyDamage,
  checkCombatEnd,
  compileMap,
  coverBetween,
  creaturesInArea,
  type GameEvent,
  hasLineOfSight,
  isProtectedNeutralNpc,
  killCreature,
  type ReactionPrompt,
  resolveArea,
  startDialogue,
  validateAction,
} from '../src';
import { campaign, meta, required } from './fixtures/campaign';
import { duelContent, duelState, eventsOf, fighter, giveTurn, slots } from './fixtures/duel';
import { brush, FLOOR, makeMapDef, miniMapDef, v } from './fixtures/miniMap';

describe('Wave 1 Domain 1A unit tests', () => {
  describe('(a) decideAiReaction in windows.ts & pipeline', () => {
    it('passes full ReactionPrompt to decideAiReaction, skips on accept:false, and uses chosen option on accept:true', () => {
      const content = duelContent();
      content.reactions.ward = {
        ...meta,
        id: 'ward',
        window: 'beforeDamage',
        scope: 'self',
        if: { p: 'relation', a: 'self', b: 'target', is: 'self' },
        cost: [
          { res: 'reaction', amount: 1 },
          { res: 'spellSlot', amount: 1, level: 'chosenSlot' },
        ],
        usefulness: 'always',
        prompt: 'ask',
        do: [{ e: 'modifyWindow', op: 'halveDamage' }],
      };
      const hero = fighter('hero', 'duel.fighter', v(0, 0, 0), { faction: 'party', controller: 'p1' });
      const aiEnemy = fighter('enemy', 'duel.fighter', v(1.5, 0, 0), {
        faction: 'hostile',
        controller: 'ai',
        reactions: ['ward'],
        reactionPolicy: { ward: 'ask' },
      });
      slots(aiEnemy, [1, 1]);
      const baseState = duelState([hero, aiEnemy], content);
      giveTurn(baseState, 'hero', content);
      const map = compileMap(makeMapDef({ brushes: [FLOOR] }));

      // Auto-hit action guarantees beforeDamage window fires deterministically
      content.actions.zap = {
        ...meta,
        id: 'zap',
        tags: ['harmful'],
        economy: 'action',
        targeting: { type: 'creature', range: { m: 9 } },
        resolution: { kind: 'auto' },
        outcomes: { always: [{ e: 'damage', to: 'target', amount: 10, type: 'force' }] },
      };
      hero.actions.push('zap');

      // 1. decideAiReaction returns { accept: false } -> reaction skipped, slot NOT spent
      const seenPrompts: ReactionPrompt[] = [];
      const declined = applyCommand(
        baseState,
        { t: 'useAction', actor: 'hero', action: 'zap', targets: { entities: ['enemy'] } },
        content,
        map,
        {
          decideAiReaction: (_state, prompt) => {
            seenPrompts.push(prompt);
            return { accept: false };
          },
        },
      );
      expect(declined.ok).toBe(true);
      if (!declined.ok) throw Error();
      expect(seenPrompts).toHaveLength(1);
      expect(seenPrompts[0]).toMatchObject({
        who: 'enemy',
        reaction: 'ward',
        window: 'beforeDamage',
        options: ['1', '2'],
        trigger: { actor: 'hero', target: 'enemy', damage: 10 },
      });
      expect(eventsOf(declined.events, 'reactionUsed')).toHaveLength(0);
      expect(declined.state.entities.enemy?.resources.spellSlot?.byLevel).toEqual([1, 1]);
      expect(declined.state.entities.enemy?.hp.current).toBe(aiEnemy.hp.max - 10);

      // 2. decideAiReaction returns { accept: true, option: '2' } -> spends level-2 slot and halves damage
      const acceptedOpt2 = applyCommand(
        baseState,
        { t: 'useAction', actor: 'hero', action: 'zap', targets: { entities: ['enemy'] } },
        content,
        map,
        {
          decideAiReaction: () => ({ accept: true, option: '2' }),
        },
      );
      expect(acceptedOpt2.ok).toBe(true);
      if (!acceptedOpt2.ok) throw Error();
      expect(eventsOf(acceptedOpt2.events, 'reactionUsed')).toHaveLength(1);
      expect(acceptedOpt2.state.entities.enemy?.resources.spellSlot?.byLevel).toEqual([1, 0]);
      expect(acceptedOpt2.state.entities.enemy?.hp.current).toBe(aiEnemy.hp.max - 5);

      // 3. No decideAiReaction -> backwards-compatible auto-accept with lowest slot ('1')
      const legacy = applyCommand(
        baseState,
        { t: 'useAction', actor: 'hero', action: 'zap', targets: { entities: ['enemy'] } },
        content,
        map,
      );
      expect(legacy.ok).toBe(true);
      if (!legacy.ok) throw Error();
      expect(eventsOf(legacy.events, 'reactionUsed')).toHaveLength(1);
      expect(legacy.state.entities.enemy?.resources.spellSlot?.byLevel).toEqual([0, 1]);
      expect(legacy.state.entities.enemy?.hp.current).toBe(aiEnemy.hp.max - 5);
    });

    it('forwards decideAiReaction through turnEndRules (hazard damage reaction)', () => {
      const { s, content, map, start } = campaign();
      content.reactions.brace = required(duelContent().reactions.brace);
      const enemy = required(s.entities.x);
      enemy.controller = 'ai';
      enemy.reactions.push('brace');
      enemy.reactionPolicy.brace = 'ask';
      content.hazards.fire = {
        ...meta,
        id: 'fire',
        layer: 'ground',
        onTurnEnd: [{ e: 'damage', to: 'target', amount: 6, type: 'fire' }],
      };
      s.hazards.push({ id: 'h', hazard: 'fire', ownerId: 'a', center: enemy.pos, radius: 1 });
      start(['a', 'x']);
      const combat = required(s.combat);
      combat.index = combat.order.findIndex((o) => o.entityId === 'x');
      combat.turn.actorId = 'x';

      let called = false;
      const res = applyCommand(s, { t: 'endTurn', actor: 'x' }, content, map, {
        decideAiReaction: (_st, prompt) => {
          called = true;
          expect(prompt.who).toBe('x');
          expect(prompt.reaction).toBe('brace');
          return { accept: false };
        },
      });
      expect(res.ok).toBe(true);
      expect(called).toBe(true);
      if (res.ok) {
        expect(eventsOf(res.events, 'reactionUsed')).toHaveLength(0);
        expect(res.state.entities.x?.hp.current).toBe(enemy.hp.max - 6);
      }
    });
  });

  describe('(b) protection of neutral quest NPCs', () => {
    it('blocks hostile targeting, AoE, direct damage, and killCreature against neutral NPCs', () => {
      const content = duelContent();
      content.creatures.questNpc = {
        ...required(content.creatures['duel.fighter']),
        id: 'questNpc',
        kind: 'npc',
        hp: { max: 11 },
      };
      content.actions.blast = {
        ...meta,
        id: 'blast',
        tags: ['spell', 'harmful'],
        economy: 'action',
        targeting: { type: 'area', shape: 'sphere', origin: 'point', range: { m: 18 }, size: { m: 6 } },
        resolution: { kind: 'save', ability: 'dex', dc: 14 },
        outcomes: { onSaveFail: [{ e: 'damage', to: 'target', amount: 20, type: 'fire' }], onSaveSuccess: 'half' },
      };
      const hero = fighter('hero', 'duel.fighter', v(2, 0, 2), { faction: 'party', controller: 'p1' });
      hero.actions.push('blast');
      const npc = fighter('npc', 'duel.fighter', v(3.5, 0, 2), {
        templateId: 'questNpc',
        faction: 'neutral',
        controller: 'ai',
        hp: { max: 11, current: 11, temp: 0 },
      });
      const foe = fighter('foe', 'duel.brute', v(4.5, 0, 2), { faction: 'hostile', controller: 'ai' });
      const state = duelState([hero, npc, foe], content);
      delete state.combat;
      state.mode = 'exploration';
      const map = compileMap(makeMapDef({ brushes: [FLOOR] }));

      expect(isProtectedNeutralNpc(npc, content)).toBe(true);

      // Direct meleeAttack rejected with isNeutral
      const vRes = validateAction(state, 'hero', 'meleeAttack', { entities: ['npc'] }, {}, content, map);
      expect(vRes.ok).toBe(false);
      expect(vRes.reasons.map((r) => r.code)).toContain('isNeutral');

      const cmdRes = applyCommand(
        state,
        { t: 'useAction', actor: 'hero', action: 'meleeAttack', targets: { entities: ['npc'] } },
        content,
        map,
      );
      expect(cmdRes.ok).toBe(false);

      // AoE spell hits hostile foe, excludes neutral NPC, NPC keeps full HP
      const aoeRes = applyCommand(
        state,
        { t: 'useAction', actor: 'hero', action: 'blast', targets: { point: v(4, 0, 2) } },
        content,
        map,
      );
      expect(aoeRes.ok).toBe(true);
      if (aoeRes.ok) {
        expect(aoeRes.state.entities.npc?.hp.current).toBe(11);
        expect(aoeRes.state.entities.npc?.life.state).toBe('alive');
        expect(aoeRes.state.entities.foe?.hp.current).toBeLessThan(foe.hp.max);
      }

      // applyDamage and killCreature cannot harm or kill protected neutral NPC
      const out: GameEvent[] = [];
      expect(applyDamage(state, 'npc', { amount: 50, type: 'fire', crit: false, parts: [] }, content, out)).toBe(0);
      expect(state.entities.npc?.hp.current).toBe(11);
      killCreature(state, 'npc', content, out);
      expect(state.entities.npc?.life.state).toBe('alive');
    });
  });

  describe('(c) mutual death resolves as defeat, not victory', () => {
    it('ends combat with defeat and mode ended when 0 active allies and 0 active enemies remain', () => {
      const { s, content, map, start } = campaign();
      content.creatures['test.bandit'] = { ...required(content.creatures['test.bandit']), xp: 200 };
      start(['a', 'x']);
      required(s.entities.a).hp.current = 0;
      required(s.entities.a).life.state = 'downed';
      required(s.entities.x).hp.current = 0;
      required(s.entities.x).life.state = 'dead';
      const xpBefore = s.xp;
      const out: GameEvent[] = [];

      expect(checkCombatEnd({ s, content, map, out })).toBe(true);
      expect(s.mode).toBe('ended');
      expect(s.flags['scene.outcome']).toBe('defeat');
      expect(s.xp).toBe(xpBefore);
      expect(out).toContainEqual(expect.objectContaining({ t: 'combatEnded', result: 'defeat' }));
    });
  });

  describe('(d) ladder climb from upper tier (academyHall pattern)', () => {
    it('allows climbing up from bottom and climbing down from top when ladder prop sits at y=0', () => {
      const { s, content } = campaign();
      const map = compileMap(
        makeMapDef({
          size: { w: 30, d: 34 },
          brushes: [
            brush('floor', 'floor', v(0, -0.3, 0), v(30, 0, 34)),
            brush('gallery', 'platform', v(0.5, 0, 29.5), v(29.5, 3, 33.5)),
            brush('parapet_w', 'wall', v(0.5, 3, 29.5), v(24, 3.6, 30)),
            brush('parapet_e', 'wall', v(26, 3, 29.5), v(29.5, 3.6, 30)),
          ],
          props: [{ id: 'ladder_n', kind: 'ladder', pos: v(25.25, 0, 29.4), rotY: Math.PI, interact: ['climb'] }],
          climbLinks: [{ from: v(25.25, 0, 28.75), to: v(25.25, 3, 30.75), kind: 'ladder' }],
        }),
      );
      s.props.ladder_n = {};
      required(s.entities.a).pos = v(25.25, 0, 28.75);

      const up = applyCommand(
        s,
        { t: 'interact', actor: 'a', verb: 'climb', target: { prop: 'ladder_n' } },
        content,
        map,
      );
      expect(up.ok).toBe(true);
      if (!up.ok) throw Error();
      expect(up.state.entities.a?.pos.y).toBeCloseTo(3, 4);

      // Stand on upper gallery (3m vertically above ladder_n.pos!) and climb back down
      const down = applyCommand(
        up.state,
        { t: 'interact', actor: 'a', verb: 'climb', target: { prop: 'ladder_n' } },
        content,
        map,
      );
      expect(down.ok).toBe(true);
      if (!down.ok) throw Error();
      expect(down.state.entities.a?.pos.y).toBeCloseTo(0, 4);

      // Standing far away from both ends still rejects with outOfRange
      const far = JSON.parse(JSON.stringify(s));
      far.entities.a.pos = v(10, 0, 10);
      expect(
        applyCommand(far, { t: 'interact', actor: 'a', verb: 'climb', target: { prop: 'ladder_n' } }, content, map),
      ).toEqual({ ok: false, reasons: [{ code: 'outOfRange' }] });
    });
  });

  describe('(e) cone/line vertical dir.y from elevation & point AoE over parapet', () => {
    it('aims cones and lines downward from elevated platforms to hit ground targets', () => {
      const content = duelContent();
      const caster = fighter('caster', 'duel.fighter', v(8.5, 3, 4), { faction: 'party' });
      const groundTarget = fighter('target', 'duel.brute', v(5, 0, 4), { faction: 'hostile' });
      const state = duelState([caster, groundTarget], content);
      const map = compileMap(
        makeMapDef({
          brushes: [FLOOR, brush('plat', 'platform', v(8, 0, 0), v(12, 3, 8))],
        }),
      );

      const cone = resolveArea(
        caster,
        { type: 'area', shape: 'cone', origin: 'self', size: { m: 6 } },
        groundTarget.pos,
        undefined,
      );
      expect(cone?.dir?.y).toBeCloseTo(-3, 5);
      expect(creaturesInArea(state, map, required(cone))).toEqual(['target']);

      const line = resolveArea(
        caster,
        { type: 'area', shape: 'line', origin: 'self', size: { m: 12 }, width: { m: 1.5 } },
        groundTarget.pos,
        undefined,
      );
      expect(line?.dir?.y).toBeCloseTo(-3, 5);
      expect(creaturesInArea(state, map, required(line))).toEqual(['target']);
    });

    it('point-origin AoE uses fromHeight=0.9 and hits creatures behind a 0.6m parapet', () => {
      const content = duelContent();
      const caster = fighter('caster', 'duel.fighter', v(0.5, 0, 4), { faction: 'party' });
      const target = fighter('target', 'duel.brute', v(7, 0, 4), { faction: 'hostile' });
      const state = duelState([caster, target], content);
      const map = compileMap(
        makeMapDef({
          brushes: [FLOOR, brush('parapet', 'wall', v(5.5, 0, 2), v(6, 0.6, 6))],
        }),
      );
      const sphere = resolveArea(
        caster,
        { type: 'area', shape: 'sphere', origin: 'point', range: { m: 18 }, size: { m: 3 } },
        v(5, 0, 4),
        undefined,
      );
      expect(sphere?.fromHeight).toBe(0.9);
      expect(creaturesInArea(state, map, required(sphere))).toEqual(['target']);
    });
  });

  describe('(f) LOS symmetry, minY clamping, and narrator startDialogue', () => {
    it('keeps creature LOS symmetric around pillars while preserving coverBetween !== full invariant', () => {
      const map = compileMap(miniMapDef);
      const a = v(6.9, 0, 3.75);
      const b = v(6.9, 0, 7.75);
      expect(hasLineOfSight(map, a, b)).toBe(true);
      expect(hasLineOfSight(map, b, a)).toBe(true);
      expect(coverBetween(map, a, b)).toBe('threeQuarters');
      expect(coverBetween(map, b, a)).toBe('threeQuarters');
    });

    it('clamps silhouette minY above target floor so low toHeight on elevated platforms does not hit platform floor', () => {
      const map = compileMap(
        makeMapDef({
          brushes: [FLOOR, brush('tower', 'platform', v(8, 0, 2), v(12, 2, 6))],
        }),
      );
      expect(hasLineOfSight(map, v(2, 0, 4), v(9.5, 2, 4), { toHeight: 0.1 })).toBe(true);
    });

    it('resolves first non-party NPC speaker as dialogue.npc when dialogue starts with narrator', () => {
      const { s, content, map } = campaign();
      content.dialogues.narrated = {
        ...meta,
        id: 'narrated',
        start: 'n1',
        nodes: {
          n1: { kind: 'line', speaker: 'narrator', text: 'intro', next: 'n2' },
          n2: { kind: 'line', speaker: 'a', text: 'party speaks', next: 'n3' },
          n3: { kind: 'line', speaker: 'x', text: 'npc replies', next: 'end' },
          end: { kind: 'end' },
        },
      };
      const out: GameEvent[] = [];
      startDialogue({ s, content, map, out }, 'narrated', 'a');
      expect(s.dialogue?.npc).toBe('x');
    });
  });
});
