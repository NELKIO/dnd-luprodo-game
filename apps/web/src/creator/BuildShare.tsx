import { type CharacterDraft, decodeCharacterCode, encodeCharacterCode } from '@luprodo/game';
import type { Translate } from '@luprodo/ui';
import { appContent } from '../content';
import { creatorLabel as label } from './creatorLabels';
import { newDraftId } from './draftOps';

export function importedBuild(code: string) {
  // Never overwrite the original roster entry or attach another player's session by ID.
  return { ...decodeCharacterCode(code, appContent()), id: newDraftId() };
}
export function importError(t: Translate, error: unknown) {
  return label(t, error instanceof Error && error.message === 'creator.unsupportedVersion' ? 'version' : 'invalidCode');
}
interface Props {
  t: Translate;
  draft: CharacterDraft;
  invalid?: boolean;
  onBuild(hero: CharacterDraft): void;
  notify(text: string, tone?: 'ok' | 'warn'): void;
}
export function BuildShare({ t, draft, invalid, onBuild, notify }: Props) {
  const copy = async (link: boolean) => {
    let value: string;
    try {
      value = encodeCharacterCode(draft);
      if (link) {
        const url = new URL(window.location.pathname, window.location.origin);
        url.searchParams.set('page', 'creator');
        url.searchParams.set('lang', t.lang);
        url.hash = value;
        value = url.href;
      }
    } catch (error) {
      notify(importError(t, error), 'warn');
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
      notify(label(t, 'copied'));
    } catch {
      window.prompt(label(t, 'copyManually'), value);
    }
  };
  return (
    <>
      <button className="cc-btn" type="button" data-share-code disabled={invalid} onClick={() => void copy(false)}>
        {label(t, 'share')}
      </button>
      <button className="cc-btn" type="button" data-share-link disabled={invalid} onClick={() => void copy(true)}>
        {label(t, 'link')}
      </button>
      <button
        className="cc-btn"
        type="button"
        data-import-code
        onClick={() => {
          const code = window.prompt(label(t, 'paste'));
          if (!code?.trim()) return;
          try {
            onBuild(importedBuild(code));
          } catch (error) {
            notify(importError(t, error), 'warn');
          }
        }}
      >
        {label(t, 'importCode')}
      </button>
      <small>{label(t, 'privateNotes')}</small>
    </>
  );
}
