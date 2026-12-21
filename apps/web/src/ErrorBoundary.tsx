import { Component, type ErrorInfo, type ReactNode } from 'react';
import type { Lang } from './url';

interface ErrorBoundaryProps {
  lang?: Lang;
  onReset?: () => void;
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

const COPY: Record<
  Lang,
  { title: string; body: string; chunkHint: string; reload: string; menu: string; details: string }
> = {
  ru: {
    title: 'Что-то пошло не так',
    body: 'Произошла непредвиденная ошибка интерфейса. Ваши сохранения и герои в безопасности.',
    chunkHint: 'Похоже, обновилась версия сайта или прервалась загрузка модуля. Перезагрузите страницу.',
    reload: 'Перезагрузить',
    menu: 'В главное меню',
    details: 'Технические подробности',
  },
  en: {
    title: 'Something went wrong',
    body: 'An unexpected interface error occurred. Your saves and custom heroes are safe.',
    chunkHint: 'A module failed to load (the site may have updated). Please reload the page.',
    reload: 'Reload page',
    menu: 'Main menu',
    details: 'Technical details',
  },
};

function isChunkError(err: Error | null): boolean {
  if (!err) return false;
  return /ChunkLoadError|Failed to fetch dynamically imported module|Importing a module script failed|Unable to preload CSS/i.test(
    `${err.name} ${err.message}`,
  );
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[luprodo] Uncaught UI error:', error, info.componentStack);
  }

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const lang: Lang = this.props.lang ?? (document.documentElement.lang === 'en' ? 'en' : 'ru');
    const c = COPY[lang];
    const chunk = isChunkError(error);
    return (
      <div
        role="alert"
        style={{
          minHeight: '100dvh',
          display: 'grid',
          placeItems: 'center',
          padding: '24px',
          background: 'radial-gradient(circle at 50% 25%, #241c17, #0e0b09 75%)',
          color: '#efe2c6',
          fontFamily: '"Golos Text", system-ui, sans-serif',
        }}
      >
        <div
          style={{
            maxWidth: '460px',
            width: '100%',
            padding: '28px',
            borderRadius: '8px',
            border: '1px solid rgba(208, 168, 92, 0.45)',
            background: 'rgba(20, 16, 13, 0.94)',
            boxShadow: '0 20px 60px rgba(0,0,0,0.65)',
            display: 'grid',
            gap: '14px',
          }}
        >
          <h1 style={{ margin: 0, fontSize: '22px', color: '#f0cf85', fontWeight: 600 }}>{c.title}</h1>
          <p style={{ margin: 0, fontSize: '14px', lineHeight: 1.5, color: '#d8ccb6' }}>
            {chunk ? c.chunkHint : c.body}
          </p>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '4px' }}>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                padding: '9px 16px',
                borderRadius: '4px',
                border: '1px solid #d4a656',
                background: 'linear-gradient(180deg, #8c2329, #5f151a)',
                color: '#f7ead2',
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              {c.reload}
            </button>
            {this.props.onReset ? (
              <button
                type="button"
                onClick={() => {
                  this.setState({ error: null });
                  this.props.onReset?.();
                }}
                style={{
                  padding: '9px 16px',
                  borderRadius: '4px',
                  border: '1px solid rgba(208, 168, 92, 0.45)',
                  background: 'rgba(38, 30, 24, 0.9)',
                  color: '#efe2c6',
                  cursor: 'pointer',
                }}
              >
                {c.menu}
              </button>
            ) : null}
          </div>
          <details style={{ fontSize: '12px', color: '#9c8e78' }}>
            <summary style={{ cursor: 'pointer' }}>{c.details}</summary>
            <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', marginTop: '8px' }}>
              {error.message || String(error)}
            </pre>
          </details>
        </div>
      </div>
    );
  }
}
