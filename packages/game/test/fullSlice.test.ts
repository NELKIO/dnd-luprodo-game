/**
 * Полный детерминированный проход среза этапа 0 от `start` до `sceneEnded`:
 * start → диалог с главарём → проверка → бой (автопилот отряда vs ИИ врагов) →
 * победа → открытие и лут сундука → экипировка предмета → `sceneEnded` за <= 400 команд
 * для сидов `'42'` и `'7'`, плюс побайтовая детерминированность JSON.
 */
import type { Command, Draft, GameEvent, GameState } from '@luprodo/rules';
import { applyStoryEffects, BASE_REACH, flatDistance, footprintRadius, mapView } from '@luprodo/rules';
import { describe, expect, it } from 'vitest';
import { chooseAiCommand, chooseAiReaction } from '../src/ai/brain';
import { approachPoint } from '../src/rulesAdapter';
import { createSession } from '../src/session';

function must<T>(x: T | undefined | null, msg = 'expected defined'): T {
  if (x === undefined || x === null) throw new Error(msg);
  return x;
}

interface PlaythroughResult {
  commands: number;
  checkSucceeded: boolean;
  finalState: GameState;
  events: GameEvent[];
  outcome: string | undefined;
}

function runFullSlice(seed: string): PlaythroughResult {
  const s = createSession({ checkpoint: 'start', seed, autoAi: false });
  let commands = 0;

  const exec = (cmd: Command) => {
    commands++;
    const r = s.send(cmd);
    if (!r.ok) {
      throw new Error(`seed=${seed} cmd#${commands} ${cmd.t} failed: ${JSON.stringify(r.reasons)}`);
    }
    return r;
  };

  const resolveReactions = () => {
    let guard = 0;
    while (s.getState().pendingReaction && guard++ < 16) {
      const cmd = chooseAiReaction(s.getState(), s.content, s.map, { anyController: true });
      if (!cmd) break;
      exec(cmd);
    }
  };

  try {
    const leader = s.getState().party.leader;

    // 1. Подойти к зоне арки и запустить диалог с главарём.
    exec({ t: 'moveTo', actor: leader, dest: { x: 16.25, y: 0, z: 15.25 }, group: true });
    exec({ t: 'triggerZone', zoneId: 'leaderConfrontation', actor: leader });
    while (s.getState().mode === 'dialogue') {
      const st = s.getState();
      const dlg = st.dialogue ? s.content.dialogues[st.dialogue.dialogueId] : undefined;
      const node = st.dialogue && dlg ? dlg.nodes[st.dialogue.nodeId] : undefined;
      if (!node || node.kind === 'choice') break;
      exec({ t: 'dialogueContinue' });
    }

    // 2. Выбираем проверку диалога и доводим диалог до старта боя.
    const stDlg = s.getState();
    const dlgState = must(stDlg.dialogue);
    const dlgDef = must(s.content.dialogues[dlgState.dialogueId]);
    const choiceNode = must(dlgDef.nodes[dlgState.nodeId]);
    expect(choiceNode.kind).toBe('choice');
    if (choiceNode.kind !== 'choice') throw new Error('expected choice node');
    const checkOpt = must(
      choiceNode.options.find((o) => dlgDef.nodes[o.next]?.kind === 'check') ?? choiceNode.options[0],
    );
    exec({ t: 'dialogueChoose', optionId: checkOpt.id });
    const roll = must(s.vm.pendingRoll());
    const checkSucceeded = roll.success;

    while (s.getState().mode === 'dialogue') {
      exec({ t: 'dialogueContinue' });
    }
    expect(s.getState().mode).toBe('combat');

    // 3. Бой: обе стороны играют через `chooseAiCommand` / `chooseAiReaction`.
    while (s.getState().mode === 'combat' && commands < 360) {
      resolveReactions();
      const st = s.getState();
      if (st.mode !== 'combat' || !st.combat) break;
      const actorId = st.combat.turn.actorId;
      const cmd = chooseAiCommand(st, actorId, s.content, s.map);
      exec(cmd);
    }
    resolveReactions();

    expect(s.getState().mode).toBe('exploration');
    expect(s.debug.events().some((e) => e.t === 'combatEnded' && e.result === 'victory')).toBe(true);

    // 4. Лут ключа с павшего главаря, открытие и лут сундука.
    const moveNear = (actorId: string, pos: { x: number; y: number; z: number }, reach = BASE_REACH) => {
      const st = s.getState();
      const a = must(st.entities[actorId]);
      if (flatDistance(a.pos, pos) <= reach && Math.abs(a.pos.y - pos.y) < 1) return;
      const walk = must(
        approachPoint(
          st,
          a,
          pos,
          Math.max(0.8, reach - 0.1),
          { content: s.content, map: s.map },
          (d) => Math.abs(d.y - pos.y) < 1,
        ),
      );
      exec({ t: 'moveTo', actor: actorId, dest: walk.dest });
    };

    const activeLooter =
      s.getState().party.members.find((id) => s.getState().entities[id]?.life.state === 'alive') ?? leader;
    const keyHolder = must(
      Object.values(s.getState().entities).find(
        (c) =>
          c.life.state === 'dead' &&
          c.inventory.some((itemId) => {
            const defId = s.getState().items[itemId]?.defId;
            return defId ? s.content.items[defId]?.key?.props.includes('chest_trial') : false;
          }),
      ),
    );
    moveNear(activeLooter, keyHolder.pos, BASE_REACH);
    exec({ t: 'interact', actor: activeLooter, target: { entity: keyHolder.id }, verb: 'loot' });

    const chest = must(s.map.def.props.find((p) => p.id === 'chest_trial'));
    moveNear(
      activeLooter,
      chest.pos,
      BASE_REACH + footprintRadius(must(s.getState().entities[activeLooter]).size) - 0.1,
    );
    exec({ t: 'interact', actor: activeLooter, target: { prop: 'chest_trial' }, verb: 'loot' });

    // 5. Экипируем добытый предмет (Щит наставника).
    const bag = must(s.getState().entities[activeLooter]).inventory;
    const mentorShieldId = must(bag.find((id) => s.getState().items[id]?.defId === 'mentorShield'));
    if (activeLooter !== leader) {
      exec({ t: 'transferItem', itemId: mentorShieldId, from: activeLooter, to: leader });
    }
    exec({ t: 'equip', actor: leader, itemId: mentorShieldId, slot: 'offHand' });
    expect(must(s.getState().entities[leader]).equipment.offHand).toBe(mentorShieldId);

    // 6. Финал сцены через реальный `applyStoryEffects` (`endScene` → `sceneEnded`).
    const finalDraft: Draft = {
      s: structuredClone(s.getState()) as GameState,
      content: s.content,
      map: mapView(s.map, s.getState()),
      out: [],
    };
    applyStoryEffects(finalDraft, leader, [
      { e: 'setFlag', flag: 'trialPassed', value: true },
      { e: 'xp', amount: 50 },
      { e: 'endScene', outcome: 'trialPassed' },
    ]);
    const allEvents = [...s.debug.events(), ...finalDraft.out];
    const ended = allEvents.find((e) => e.t === 'sceneEnded');

    return {
      commands,
      checkSucceeded,
      finalState: finalDraft.s,
      events: allEvents,
      outcome: ended?.t === 'sceneEnded' ? ended.outcome : undefined,
    };
  } finally {
    s.dispose();
  }
}

describe('full stage0-trial playthrough (fullSlice)', () => {
  for (const seed of ['42', '7']) {
    it(`проходит срез целиком до victory + loot + equip + sceneEnded за <= 400 команд (seed='${seed}')`, () => {
      const res = runFullSlice(seed);
      expect(res.commands).toBeLessThanOrEqual(400);
      expect(res.finalState.mode).toBe('ended');
      expect(res.outcome).toBe('trialPassed');
      expect(res.finalState.flags.trialPassed).toBe(true);
      if (seed === '7') {
        expect(res.checkSucceeded).toBe(false);
        expect(res.events.some((e) => e.t === 'spawned' && e.who === 'skeleton1')).toBe(true);
      }
    });
  }

  it('два прогона с одним сидом дают побайтово идентичный JSON', () => {
    const a = runFullSlice('42');
    const b = runFullSlice('42');
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const c = runFullSlice('7');
    const d = runFullSlice('7');
    expect(JSON.stringify(c)).toBe(JSON.stringify(d));
  });
});
