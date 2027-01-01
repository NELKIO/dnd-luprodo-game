import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appT } from '../content';
import { DmDesk } from './DmDesk';
import { Projection } from './DmProjector';
import { hostDesk, sendSheetRoll, watchDesks, watchProjector } from './dmChannel';
import {
  buildPublicFrame,
  MAX_PARTICIPANTS,
  moveTied,
  newDesk,
  type PublicFrame,
  participant,
  publicRoll,
  revealRoll,
  sortInitiative,
  stepTurn,
  vitality,
  withParticipants,
} from './dmTypes';

const secret = 'TEST_SECRET';
const roll = { caption: 'attack' as const, kept: 18, total: 25, label: secret };
function fixture() {
  const a = { ...participant(secret, 617, 339, 'dread-lich'), initiative: 5, hp: 188, note: secret };
  const hidden = { ...participant('invisible', 44, 18, 'wolf'), hidden: true, alias: secret, revealed: true };
  const b = { ...participant('Ollen'), initiative: 5 };
  const desk = withParticipants({ ...newDesk(), curtain: false }, [a, hidden, b]);
  return { a, hidden, b, desk };
}
const markup = (frame: PublicFrame | null) => renderToStaticMarkup(createElement(Projection, { frame, t: appT('ru') }));

it('keeps ordinary participants but excludes summons, expedition snapshots and polymorph forms from recruitment', () => {
  vi.stubGlobal('window', { location: { href: 'https://example.test/' } });
  try {
    const desk = renderToStaticMarkup(createElement(DmDesk, { lang: 'ru' }));
    const bestiary = desk.match(/<optgroup label="Бестиарий">(.*?)<\/optgroup>/s)?.[1];
    expect(bestiary).toContain('value="wolf"');
    expect(bestiary).toContain('value="kairen"');
    expect(bestiary).not.toMatch(/value="(?:echo|poly|spiritualWeaponToken|draconicSpirit|pactFamiliar)/);
  } finally {
    vi.unstubAllGlobals();
  }
});

describe('public projection', () => {
  it('only serializes permitted fields, never a hidden row, private portrait or secret, including DOM attributes', () => {
    const { desk, hidden, a, b } = fixture();
    a.visibleBadges.push('poisoned');
    const frame = buildPublicFrame(desk);
    expect(frame).toEqual({
      revision: 0,
      round: 1,
      activePublicId: a.publicId,
      curtain: false,
      rows: [
        { publicId: a.publicId, alias: 'Незнакомец 1', vitality: 'bloodied', visibleBadges: ['poisoned'] },
        { publicId: b.publicId, alias: 'Незнакомец 2', vitality: 'healthy', visibleBadges: [] },
      ],
    });
    a.visibleBadges.push('blinded');
    expect(frame.rows[0]?.visibleBadges).toEqual(['poisoned']);
    for (const s of [JSON.stringify(frame), markup(frame)]) {
      for (const value of [secret, hidden.publicId, 'invisible', 'wolf', 'dread-lich', 'Ollen'])
        expect(s).not.toContain(value);
    }
    expect(buildPublicFrame({ ...desk, active: hidden.publicId })).not.toHaveProperty('activePublicId');
  });
  it('reveals only the selected identity and can mask it again', () => {
    const { desk, b } = fixture();
    b.alias = 'Pilgrim';
    b.portrait = 'bandit';
    expect(buildPublicFrame(desk).rows[1]?.alias).toBe('Pilgrim');
    b.revealed = true;
    const frame = buildPublicFrame(desk);
    expect(frame.rows[1]).toMatchObject({ alias: 'Ollen', portrait: 'bandit' });
    expect(markup(frame)).toContain('Ollen');
    expect(JSON.stringify(frame)).not.toContain(secret);
    b.revealed = false;
    expect(markup(buildPublicFrame(desk))).not.toContain('Ollen');
  });
  it('replays the exact kept d20 and total without serializing the original label or history', () => {
    const first = revealRoll(fixture().desk, roll);
    const second = revealRoll(first, first.history[0] ?? roll);
    for (const d of [first, second]) {
      const frame = buildPublicFrame(d);
      expect(frame.revealedRoll).toEqual({ caption: 'attack', kept: 18, total: 25 });
      expect(frame).not.toHaveProperty('history');
      expect(JSON.stringify(frame)).not.toContain(secret);
      expect(markup(frame)).toContain('Атака: d20 [18] + 7 =');
    }
    for (const invalid of [{ caption: secret }, { kept: 0 }, { kept: 21 }, { total: 3.5 }])
      expect(publicRoll({ ...roll, ...invalid })).toBeNull();
  });
  it('omits a zero d20 modifier but still shows a penalty', () => {
    const project = (total: number) => markup(buildPublicFrame(revealRoll(fixture().desk, { ...roll, total })));
    expect(project(18)).toContain('d20 [18] = <b>18</b>');
    expect(project(16)).toContain('d20 [18] − 2 = <b>16</b>');
  });
  it('covers both the wire and the player display when disconnected or curtained', () => {
    const frame = buildPublicFrame(revealRoll({ ...fixture().desk, curtain: true }, roll));
    expect(frame).toEqual({ revision: 0, round: 1, curtain: true, rows: [] });
    expect(markup(frame)).toBe(markup(null));
    expect(markup(frame)).toContain('Мастер готовит сцену');
  });
  it.each([
    [100, 'healthy'],
    [99, 'wounded'],
    [51, 'wounded'],
    [50, 'bloodied'],
    [26, 'bloodied'],
    [25, 'critical'],
    [1, 'critical'],
    [0, 'down'],
  ] as const)('maps %i HP to %s', (hp, label) => {
    expect(vitality(hp, 100)).toBe(label);
  });
});

describe('turn order', () => {
  it('skips hidden slots in both directions across two complete rounds', () => {
    const { desk, a, b } = fixture();
    expect(stepTurn(desk, -1)).toBe(desk);
    let state = desk;
    for (let round = 1; round <= 2; round++) {
      state = stepTurn(state, 1);
      expect(state).toMatchObject({ active: b.publicId, round });
      state = stepTurn(state, 1);
      expect(state).toMatchObject({ active: a.publicId, round: round + 1 });
    }
    expect(stepTurn(state, -1)).toMatchObject({ active: b.publicId, round: 2 });
    expect(withParticipants(desk, [{ ...a, hidden: true }, b]).active).toBe(b.publicId);
    const empty = withParticipants(desk, []);
    expect(stepTurn(empty, 1)).toBe(empty);
  });
  it('sorts stably, permits tied swaps without moving the active identity and enforces the limit', () => {
    const { desk, a, b, hidden } = fixture();
    const sorted = sortInitiative(desk);
    expect(sorted.participants).toEqual([a, b, hidden]);
    expect(moveTied(sorted, 1, 1)).toBe(sorted);
    const swapped = moveTied(sorted, 0, 1);
    expect(swapped.active).toBe(a.publicId);
    expect(sortInitiative(swapped).active).toBe(b.publicId);
    const full = withParticipants(
      desk,
      Array.from({ length: MAX_PARTICIPANTS }, () => participant('x')),
    );
    expect(full.participants).toHaveLength(12);
    expect(new Set(full.participants.map((p) => p.publicId)).size).toBe(12);
    expect(withParticipants(full, [...full.participants, b])).toBe(full);
  });
});

describe('window transport', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  function storageTransport() {
    vi.useFakeTimers();
    const events = new EventTarget();
    const messages: string[] = [];
    const removeItem = vi.fn();
    vi.stubGlobal('BroadcastChannel', undefined);
    vi.stubGlobal('document', new EventTarget());
    vi.stubGlobal(
      'window',
      Object.assign(events, {
        setInterval,
        clearInterval,
        localStorage: {
          setItem(key: string, newValue: string) {
            messages.push(newValue);
            events.dispatchEvent(Object.assign(new Event('storage'), { key, newValue }));
          },
          removeItem,
        },
      }),
    );
    return { messages, removeItem };
  }
  it('uses only ephemeral sanitized storage events, discovers desks and covers immediately on host close', () => {
    const { messages, removeItem } = storageTransport();
    const receive = vi.fn();
    const render = vi.fn();
    const found = vi.fn();
    const { desk } = fixture();
    const host = hostDesk('one', desk, receive);
    const stop = watchProjector('one', render);
    const stopDiscovery = watchDesks(found);
    expect(found).toHaveBeenLastCalledWith(['one']);
    expect(render).toHaveBeenLastCalledWith(buildPublicFrame(desk));
    sendSheetRoll('other', roll);
    expect(receive).not.toHaveBeenCalled();
    sendSheetRoll('one', roll);
    expect(receive).toHaveBeenCalledWith(publicRoll(roll));
    host.update({ ...desk, revision: 2 });
    host.update({ ...desk, revision: 1 });
    expect(render).toHaveBeenLastCalledWith(expect.objectContaining({ revision: 2 }));
    host.close();
    expect(render).toHaveBeenLastCalledWith(null);
    expect(found).toHaveBeenLastCalledWith([]);
    expect(messages.join('')).not.toContain(secret);
    expect(removeItem).toHaveBeenCalledTimes(messages.length);
    stop();
    stopDiscovery();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('marks a desk synced only on accepted frames and drops the indicator after the last viewer leaves', () => {
    storageTransport();
    const sync = vi.fn();
    const language = vi.fn();
    const host = hostDesk('table', newDesk('ru'), vi.fn(), sync);
    const stopOther = watchProjector('another', vi.fn());
    expect(sync).not.toHaveBeenCalled();
    const stop = watchProjector('table', vi.fn(), language);
    expect(sync).toHaveBeenLastCalledWith(true);
    expect(language).toHaveBeenLastCalledWith('ru');
    const stopSecond = watchProjector('table', vi.fn());
    host.update({ ...newDesk('en'), revision: 1 });
    expect(language).toHaveBeenLastCalledWith('en');
    stop();
    vi.advanceTimersByTime(7500);
    expect(sync.mock.calls).toEqual([[true]]);
    stopSecond();
    vi.advanceTimersByTime(6000);
    expect(sync.mock.calls).toEqual([[true], [false]]);
    stopOther();
    host.close();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('requires a fresh handshake on startup and after heartbeat timeout', () => {
    vi.useFakeTimers();
    vi.stubGlobal('document', new EventTarget());
    vi.stubGlobal('window', Object.assign(new EventTarget(), { setInterval, clearInterval }));
    const send = vi.fn();
    let deliver = (_data: unknown) => {};
    vi.stubGlobal(
      'BroadcastChannel',
      class {
        postMessage = send;
        close() {}
        set onmessage(handler: (event: { data: unknown }) => void) {
          deliver = (data) => handler({ data });
        }
      },
    );
    const render = vi.fn();
    const stop = watchProjector('test', render);
    const frame = buildPublicFrame(fixture().desk);
    const response = { type: 'frame', frame, at: Date.now(), nonce: send.mock.calls[0]?.[0].nonce };
    deliver({ ...response, nonce: 'unrelated' });
    expect(render).not.toHaveBeenCalled();
    deliver(response);
    expect(render).toHaveBeenLastCalledWith(frame);
    vi.advanceTimersByTime(6000);
    expect(render).toHaveBeenLastCalledWith(null);
    deliver({ ...response, at: Date.now() });
    expect(render).toHaveBeenLastCalledWith(null);
    deliver({ ...response, at: Date.now(), nonce: send.mock.lastCall?.[0].nonce });
    expect(render).toHaveBeenLastCalledWith(frame);
    stop();
  });
});
