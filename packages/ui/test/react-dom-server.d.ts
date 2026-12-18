// @types/react-dom есть только у apps/web; тестам кита нужен один вызов SSR.
declare module 'react-dom/server' {
  import type { ReactNode } from 'react';
  export function renderToString(node: ReactNode): string;
}
