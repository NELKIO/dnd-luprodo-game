import {
  ALL_BATTLE_PRESETS,
  applySessionCommand,
  type BattleConfig,
  buildBattleScenario,
  chooseAiCommand,
  chooseAiReaction,
  createArchetypeDraft,
  stateHash,
} from '@luprodo/game';
import { type Command, mysticArcanumOptions } from '@luprodo/rules';
import { ManualClock, MemoryLocks, MemoryNetwork, MemoryStorage } from 'hostless/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { appContent } from '../content';
import { setLevel, setMysticArcanum } from '../creator/draftOps';
import { cleanState } from '../saves';
import { roomEngine } from './hostlessEngine';
import { makeCustomSlot, makeTemplateSlot } from './lobbyModel';
import { OnlineRoom } from './onlineRoom';

const rooms = new Map<OnlineRoom, ManualClock>();
async function close(r: OnlineRoom) {
  const done = r.leave();
  await rooms.get(r)?.advanceAsync(200);
  await done;
}
afterEach(async () => {
  for (const r of rooms.keys()) await close(r);
  rooms.clear();
});

function must<T>(value: T | null | undefined, msg = 'Missing test value'): T {
  if (value == null) throw new Error(msg);
  return value;
}

const session = (r: OnlineRoom) => must(r.get().match).game.session;
const state = (r: OnlineRoom) => session(r).getState();
const lobby = (r: OnlineRoom) => must(r.get().lobby);
const actor = (r: OnlineRoom) => must(state(r).combat).turn.actorId;

function duel(host: OnlineRoom, guest: OnlineRoom): BattleConfig {
  return {
    arenaId: 'trialCourtyard',
    mode: 'pvp',
    preset: 'twilight',
    seed: 'wave2d-net-l16',
    alpha: [
      { team: 'alpha', slotId: 'alpha', controller: host.playerId, source: { kind: 'template', templateId: 'scout' } },
    ],
    beta: [
      { team: 'beta', slotId: 'beta', controller: guest.playerId, source: { kind: 'template', templateId: 'scout' } },
    ],
  };
}

async function pair() {
  const clock = new ManualClock(200000);
  const net = new MemoryNetwork(clock).medium('relay', { latency: 5 });
  function browser() {
    const storage = new MemoryStorage();
    const locks = new MemoryLocks();
    return {
      storage,
      open: () => {
        const r = new OnlineRoom({
          clock,
          storage,
          locks,
          paths: [net.path('relay')],
          leaveOnPageHide: false,
          kdfIterations: 2,
        });
        rooms.set(r, clock);
        return r;
      },
    };
  }
  const hostEnv = browser();
  const guestEnv = browser();
  const host = hostEnv.open();
  const guest = guestEnv.open();
  await host.connect('Alpha');
  const invite = must(host.invite);
  await guest.connect('Beta', invite);
  const flush = (ms = 250) => clock.advanceAsync(ms);
  await flush(1500);
  expect(guest.get().connection).toBe('online');

  function synced() {
    expect(stateHash(state(host))).toBe(stateHash(state(guest)));
    expect(guest.get().resets).toBe(host.get().resets);
  }
  async function start(config?: BattleConfig) {
    if (config) host.updateConfig(config);
    await flush();
    host.setReady(true);
    guest.setReady(true);
    await flush();
    host.startMatch();
    await flush();
    expect(lobby(host).status).toBe('playing');
    synced();
  }
  async function act(cmd: Command) {
    const local = host.get().turn === 'mine' ? host : guest;
    const result = session(local).send(cmd);
    expect(result.ok, JSON.stringify(result.ok ? cmd : result.reasons)).toBe(true);
    await flush();
    synced();
  }
  return { host, guest, hostBrowser: hostEnv.open, guestBrowser: guestEnv.open, invite, flush, start, act, synced };
}

describe('wave 2D OnlineRoom L16 sync and AI vs AI skirmishes', () => {
  const content = appContent();

  it('checks all 20 L18 preset custom slots fit within OnlineRoom submitSlot size limit', () => {
    const cfg: BattleConfig = {
      arenaId: 'trialCourtyard',
      mode: 'pvp',
      preset: 'twilight',
      seed: 'size-check',
      alpha: [],
      beta: [],
    };
    const oversized: string[] = [];
    for (const preset of ALL_BATTLE_PRESETS) {
      const draft = setLevel(content, createArchetypeDraft(preset.id, content), 18);
      const slot = makeCustomSlot(cfg, 'beta', draft);
      const bytes = JSON.stringify(slot).length;
      if (bytes > 12000) oversized.push(`${preset.id}: ${bytes} bytes (> 12000)`);
    }
    expect(oversized, `Oversized L18 submitSlot payloads:\n${oversized.join('\n')}`).toEqual([]);
  });

  it('syncs L16 Warlock with Mystic Arcanum VI/VII/VIII cast and reload plus L16 Wizard circle 8', async () => {
    const { host, guest, hostBrowser, guestBrowser, invite, flush, start, act, synced } = await pair();
    const config = duel(host, guest);
    host.updateConfig(config);
    await flush();

    let lockDraft = setLevel(content, createArchetypeDraft('classWarlock', content), 16);
    const opts8 = mysticArcanumOptions(content, 8);
    expect(opts8.length).toBeGreaterThan(0);
    // Prefer an explicit castable non-default circle-8 spell if available, else powerWordStun.
    const chosen8 =
      opts8.find((id) => id === 'befuddlement' || id === 'maddeningDarkness' || id === 'powerWordStun') ?? opts8[0];
    if (chosen8) lockDraft = setMysticArcanum(content, lockDraft, 8, chosen8);

    const wizDraft = setLevel(content, createArchetypeDraft('classWizard', content), 16);

    // Reject forged L19 or invalid arcanum8 from guest.
    guest.submitSlot('beta', makeCustomSlot(config, 'beta', { ...wizDraft, level: 19 }));
    guest.submitSlot(
      'beta',
      makeCustomSlot(config, 'beta', {
        ...lockDraft,
        mysticArcanum: { ...lockDraft.mysticArcanum, 8: 'circleOfDeath' },
      }),
    );
    await flush();
    expect(lobby(host).config).toEqual(config);

    const lockSlot = makeCustomSlot(config, 'alpha', lockDraft);
    const wizSlot = makeCustomSlot(config, 'beta', wizDraft);
    await start({
      ...config,
      seed: 'wave2d-arcanum8-sync',
      alpha: [{ ...lockSlot, controller: host.playerId }],
      beta: [{ ...wizSlot, controller: guest.playerId }],
    });

    for (const room of [host, guest]) {
      const lock = must(state(room).entities[lockSlot.slotId]);
      expect(lock.classes[0]?.level).toBe(16);
      expect(lock.mysticArcanum).toEqual(lockDraft.mysticArcanum);
      expect(lock.resources.mysticArcanum6).toEqual({ current: 1, max: 1 });
      expect(lock.resources.mysticArcanum7).toEqual({ current: 1, max: 1 });
      expect(lock.resources.mysticArcanum8).toEqual({ current: 1, max: 1 });
      expect(lock.resources.spellSlot?.byLevel).toEqual([0, 0, 0, 0, 3]);
      const wiz = must(state(room).entities[wizSlot.slotId]);
      expect(wiz.classes[0]?.level).toBe(16);
      expect(wiz.resources.spellSlot?.byLevel).toEqual([4, 3, 3, 3, 2, 1, 1, 1]);
    }

    // Advance until Warlock's turn, then cast mysticArcanum[8] over the network.
    for (let i = 0; i < 6 && actor(host) !== lockSlot.slotId; i++) {
      if (state(host).pendingReaction) {
        await act(
          must(chooseAiReaction(state(host), session(host).content, session(host).map, { anyController: true })),
        );
      } else {
        await act({ t: 'endTurn', actor: actor(host) });
      }
    }
    expect(actor(host)).toBe(lockSlot.slotId);
    const spell8 = must(lockDraft.mysticArcanum?.[8]);
    const def8 = must(session(host).content.actions[spell8]);
    const wizEntity = must(state(host).entities[wizSlot.slotId]);
    const targets =
      def8.targeting.type === 'self'
        ? {}
        : def8.targeting.type === 'area' || def8.targeting.type === 'point'
          ? { point: { ...wizEntity.pos } }
          : { entities: [wizEntity.id] };

    await act({ t: 'useAction', actor: lockSlot.slotId, action: spell8, targets });
    while (state(host).pendingReaction) {
      await act(must(chooseAiReaction(state(host), session(host).content, session(host).map, { anyController: true })));
    }
    for (const room of [host, guest]) {
      const lock = must(state(room).entities[lockSlot.slotId]);
      expect(lock.resources.mysticArcanum8).toEqual({ current: 0, max: 1 });
      expect(lock.resources.spellSlot?.byLevel).toEqual([0, 0, 0, 0, 3]);
    }
    synced();

    // Reload both browsers and confirm L16 arcanum8 state survives identically.
    const expectedHash = stateHash(state(host));
    await close(host);
    await flush();
    const h2 = hostBrowser();
    await h2.connect('Alpha', invite);
    await flush(3500);
    await close(guest);
    await flush();
    const g2 = guestBrowser();
    await g2.connect('Beta', invite);
    await flush(3500);
    expect(stateHash(state(h2))).toBe(expectedHash);
    expect(stateHash(state(g2))).toBe(expectedHash);
    expect(state(g2).entities[lockSlot.slotId]?.resources.mysticArcanum8).toEqual({ current: 0, max: 1 });
    expect(state(g2).entities[lockSlot.slotId]?.mysticArcanum?.[8]).toBe(spell8);
  });

  it('syncs an L16 apex boss battle with legendaryActions and legendaryResistance via roomEngine and OnlineRoom', async () => {
    const engine = roomEngine('APEXL16ABC');
    const h = must(engine.join?.(engine.init(), 0, { name: 'Host' }));
    const g = must(engine.join?.(h, 1, { name: 'Guest' }));
    const ready = { ...g, lobby: { ...g.lobby, members: g.lobby.members.map((m) => ({ ...m, ready: true })) } };
    const cfg: BattleConfig = {
      ...ready.lobby.config,
      seed: 'wave2d-apex-room',
      alpha: [
        {
          ...makeCustomSlot(
            ready.lobby.config,
            'alpha',
            setLevel(content, createArchetypeDraft('classPaladin', content), 16),
          ),
          slotId: 'pal',
          controller: h.lobby.hostId,
        },
        {
          ...makeCustomSlot(
            ready.lobby.config,
            'alpha',
            setLevel(content, createArchetypeDraft('classWarlock', content), 16),
          ),
          slotId: 'lock',
          controller: h.lobby.hostId,
        },
      ],
      beta: [
        { ...makeTemplateSlot(ready.lobby.config, 'beta', 'dreadLichSovereign'), slotId: 'lich', controller: 'seat:1' },
      ],
    };
    const configured = engine.apply(ready, 0, { t: 'updateConfig', config: cfg });
    expect(configured && typeof configured !== 'string').toBe(true);
    if (!configured || typeof configured === 'string') return;
    const allReady = {
      ...configured,
      lobby: { ...configured.lobby, members: configured.lobby.members.map((m) => ({ ...m, ready: true })) },
    };
    const started = engine.apply(allReady, 0, { t: 'startMatch' });
    expect(started && typeof started !== 'string').toBe(true);
    if (!started || typeof started === 'string') return;
    const st = must(started.match).state;
    expect(st.entities.lock?.mysticArcanum?.[8]).toBeTruthy();
    expect(st.entities.lock?.resources.mysticArcanum8).toEqual({ current: 1, max: 1 });
    expect(st.entities.lich?.resources.legendaryActions).toEqual({ current: 3, max: 3 });
    expect(st.entities.lich?.resources.legendaryResistance).toEqual({ current: 3, max: 3 });
  });

  describe('L16 AI vs AI: all 20 presets and apex bosses', () => {
    const customSlot = (
      slotId: string,
      team: 'alpha' | 'beta',
      presetId: (typeof ALL_BATTLE_PRESETS)[number]['id'],
    ) => ({
      slotId,
      team,
      controller: 'ai' as const,
      source: { kind: 'custom' as const, draft: setLevel(content, createArchetypeDraft(presetId, content), 16) },
    });

    const skirmishes: { name: string; config: BattleConfig; maxSteps: number }[] = [
      {
        name: 'l16-core-vs-seraph-lich',
        maxSteps: 36,
        config: {
          arenaId: 'academyHall',
          mode: 'spectate',
          preset: 'twilight',
          seed: 'w2d-ai-1',
          alpha: [
            customSlot('a1', 'alpha', 'classWarlock'),
            customSlot('a2', 'alpha', 'classWizard'),
            customSlot('a3', 'alpha', 'classPaladin'),
            customSlot('a4', 'alpha', 'classFighter'),
          ],
          beta: [
            { slotId: 'b1', team: 'beta', controller: 'ai', source: { kind: 'template', templateId: 'solarSeraph' } },
            {
              slotId: 'b2',
              team: 'beta',
              controller: 'ai',
              source: { kind: 'template', templateId: 'dreadLichSovereign' },
            },
          ],
        },
      },
      {
        name: 'l16-casters-vs-balor-emperor',
        maxSteps: 36,
        config: {
          arenaId: 'academyHall',
          mode: 'spectate',
          preset: 'sakura',
          seed: 'w2d-ai-2',
          alpha: [
            customSlot('a1', 'alpha', 'classCleric'),
            customSlot('a2', 'alpha', 'classDruid'),
            customSlot('a3', 'alpha', 'classSorcerer'),
            customSlot('a4', 'alpha', 'classBarbarian'),
          ],
          beta: [
            {
              slotId: 'b1',
              team: 'beta',
              controller: 'ai',
              source: { kind: 'template', templateId: 'abyssalBalorOverlord' },
            },
            {
              slotId: 'b2',
              team: 'beta',
              controller: 'ai',
              source: { kind: 'template', templateId: 'imperialEclipseEmperor' },
            },
          ],
        },
      },
      {
        name: 'l16-presets-batch-1',
        maxSteps: 32,
        config: {
          arenaId: 'trialCourtyard',
          mode: 'spectate',
          preset: 'twilight',
          seed: 'w2d-ai-3',
          alpha: ALL_BATTLE_PRESETS.slice(0, 6).map((p, i) => customSlot(`a${i}`, 'alpha', p.id)),
          beta: ALL_BATTLE_PRESETS.slice(6, 12).map((p, i) => customSlot(`b${i}`, 'beta', p.id)),
        },
      },
      {
        name: 'l16-presets-batch-2',
        maxSteps: 32,
        config: {
          arenaId: 'trialCourtyard',
          mode: 'spectate',
          preset: 'sakura',
          seed: 'w2d-ai-4',
          alpha: ALL_BATTLE_PRESETS.slice(12, 16).map((p, i) => customSlot(`a${i}`, 'alpha', p.id)),
          beta: ALL_BATTLE_PRESETS.slice(16, 20).map((p, i) => customSlot(`b${i}`, 'beta', p.id)),
        },
      },
    ];

    const runSkirmish = (config: BattleConfig, maxSteps: number) => {
      const scenario = buildBattleScenario(config);
      let st = scenario.state;
      let turnsEnded = 0;
      let lastActor = '';
      let sameActorStreak = 0;
      for (let step = 0; step < maxSteps && st.combat; step++) {
        const currentActor = st.pendingReaction?.who ?? st.combat.turn.actorId;
        if (currentActor === lastActor) sameActorStreak++;
        else {
          lastActor = currentActor;
          sameActorStreak = 1;
        }
        expect(sameActorStreak, `${config.seed} stalled on ${currentActor}`).toBeLessThanOrEqual(12);

        const cmd = st.pendingReaction
          ? must(chooseAiReaction(st, scenario.content, scenario.map, { anyController: true }))
          : chooseAiCommand(st, st.combat.turn.actorId, scenario.content, scenario.map);
        const res = applySessionCommand(st, cmd, scenario.content, scenario.map);
        expect(
          res.ok,
          `${config.seed} step ${step} rejected ${JSON.stringify(cmd)}: ${res.ok ? '' : JSON.stringify(res.reasons)}`,
        ).toBe(true);
        if (!res.ok) break;
        if (res.events.some((e) => e.t === 'turnEnded')) turnsEnded++;
        st = res.state;
        for (const e of Object.values(st.entities)) {
          expect(Number.isFinite(e.hp.current) && Number.isFinite(e.hp.max), `${config.seed} NaN HP on ${e.id}`).toBe(
            true,
          );
          expect(
            Number.isFinite(e.pos.x) && Number.isFinite(e.pos.y) && Number.isFinite(e.pos.z),
            `${config.seed} NaN pos on ${e.id}`,
          ).toBe(true);
        }
      }
      expect(cleanState(st), `${config.seed} produced invalid GameState`).not.toBeNull();
      expect(turnsEnded > 0 || !st.combat, `${config.seed} made no turn progress`).toBe(true);
      return stateHash(st);
    };

    it.each(skirmishes)(
      '$name makes progress without rejected commands',
      ({ config, maxSteps }) => {
        runSkirmish(config, maxSteps);
      },
      30000,
    );

    it('replays the same command sequence deterministically', () => {
      const first = must(skirmishes[0]);
      const h1 = runSkirmish(first.config, 12);
      const h2 = runSkirmish(first.config, 12);
      expect(h2).toBe(h1);
    }, 30000);
  });

  it('spawns Wave 2D apex bosses and huge bosses on every arena without noWalkableSpawn', () => {
    const arenas = Object.keys(content.maps);
    const bosses = [
      'solarSeraph',
      'dreadLichSovereign',
      'abyssalBalorOverlord',
      'imperialEclipseEmperor',
      'stormTempestGiant',
    ];
    const failures: string[] = [];
    for (const arenaId of arenas) {
      for (const templateId of bosses) {
        try {
          buildBattleScenario({
            arenaId,
            mode: 'spectate',
            preset: 'twilight',
            seed: `spawn-${arenaId}-${templateId}`,
            alpha: [
              {
                slotId: 'hero',
                team: 'alpha',
                controller: 'ai',
                source: { kind: 'custom', draft: setLevel(content, createArchetypeDraft('classFighter', content), 16) },
              },
            ],
            beta: [{ slotId: 'boss', team: 'beta', controller: 'ai', source: { kind: 'template', templateId } }],
          });
        } catch (err) {
          failures.push(`${arenaId} + ${templateId}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
    expect(failures, failures.join('\n')).toEqual([]);
  });
});
