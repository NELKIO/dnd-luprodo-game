/** Виртуальные модули Vite-плагинов `apps/web/vite.config.ts`. */
declare module 'virtual:luprodo-credits' {
  const credits: import('./credits/parseAttribution').CreditsData;
  export default credits;
}

declare module 'virtual:luprodo-hub-shots' {
  /** Имена доступных превью `public/hub/<id>.jpg`. */
  const ids: string[];
  export default ids;
}
