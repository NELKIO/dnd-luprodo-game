/**
 * Локализация MockSession: каждый ключ, который выдают ViewModels, контент и движок, есть в ru и en;
 * разметка `[[kind:id]]` в строках ссылается на существующие записи.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { trialCourtyard } from '@luprodo/content/packs/campaign-stage0/maps/trialCourtyard';
import { describe, expect, it } from 'vitest';
import { createMockContent } from '../src/mock/content';
import { createMockSession } from '../src/mock/mockSession';
import { parseRichText, refName } from '../src/richText';
import { CHECKPOINT_IDS, type GameSession, type TooltipRef } from '../src/types';

const content = createMockContent();
const { ru, en } = content.loc;

function collect(v: unknown, out: Set<string>): void {
  if (Array.isArray(v)) for (const x of v) collect(x, out);
  else if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (typeof o.key === 'string' && Object.keys(o).every((k) => k === 'key' || k === 'params' || k === 'rich'))
      out.add(o.key);
    // Подписи слагаемых бросков (`RollMod.label`) — ключи из rules.
    if (Array.isArray(o.mods))
      for (const m of o.mods as { label?: unknown }[]) if (typeof m.label === 'string') out.add(m.label);
    if (Array.isArray(o.reasons))
      for (const r of o.reasons as { code?: unknown }[])
        if (typeof r.code === 'string') out.add(`rules.reason.${r.code}`);
    for (const x of Object.values(o)) collect(x, out);
  }
}

/** Все тексты, которые сессия может показать в этой точке (окна, тултипы по ссылкам, превью наведения). */
function exercise(s: GameSession, out: Set<string>): void {
  const st = s.getState();
  const ids = Object.keys(st.entities);
  const refs: TooltipRef[] = [];
  const push = (r: TooltipRef) => refs.push(r);
  collect(s.vm.party(), out);
  collect(s.vm.initiative(), out);
  collect(s.vm.combatLog(), out);
  collect(s.vm.dialogue(), out);
  collect(s.vm.pendingRoll(), out);
  collect(s.vm.endScreen(), out);
  for (const id of ids) {
    collect(s.vm.portrait(id), out);
    push({ kind: 'entity', id });
  }
  for (const id of st.party.members) {
    const bar = s.vm.hotbar(id);
    collect(bar, out);
    for (const slot of bar.tabs.flatMap((t) => t.slots)) push(slot.tooltip);
    const res = s.vm.resources(id);
    collect(res, out);
    for (const p of res.pools) push(p.tooltip);
    const sheet = s.vm.characterSheet(id);
    collect(sheet, out);
    for (const x of [
      ...(sheet?.features ?? []),
      ...(sheet?.reactions ?? []),
      ...(sheet?.masteries ?? []),
      ...(sheet?.statuses ?? []),
    ])
      push(x.tooltip);
    const inv = s.vm.inventory(id, { prop: 'chest_trial' });
    collect(inv, out);
    for (const it of [
      ...(inv?.bag ?? []),
      ...(inv?.container?.items ?? []),
      ...(inv?.equipment.flatMap((e) => (e.item ? [e.item] : [])) ?? []),
    ])
      push(it.tooltip);
  }
  for (const p of trialCourtyard.props) push({ kind: 'prop', id: p.id });
  for (const id of Object.keys(content.statuses)) push({ kind: 'status', id });
  for (const id of Object.keys(content.items)) push({ kind: 'itemDef', id });
  const seen = new Set<string>();
  while (refs.length > 0) {
    const ref = refs.shift() as TooltipRef;
    const k = JSON.stringify(ref);
    if (seen.has(k)) continue;
    seen.add(k);
    const tip = s.vm.tooltip(ref);
    expect(tip, k).not.toBeNull();
    collect(tip, out);
    for (const r of tip?.keywords ?? []) refs.push(r);
  }
  // Наведение: по всем существам и объектам, по точкам; таргетинг каждым действием активного персонажа.
  const picks = [
    ...ids.map((entity) => ({ entity })),
    ...trialCourtyard.props.map((p) => ({ prop: p.id })),
    { point: { x: 16.25, y: 0, z: 20.25 } },
    { point: { x: 4.25, y: 3, z: 30.25 } },
  ];
  const hover = () => {
    for (const pick of picks) {
      s.input.pointerMove(pick);
      collect(s.vm.hoverInfo(), out);
    }
  };
  hover();
  const actor = s.input.actor;
  if (actor) {
    for (const slot of s.vm.hotbar(actor).tabs.flatMap((t) => t.slots)) {
      s.input.beginAction(slot.choice, actor);
      if (s.input.mode.kind === 'targeting') hover();
      s.input.cancel();
    }
  }
}

describe('локализация MockSession', () => {
  it('ru и en содержат одинаковые ключи', () => {
    expect(Object.keys(ru).sort()).toEqual(Object.keys(en).sort());
  });

  it('все ключи из контента, ViewModels и превью есть в обоих языках', () => {
    const keys = new Set<string>();
    for (const group of [
      content.actions,
      content.statuses,
      content.features,
      content.reactions,
      content.resources,
      content.classes,
      content.subclasses,
      content.items,
      content.creatures,
    ]) {
      for (const rec of Object.values(group) as { name: string; description?: string }[]) {
        keys.add(rec.name);
        if (rec.description) keys.add(rec.description);
      }
    }
    keys.add(trialCourtyard.name);
    for (const d of Object.values(content.dialogues)) {
      for (const n of Object.values(d.nodes)) {
        if (n.kind === 'line') keys.add(n.text);
        if (n.kind === 'choice') for (const o of n.options) keys.add(o.text);
      }
    }
    // Коды отказов движка MockSession.
    const engine = readFileSync(join(import.meta.dirname, '../src/mock/engine.ts'), 'utf8');
    for (const m of engine.matchAll(/reject\('([A-Za-z]+)'/g)) keys.add(`rules.reason.${m[1]}`);
    for (const m of engine.matchAll(/code: '([A-Za-z]+)'/g)) keys.add(`rules.reason.${m[1]}`);
    for (const cp of CHECKPOINT_IDS) exercise(createMockSession(cp), keys);
    const missing = [...keys].filter((k) => !(k in ru) || !(k in en)).sort();
    expect(missing).toEqual([]);
  });

  it('разметка [[kind:id]] ссылается на существующие записи и глоссарий', () => {
    const bad: string[] = [];
    for (const [lang, table] of [
      ['ru', ru],
      ['en', en],
    ] as const) {
      for (const [key, text] of Object.entries(table)) {
        for (const node of parseRichText(text, content)) {
          if (node.t !== 'link') continue;
          const title = refName(node.ref, content);
          const name = 'key' in title ? title.key : '';
          if (name.startsWith('content.unknown') || !(name in table))
            bad.push(`${lang}:${key} → ${JSON.stringify(node.ref)}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
});
