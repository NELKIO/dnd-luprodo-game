import { Glyph } from '@luprodo/ui';
import { useEffect, useState } from 'react';
import type { GameAudio } from '../audio';
import { assetUrl } from '../baseUrl';
import { examsLoc } from '../i18n/examsLoc';
import type { Lang } from '../url';
import { ExamPlayView } from './ExamPlayView';
import { lessons } from './examCatalog';
import { prepareLesson } from './examRunner';
import { readProgress } from './progress';
import './exams.css';

const icons = ['fireball', 'wingedBoot', 'concentration'] as const;
const panels = ['03', '04', '06'];

export function ExamBoard({
  lang,
  audio,
  onLang,
  onBack,
}: {
  lang: Lang;
  audio: GameAudio;
  onLang: (lang: Lang) => void;
  onBack: () => void;
}) {
  const t = examsLoc(lang);
  const [index, setIndex] = useState<number | null>(null);
  const [tickets] = useState(() =>
    lessons.map((lesson) => {
      try {
        return { lesson, prepared: prepareLesson(lesson) };
      } catch {
        return { lesson, prepared: null };
      }
    }),
  );
  useEffect(() => {
    document.title = `${t.title} · ${t.academy}`;
    document.documentElement.lang = lang;
    if (index === null) audio.setScene('prep', null);
  }, [lang, t, index, audio]);
  const active = index !== null ? tickets[index] : null;
  if (active?.prepared && index !== null) {
    const next = tickets.findIndex((ticket, i) => i > index && ticket.prepared !== null);
    return (
      <ExamPlayView
        key={active.lesson.id}
        lesson={active.lesson}
        prepared={active.prepared}
        audio={audio}
        lang={lang}
        onLang={onLang}
        onBack={() => setIndex(null)}
        onNext={next < 0 ? undefined : () => setIndex(next)}
      />
    );
  }
  const progress = readProgress();
  const results = Object.values(progress);
  return (
    <main className="ex-board ex-frame" data-exams>
      <nav className="ex-nav">
        <button type="button" onClick={onBack}>
          ‹ {t.home}
        </button>
        <button type="button" onClick={() => onLang(lang === 'ru' ? 'en' : 'ru')}>
          {lang === 'ru' ? 'EN' : 'RU'}
        </button>
      </nav>
      <header className="ex-intro">
        <div className="ex-overline">◆ {t.academy} ◆</div>
        <h1>{t.board}</h1>
        <p>{t.intro}</p>
        <div className="ex-score">
          {t.passed} {results.length}/{tickets.length}{' '}
          <span>
            ✦ {t.gold} {results.filter((r) => r.best === 'gold').length}/{tickets.length}
          </span>
        </div>
      </header>
      <div className="ex-cards">
        {tickets.map(({ lesson, prepared }, i) => {
          const ticket = t.tickets[lesson.id];
          const best = progress[lesson.id]?.best;
          return (
            <article className="ex-card" key={lesson.id} data-ticket={lesson.id}>
              <div className="ex-art">
                <img src={assetUrl(`assets/art/panels/panel-prologue-${panels[i]}.webp`)} alt="" />
                <div className="ex-overline">
                  {t.ticket} 0{i + 1} · {ticket.level}
                </div>
                <span>
                  <Glyph name={icons[i] ?? 'scroll'} />
                </span>
              </div>
              <div className="ex-copy">
                <h2>{ticket.title}</h2>
                <strong>{ticket.skill}</strong>
                <blockquote>{ticket.note}</blockquote>
                <p>{ticket.objective}</p>
                <div className="ex-mark" data-best={best}>
                  {best ? `✓ ${t.passed}` : t.untried} {best === 'gold' && <span>✦ {t.gold}</span>}
                </div>
                {prepared ? (
                  <button type="button" className="ex-primary" onClick={() => setIndex(i)}>
                    {best ? t.retry : t.enter}
                  </button>
                ) : (
                  <p className="ex-alert">{t.stale}</p>
                )}
              </div>
            </article>
          );
        })}
      </div>
      <footer>{t.isolation}</footer>
    </main>
  );
}
