/** Виртуальные модули Vite-плагинов `apps/web/vite.config.ts`. */
declare module 'virtual:luprodo-credits' {
  const credits: import('./credits/parseAttribution').CreditsData;
  export default credits;
}

declare module 'virtual:luprodo-compare-shots' {
  const manifest: { shots: Record<string, string[]>; base: '/stage0-screens' };
  export default manifest;
}

declare module 'virtual:luprodo-hub-shots' {
  /** Id скинов, у которых есть `public/hub/<id>.jpg`. */
  const ids: string[];
  export default ids;
}
