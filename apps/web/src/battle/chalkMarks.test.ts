import { buildBattleScenario } from '@luprodo/game';
import { describe, expect, it } from 'vitest';
import { ChalkBoard, type ChalkPacket, parseChalkPacket } from './chalkMarks';
import { type OnlineRoomDoc, roomEngine, validateChalk } from './hostlessEngine';

const source = { kind: 'template', templateId: 'scout' } as const;
const config = {
  arenaId: 'astralBridge',
  seed: 'chalk',
  preset: 'twilight' as const,
  mode: 'coop' as const,
  alpha: [{ team: 'alpha' as const, slotId: 'a', source, controller: 'seat:0' }],
  beta: [{ team: 'beta' as const, slotId: 'b', source, controller: 'ai' }],
};
const { state, map } = buildBattleScenario(config);
const doc: OnlineRoomDoc = {
  matchId: 2,
  offline: [],
  match: { state, step: 4, lastBatch: [] },
  lobby: {
    roomId: 'bridge',
    hostId: 'seat:0',
    status: 'playing',
    members: [{ name: 'Яс', ready: true, team: 'alpha', playerId: 'seat:0' }],
    config,
  },
};
const packet: ChalkPacket = { t: 'chalkMark', round: 1, matchId: 2, id: 'mark', kind: 'move', to: { x: 22, z: 17 } };

describe('chalk channel', () => {
  it('authenticates using the seat and reconstructs geometry only; never journals it', () => {
    const forged = {
      ...packet,
      to: { ...packet.to, y: 100, entityId: 'hidden' },
      seat: 1,
      author: 'attacker',
      text: 'free text',
      entityId: 'enemy',
    };
    expect(validateChalk(doc, 0, forged, map)).toEqual({ packet, player: doc.lobby.members[0] });
    expect(validateChalk(doc, 1, forged, map)).toBeUndefined();
    expect(validateChalk({ ...doc, offline: ['seat:0'] }, 0, packet, map)).toBeUndefined();
    expect(
      validateChalk({ ...doc, lobby: { ...doc.lobby, config: { ...config, mode: 'pvp' } } }, 0, packet, map),
    ).toBeUndefined();
    expect(roomEngine('bridge').validateAction?.(packet)).toBe(false);
  });
  it('rejects stale match and round, invalid geometry, kinds, and oversized ids', () => {
    for (const delta of [
      { matchId: 1 },
      { round: 0 },
      { from: { x: 0, z: 34 } },
      { to: { x: 44, z: 0 } },
      { to: { x: NaN, z: 1 } },
      { from: { x: Infinity, z: 0 } },
      { to: null },
      { kind: 'chat' },
      { id: 'a'.repeat(65) },
      { ackOf: 'foreign' },
    ])
      expect(parseChalkPacket({ ...packet, ...delta }, 2, 1, map)).toBeUndefined();
  });
  it('keeps only two per author, ignores duplicates after eviction and expires at exactly eight seconds', () => {
    const board = new ChalkBoard();
    board.reset(2, 1);
    const write = (id: string, now: number, author = 'a') => board.accept({ ...packet, id }, author, 'Элла', map, now);
    write('one', 0);
    write('two', 20);
    write('other', 25, 'b');
    write('three', 30);
    expect(write('one', 40)).toBeUndefined();
    expect(board.marks.map((m) => m.id)).toEqual(['two', 'other', 'three']);
    expect(board.marks[0]?.authorInitial).toBe('Э');
    expect(board.prune(8019)).toBe(false);
    expect(board.prune(8020)).toBe(true);
    expect(board.marks.map((m) => m.id)).toEqual(['other', 'three']);
    board.prune(8021, ['b']);
    expect(board.marks.map((m) => m.id)).toEqual(['three']);
    board.prune(8030);
    expect(board.marks).toEqual([]);
    expect(write('three', 9000)).toBeUndefined();
  });
  it('limits request bursts, and changes of round, match, or seat lifetime clear the board', () => {
    const board = new ChalkBoard();
    board.reset(2, 1);
    for (let i = 0; i < 5; i++) expect(board.accept({ ...packet, id: `m${i}` }, 'a', 'Ada', map, i)).toBeDefined();
    expect(board.accept(packet, 'a', 'Ada', map, 9)).toBeUndefined();
    board.reset(2, 2);
    expect(board.marks).toEqual([]);
    expect(board.accept(packet, 'a', 'Ada', map, 11)).toBeUndefined();
    board.accept({ ...packet, round: 2 }, 'a', 'Ada', map, 15);
    expect(board.marks).toHaveLength(1);
    board.reset(3, 1);
    expect(board.marks).toEqual([]);
    board.accept({ ...packet, matchId: 3 }, 'a', 'Ada', map, 20);
    board.reset();
    expect(board.marks).toEqual([]);
  });
});
