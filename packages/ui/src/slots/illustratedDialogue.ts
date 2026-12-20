/**
 * Раскадровка иллюстрированного диалога: преобразует `DialogueVM` из сессии в вертикальную ленту иллюстрированных
 * комикс-панелей (`panel-prologue-01`..`06`) с баблами реплик и двуязычными подписями (RU/EN).
 * Не зависит от DOM и тестируется напрямую.
 */
import type { DialogueOptionVM, DialogueVM, UiText } from '@luprodo/game';
import { ART_VERSION, type Art } from '../art';
import type { Lang, Translate } from '../i18n/useT';

export const PANEL_ART_KEYS = [
  'panel-prologue-01',
  'panel-prologue-02',
  'panel-prologue-03',
  'panel-prologue-04',
  'panel-prologue-05',
  'panel-prologue-06',
] as const;

export type PanelArtKey = (typeof PANEL_ART_KEYS)[number];

export interface Bilingual {
  ru: string;
  en: string;
}

export interface DialogueLineEntry {
  speaker?: UiText;
  text: UiText;
  current: boolean;
}

export interface IllustratedBubble extends DialogueLineEntry {
  side: 'left' | 'right';
}

export interface IllustratedPanel {
  id: string;
  panelKey: PanelArtKey;
  aspect: 'wide' | 'tall' | 'square';
  caption?: Bilingual;
  sfx?: Bilingual;
  bubble?: IllustratedBubble;
}

export interface IllustratedStoryboard {
  chapter: Bilingual | null;
  panels: IllustratedPanel[];
}

function sameUiText(a: UiText | undefined, b: UiText | undefined): boolean {
  if (!a || !b) return false;
  if ('key' in a && 'key' in b) return a.key === b.key;
  if ('text' in a && 'text' in b) return a.text === b.text;
  return false;
}

/**
 * Единая последовательность реплик текущего диалога без дублирования последней строки
 * (`d.history` в движке уже содержит `d.line` для узлов `kind: 'line'`, а на узле `choice` `d.line` пуст).
 */
export function collectDialogueLines(d: DialogueVM): DialogueLineEntry[] {
  const out: DialogueLineEntry[] = d.history.map((h) => ({
    ...(h.speaker ? { speaker: h.speaker } : {}),
    text: h.text,
    current: false,
  }));
  const last = out[out.length - 1];
  if (d.line) {
    if (last && sameUiText(last.text, d.line)) {
      last.current = true;
    } else {
      out.push({
        ...(d.speaker ? { speaker: d.speaker.name } : {}),
        text: d.line,
        current: true,
      });
    }
  } else if (last) {
    last.current = true;
  }
  return out;
}

/** Локализованный выбор текста из двуязычной пары. */
export function pickLang(b: Bilingual, lang: Lang): string {
  return lang === 'en' ? b.en : b.ru;
}

/** URL панели: сначала из индекса `useArt()`, до загрузки индекса — прямой путь от `art.base`. */
export function resolvePanelUrl(art: Pick<Art, 'panel' | 'base'>, key: PanelArtKey): string {
  return art.panel(key) ?? `${art.base}/art/panels/${key}.webp?v=${encodeURIComponent(ART_VERSION)}`;
}

/** Текст варианта без ведущей метки «[Навык] », если рядом рисуется бейдж проверки. */
export function formatOptionText(t: Translate, o: DialogueOptionVM): string {
  const s = t(o.text);
  return o.check ? s.replace(/^\s*\[[^\]]+\]\s*/, '') : s;
}

/** Подпись проверки «[Убеждение, Сл 15]» / «[Persuasion, DC 15]». */
export function formatCheckLabel(t: Translate, o: DialogueOptionVM): string | null {
  if (!o.check) return null;
  const skill = o.check.skill
    ? { key: `rules.glossary.skill.${o.check.skill}.name` }
    : { key: `rules.ability.${o.check.ability}` };
  return t('ui.dialogue.check', { skill, dc: o.check.dc });
}

function makeBubble(line: DialogueLineEntry, side: IllustratedBubble['side']): IllustratedBubble {
  return { ...line, side };
}

function buildProctorIntro(d: DialogueVM, lines: DialogueLineEntry[]): IllustratedStoryboard {
  const panels: IllustratedPanel[] = [
    {
      id: 'proctor-bell',
      panelKey: 'panel-prologue-01',
      aspect: 'wide',
      caption: {
        ru: 'Нижний двор. Великий Колокол так и не прозвонил.',
        en: 'The Lower Court. The Great Bell stayed silent.',
      },
      sfx: { ru: 'ТИШИНА…', en: 'SILENCE…' },
    },
    {
      id: 'proctor-gates',
      panelKey: 'panel-prologue-02',
      aspect: 'wide',
      caption: {
        ru: 'Верхний двор смотрит сверху вниз.',
        en: 'The Upper Court looks down from the balcony.',
      },
    },
    {
      id: 'proctor-horven',
      panelKey: 'panel-prologue-03',
      aspect: 'square',
      ...(lines[0] ? { bubble: makeBubble(lines[0], 'left') } : {}),
    },
  ];

  const showTask = lines.length >= 2 || d.nodeId !== 'greet';
  if (showTask) {
    panels.push({
      id: 'proctor-squad',
      panelKey: 'panel-prologue-04',
      aspect: 'wide',
      ...(lines[1] ? { bubble: makeBubble(lines[1], 'right') } : {}),
    });
  }

  const showAmbushHint = lines.length >= 3 || d.nodeId === 'ask' || d.nodeId === 'insight' || d.nodeId === 'hintLine';
  if (showAmbushHint) {
    panels.push({
      id: 'proctor-gallery',
      panelKey: 'panel-prologue-05',
      aspect: 'wide',
      ...(lines[2]
        ? {
            sfx: { ru: 'ШЁПОТ…', en: 'HUSH…' },
            bubble: makeBubble(lines[2], 'left'),
          }
        : {
            caption: {
              ru: 'Старый двор ждёт за аркой. Закат уже близко.',
              en: 'The Old Courtyard waits beyond the arch. Sunset is near.',
            },
          }),
    });
  }

  for (let i = 3; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    panels.push({
      id: `proctor-extra-${i}`,
      panelKey: i % 2 === 0 ? 'panel-prologue-03' : 'panel-prologue-04',
      aspect: 'wide',
      bubble: makeBubble(line, i % 2 === 0 ? 'left' : 'right'),
    });
  }

  return {
    chapter: { ru: 'ГЛАВА 0 · ПРОЛОГ', en: 'CH. 0 · PROLOGUE' },
    panels,
  };
}

function buildDeserterLeader(d: DialogueVM, lines: DialogueLineEntry[]): IllustratedStoryboard {
  const panels: IllustratedPanel[] = [
    {
      id: 'corvin-arch',
      panelKey: 'panel-prologue-04',
      aspect: 'wide',
      caption: {
        ru: 'Полуобрушенная арка. Звено выходит во внутренний двор.',
        en: 'The half-collapsed arch. The squad steps into the courtyard.',
      },
    },
    {
      id: 'corvin-ambush',
      panelKey: 'panel-prologue-05',
      aspect: 'wide',
      sfx: { ru: 'БЛЕСК!', en: 'GLINT!' },
      ...(lines[0] ? { bubble: makeBubble(lines[0], 'right') } : {}),
    },
  ];

  const showCorvin = lines.length >= 2 || d.nodeId !== 'greet';
  if (showCorvin) {
    panels.push({
      id: 'corvin-closeup',
      panelKey: 'panel-prologue-06',
      aspect: 'tall',
      ...(lines[1] ? { bubble: makeBubble(lines[1], 'left') } : {}),
    });
  }

  for (let i = 2; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const hostile = d.nodeId === 'lose' || d.nodeId === 'ambush';
    panels.push({
      id: `corvin-turn-${i}`,
      panelKey: hostile ? 'panel-prologue-05' : 'panel-prologue-06',
      aspect: 'wide',
      sfx: hostile ? { ru: 'ВЖУХ!', en: 'TWANG!' } : { ru: 'ХМ…', en: 'TCH…' },
      bubble: makeBubble(line, i % 2 === 0 ? 'right' : 'left'),
    });
  }

  return {
    chapter: { ru: 'СЦЕНА · АРКА ДВОРА', en: 'SCENE · THE ARCH' },
    panels,
  };
}

const FALLBACK_PANELS: readonly PanelArtKey[] = [
  'panel-prologue-04',
  'panel-prologue-03',
  'panel-prologue-05',
  'panel-prologue-06',
];

function buildGenericDialogue(d: DialogueVM, lines: DialogueLineEntry[]): IllustratedStoryboard {
  if (lines.length === 0) {
    return {
      chapter: null,
      panels: [
        {
          id: `${d.dialogueId}-panel-0`,
          panelKey: 'panel-prologue-04',
          aspect: 'wide',
        },
      ],
    };
  }
  return {
    chapter: null,
    panels: lines.map((line, i) => ({
      id: `${d.dialogueId}-panel-${i}`,
      panelKey: FALLBACK_PANELS[i % FALLBACK_PANELS.length] as PanelArtKey,
      aspect: 'wide' as const,
      bubble: makeBubble(line, i % 2 === 0 ? 'left' : 'right'),
    })),
  };
}

/** Собрать раскадровку иллюстрированного диалога из текущего `DialogueVM`. */
export function buildIllustratedStoryboard(d: DialogueVM): IllustratedStoryboard {
  const lines = collectDialogueLines(d);
  if (d.dialogueId === 'proctor_intro') return buildProctorIntro(d, lines);
  if (d.dialogueId === 'deserter_leader') return buildDeserterLeader(d, lines);
  return buildGenericDialogue(d, lines);
}
