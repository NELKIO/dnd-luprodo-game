/**
 * Тесты контрольных точек (`buildCheckpoint`) и полной локализации (RU/EN) живой сессии `createSession`:
 * - все 7 точек для сидов `'42'` и `'7'`;
 * - инварианты `expectCheckpoint`, `aoe` (>= 2 врагов в конусе `burningHands`), валидность `script`;
 * - детерминизм по сиду и учёт `houseRules`;
 * - отсутствие пропущенных ключей локализации во всех ViewModels, тултипах и превью на обоих языках.
 */
import { loadBundle, STAGE0_PACKS } from '@luprodo/content';
import { compileMap } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { buildCheckpoint } from '../src/scenario/checkpoints';
import { createSession } from '../src/session';
import { CHECKPOINT_IDS, type GameSession, type TooltipRef } from '../src/types';

function must<T>(x: T | undefined | null, msg = 'expected defined'): T {
  if (x === undefined || x === null) throw new Error(msg);
  return x;
}

const content = loadBundle(STAGE0_PACKS);
const scenario = must(content.scenarios['stage0-trial']);
const map = compileMap(must(content.maps[scenario.mapId]));

function collectKeys(v: unknown, out: Set<string>): void {
  if (Array.isArray(v)) {
    for (const x of v) collectKeys(x, out);
  } else if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (typeof o.key === 'string' && Object.keys(o).every((k) => k === 'key' || k === 'params' || k === 'rich')) {
      out.add(o.key);
    }
    if (Array.isArray(o.mods)) {
      for (const m of o.mods as { label?: unknown }[]) if (typeof m.label === 'string') out.add(m.label);
    }
    if (Array.isArray(o.reasons)) {
      for (const r of o.reasons as { code?: unknown }[]) {
        if (typeof r.code === 'string') out.add(`rules.reason.${r.code}`);
      }
    }
    for (const x of Object.values(o)) collectKeys(x, out);
  }
}

function exerciseLiveSession(s: GameSession, out: Set<string>): void {
  const st = s.getState();
  const ids = Object.keys(st.entities);
  const refs: TooltipRef[] = [];
  const push = (r: TooltipRef) => refs.push(r);

  collectKeys(s.vm.party(), out);
  collectKeys(s.vm.initiative(), out);
  collectKeys(s.vm.combatLog(), out);
  collectKeys(s.vm.dialogue(), out);
  collectKeys(s.vm.pendingRoll(), out);
  collectKeys(s.vm.endScreen(), out);

  for (const id of ids) {
    collectKeys(s.vm.portrait(id), out);
    push({ kind: 'entity', id });
  }
  for (const id of st.party.members) {
    const bar = s.vm.hotbar(id);
    collectKeys(bar, out);
    for (const slot of bar.tabs.flatMap((t) => t.slots)) push(slot.tooltip);
    const res = s.vm.resources(id);
    collectKeys(res, out);
    for (const p of res.pools) push(p.tooltip);
    const sheet = s.vm.characterSheet(id);
    collectKeys(sheet, out);
    for (const x of [
      ...(sheet?.features ?? []),
      ...(sheet?.reactions ?? []),
      ...(sheet?.masteries ?? []),
      ...(sheet?.statuses ?? []),
    ]) {
      push(x.tooltip);
    }
    const inv = s.vm.inventory(id, { prop: 'chest_trial' });
    collectKeys(inv, out);
    for (const item of [
      ...(inv?.bag ?? []),
      ...(inv?.container?.items ?? []),
      ...(inv?.equipment.flatMap((e) => (e.item ? [e.item] : [])) ?? []),
    ]) {
      push(item.tooltip);
    }
  }
  for (const p of s.map.def.props) push({ kind: 'prop', id: p.id });

  const seen = new Set<string>();
  while (refs.length > 0) {
    const ref = refs.shift() as TooltipRef;
    const k = JSON.stringify(ref);
    if (seen.has(k)) continue;
    seen.add(k);
    const tip = s.vm.tooltip(ref);
    if (!tip) continue;
    collectKeys(tip, out);
    for (const r of tip.keywords) refs.push(r);
  }

  const picks = [
    ...ids.map((entity) => ({ entity })),
    ...s.map.def.props.map((p) => ({ prop: p.id })),
    { point: { x: 16.25, y: 0, z: 20.25 } },
    { point: { x: 16.25, y: 3, z: 28.75 } },
  ];
  for (const pick of picks) {
    s.input.pointerMove(pick);
    collectKeys(s.vm.hoverInfo(), out);
  }
}

describe('deterministic checkpoints (stage0-trial)', () => {
  for (const seed of ['42', '7']) {
    it(`все 7 контрольных точек удовлетворяют инвариантам для seed='${seed}'`, () => {
      const s = createSession({ checkpoint: 'start', seed, autoAi: false });
      try {
        // 1. start
        expect(s.getState().mode).toBe('exploration');
        expect(s.debug.checkpoint).toBe('start');

        // 2. dialogue
        s.debug.jump('dialogue');
        expect(s.getState().mode).toBe('dialogue');
        const dlg = must(s.vm.dialogue());
        expect(dlg.dialogueId).toBe('deserter_leader');
        expect(dlg.options.length).toBeGreaterThanOrEqual(4);

        // 3. roll
        s.debug.jump('roll');
        expect(s.getState().mode).toBe('dialogue');
        expect(s.vm.pendingRoll()).not.toBeNull();

        // 4. combat
        s.debug.jump('combat');
        expect(s.getState().mode).toBe('combat');
        const activeId = must(s.getState().combat).turn.actorId;
        expect(s.getState().entities[activeId]?.controller).not.toBe('ai');
        expect(s.vm.combatLog().length).toBeGreaterThan(0);
        const combatScript = s.script('combat') ?? [];
        expect(combatScript.length).toBeGreaterThanOrEqual(2);
        for (const step of combatScript.slice(0, 2)) {
          const r = s.send(step.cmd);
          expect(r.ok).toBe(true);
        }

        // 5. aoe
        s.debug.jump('aoe');
        expect(s.getState().mode).toBe('combat');
        expect(s.input.mode.kind).toBe('targeting');
        if (s.input.mode.kind === 'targeting') {
          expect(s.input.mode.choice.action).toBe('burningHands');
        }
        expect(s.input.overlay.aoe?.valid).toBe(true);
        const hostilesInCone = (s.input.overlay.aoe?.affected ?? []).filter(
          (id) => s.getState().entities[id]?.faction === 'hostile',
        );
        expect(hostilesInCone.length).toBeGreaterThanOrEqual(2);

        // 6. inventory
        s.debug.jump('inventory');
        expect(s.getState().mode).toBe('exploration');
        expect(s.debug.ui()?.inventory?.container).toEqual({ prop: 'chest_trial' });
        const inv = s.vm.inventory(s.getState().party.leader, { prop: 'chest_trial' });
        expect(inv?.container?.locked).toBe(false);
        expect(inv?.container?.items.length ?? 0).toBeGreaterThan(0);

        // 7. end
        s.debug.jump('end');
        expect(s.getState().mode).toBe('ended');
        expect(s.debug.ui()?.endScreen).toBe(true);
        expect(s.vm.endScreen()).not.toBeNull();
      } finally {
        s.dispose();
      }
    });
  }

  it('buildCheckpoint детерминирован по сиду и уважает houseRules', () => {
    const a = buildCheckpoint('combat', { seed: '42', content, map });
    const b = buildCheckpoint('combat', { seed: '42', content, map });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));

    const custom = buildCheckpoint('start', {
      seed: '42',
      content,
      map,
      houseRules: { highGroundAdvantage: false },
    });
    expect(custom.state.houseRules.highGroundAdvantage).toBe(false);
  });

  it('все ключи UiText из живой createSession на всех 7 точках присутствуют в RU и EN', () => {
    const keys = new Set<string>();
    const s = createSession({ checkpoint: 'start', seed: '42', autoAi: false });
    try {
      for (const cp of CHECKPOINT_IDS) {
        s.debug.jump(cp);
        exerciseLiveSession(s, keys);
      }
    } finally {
      s.dispose();
    }
    const missingRu = [...keys].filter((k) => !(k in s.content.loc.ru)).sort();
    const missingEn = [...keys].filter((k) => !(k in s.content.loc.en)).sort();
    expect(missingRu).toEqual([]);
    expect(missingEn).toEqual([]);
  });
});
