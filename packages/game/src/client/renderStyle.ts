/** Shared by the UI and standalone scene hosts. Previews never write storage. */
export const RENDER_STYLES = ['realism', 'diorama', 'classic'] as const;
export type RenderStyle = (typeof RENDER_STYLES)[number];
// v1 recorded experimental looks, not a choice among the released styles.
export const RENDER_STYLE_KEY = 'luprodo.renderStyle.v2';

export function normalizeRenderStyle(value: string | null | undefined): RenderStyle | undefined {
  switch (value) {
    case 'astral':
    case 'monolith':
    case 'ink':
    case 'grimdark':
    case 'painterly':
      return 'realism';
    case 'hd2d':
      return 'diorama';
    default:
      return RENDER_STYLES.find((id) => id === value);
  }
}

export const parseRenderStyle = normalizeRenderStyle;

export function readRenderStyle(search = globalThis.location?.search): RenderStyle {
  const preview = normalizeRenderStyle(new URLSearchParams(search).get('style'));
  if (preview) return preview;
  try {
    return normalizeRenderStyle((globalThis.window ?? globalThis).localStorage?.getItem(RENDER_STYLE_KEY)) ?? 'realism';
  } catch {
    return 'realism';
  }
}
