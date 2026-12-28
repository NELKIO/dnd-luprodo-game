import { assetUrl } from '../baseUrl';
import { portraitUrl } from '../battle/battlePortrait';
import { appContent } from '../content';

export const panels = ['01', '02', '03', '04', '05', '06'];
export type Handout = { title: string; panel?: string; portrait?: string };

export function publicHandout(input: Handout): Handout | null {
  const title = typeof input.title === 'string' ? input.title.trim().slice(0, 100) : '';
  if (input.panel && panels.includes(input.panel)) return { title, panel: input.panel };
  if (input.portrait && Object.values(appContent().creatures).some((c) => c.portrait === input.portrait)) {
    return { title, portrait: input.portrait };
  }
  return title ? { title } : null;
}

export function artUrl({ panel, portrait }: Handout) {
  return panel ? assetUrl(`assets/art/panels/panel-prologue-${panel}.webp`) : portraitUrl(portrait);
}
