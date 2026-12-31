/** Shared by the UI and standalone scene hosts. Previews never write storage. */
export const RENDER_STYLES = ['realism', 'grimdark', 'painterly', 'diorama', 'classic'] as const;
export type RenderStyle = (typeof RENDER_STYLES)[number];
export const RENDER_STYLE_KEY = 'luprodo.visualStyle.v1';

export function parseRenderStyle(value: string | null | undefined): RenderStyle | undefined {
  switch (value) {
    case 'astral':
      return 'realism';
    case 'monolith':
      return 'grimdark';
    case 'ink':
      return 'painterly';
    case 'hd2d':
      return 'diorama';
    default:
      return RENDER_STYLES.find((id) => id === value);
  }
}

export function readRenderStyle(search = globalThis.location?.search): RenderStyle {
  const preview = parseRenderStyle(new URLSearchParams(search).get('style'));
  if (preview) return preview;
  try {
    return parseRenderStyle((globalThis.window ?? globalThis).localStorage?.getItem(RENDER_STYLE_KEY)) ?? 'realism';
  } catch {
    return 'realism';
  }
}
