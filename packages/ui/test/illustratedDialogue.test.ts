import { createMockSession, type DialogueVM } from '@luprodo/game';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { buildIllustratedStoryboard, createArt, createT, GameUI, type GameUIProps, resolvePanelUrl } from '../src';
import { DialogueOptionButton } from '../src/slots/DialogueView';

const render = (props: GameUIProps) => renderToString(createElement(GameUI, props));

describe('Иллюстрированный диалог', () => {
  it('dialogue: три панели, две реплики без повторов, последняя выделена', () => {
    const d = createMockSession('dialogue').vm.dialogue();
    expect.assert(d);
    const { panels } = buildIllustratedStoryboard(d);
    expect(panels.map((p) => p.panelKey)).toEqual(['panel-prologue-04', 'panel-prologue-05', 'panel-prologue-06']);
    expect(panels.flatMap((p) => (p.bubble ? [p.bubble.current] : []))).toEqual([false, true]);
  });

  it('proctor_intro: от приветствия до пяти панелей в узле выбора', () => {
    const greet = { key: 'story.proctor_intro.greet' };
    const d: DialogueVM = {
      dialogueId: 'proctor_intro',
      nodeId: 'greet',
      actor: 'kairen',
      line: greet,
      history: [{ text: { ...greet } }],
      canContinue: true,
      options: [],
    };
    const intro = buildIllustratedStoryboard(d);
    expect(intro.panels).toHaveLength(3);
    expect(intro.panels[2]?.bubble).toMatchObject({ text: greet, current: true });
    const ask = buildIllustratedStoryboard({
      ...d,
      nodeId: 'ask',
      line: undefined,
      canContinue: false,
      history: [...d.history, { text: { key: 'story.proctor_intro.task' } }],
    });
    expect(ask.panels.map((p) => p.panelKey)).toEqual([
      'panel-prologue-01',
      'panel-prologue-02',
      'panel-prologue-03',
      'panel-prologue-04',
      'panel-prologue-05',
    ]);
    expect(ask.panels[3]?.bubble?.current).toBe(true);
    expect(ask.panels[4]?.caption?.en).toContain('Old Courtyard');
  });

  it.each([
    ['ru', 'СЦЕНА · АРКА ДВОРА', 'БЛЕСК!', 'Безгласный наследник.', 'Убеждение, Сл', 'шанс'],
    ['en', 'SCENE · THE ARCH', 'GLINT!', 'The voiceless heir.', 'Persuasion, DC', 'chance'],
  ] as const)('%s: заголовок, титры, реплики и проверка d20', (lang, chapter, sfx, line, check, chance) => {
    const html = render({
      session: createMockSession('dialogue'),
      layout: 'pixel',
      dialogueMode: 'illustrated',
      settings: { lang },
    });
    expect(html.match(/data-story-panel=/g)).toHaveLength(3);
    for (const text of [chapter, sfx, line, `[${check}`, 'd20 ', chance]) expect(html).toContain(text);
    expect(html).not.toMatch(/\b(ui|story|rules)\.[a-z]/);
  });

  it('клик по варианту с проверкой отправляет dialogueChoose и открывает бросок', () => {
    const session = createMockSession('dialogue');
    const send = vi.spyOn(session, 'send');
    const o = session.vm.dialogue()?.options.find((option) => option.enabled && option.check);
    expect.assert(o);
    // В node без DOM вызываем обработчик самой кнопки, а не дублируем команду вместо клика.
    const button = DialogueOptionButton({
      o,
      n: 1,
      prefix: 'lp-story',
      t: createT('ru'),
      send: (cmd) => session.send(cmd).ok,
    });
    expect(button.props.disabled).toBe(false);
    button.props.onClick();
    expect(send).toHaveBeenCalledWith({ t: 'dialogueChoose', optionId: o.id });
    expect(session.vm.pendingRoll()).not.toBeNull();
  });

  it('классический режим по умолчанию, overrides.DialogueView важнее режима', () => {
    const props = { session: createMockSession('dialogue'), layout: 'bg3' } as const;
    expect(render(props)).toContain('lp-dlg-wrap');
    const html = render({
      ...props,
      dialogueMode: 'illustrated',
      overrides: { DialogueView: () => createElement('div', null, 'custom') },
    });
    expect(html).toContain('custom');
    expect(html).not.toContain('lp-story-wrap');
  });

  it('арт от assetsBase до загрузки индекса и из индекса после', () => {
    const key = 'panel-prologue-01';
    expect(resolvePanelUrl(createArt({}, '/base', 'painted'), key)).toBe(`/base/art/panels/${key}.webp`);
    const indexed = createArt({ panels: { [key]: 'other.webp' } }, '/base', 'painted');
    expect(resolvePanelUrl(indexed, key)).toBe('/base/art/other.webp');
  });
});
