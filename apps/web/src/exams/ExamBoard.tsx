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
const numerals = ['I', 'II', 'III'];
const sparks = Array.from({ length: 28 }, (_, i) => (i * 37) % 100);

function AcademyHall() {
  return (
    <div className="ex-hall" aria-hidden="true">
      <img src={assetUrl('assets/art/panels/panel-prologue-04.webp')} alt="" />
      {sparks.map((x, i) => (
        <i key={x} style={{ left: `${x}%`, animationDelay: `${-i * 4.7}s`, animationDuration: `${12 + (i % 7)}s` }} />
      ))}
    </div>
  );
}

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
      <AcademyHall />
      <header className="ex-nav">
        <button type="button" className="ex-home" onClick={onBack}>
          <Glyph name="arrow" /> {t.home}
        </button>
        <div className="ex-intro">
          <h1>{t.title}</h1>
          <p>{t.intro}</p>
        </div>
        <div className="ex-nav-end">
          <div className="ex-score">
            <Glyph name="crown" />
            <strong>
              {results.length} / {tickets.length}
            </strong>{' '}
            {t.passed}
          </div>
          <button type="button" onClick={() => onLang(lang === 'ru' ? 'en' : 'ru')}>
            {lang === 'ru' ? 'EN' : 'RU'}
          </button>
        </div>
      </header>
      <div className="ex-cards">
        {tickets.map(({ lesson, prepared }, i) => {
          const ticket = t.tickets[lesson.id];
          const best = progress[lesson.id]?.best;
          const hero = prepared?.saveState.entities[lesson.startActor];
          return (
            <article className="ex-card" key={lesson.id} data-ticket={lesson.id}>
              <div className="ex-art">
                {hero && <img src={assetUrl(`assets/art/portraits/manhwa/${hero.portrait}.webp`)} alt="" />}
                <div className="ex-ribbon ex-overline">
                  {t.ticket} <b>{numerals[i]}</b>
                </div>
                {best && (
                  <div className="ex-mark" data-best={best}>
                    {best === 'gold' && <Glyph name="crown" />}
                    {t.passed}
                    {best === 'gold' && <small>{t.gold}</small>}
                  </div>
                )}
                <div className="ex-identity">
                  <strong>
                    {typeof hero?.name === 'string' ? prepared?.content.loc[lang][hero.name] : hero?.name.text}
                  </strong>
                  <span>{ticket.level}</span>
                </div>
              </div>
              <div className="ex-caption-card">
                <h2 id={lesson.id}>{ticket.title}</h2>
                <span>
                  <Glyph name={icons[i] ?? 'scroll'} /> {ticket.skill}
                </span>
              </div>
              <div className="ex-task">
                <div className="ex-overline">
                  <Glyph name="hourglass" />
                  {t.task}
                </div>
                <p>{ticket.objective}</p>
              </div>
              {prepared ? (
                <button type="button" className="ex-primary" aria-describedby={lesson.id} onClick={() => setIndex(i)}>
                  {best ? t.retry : t.enter} <Glyph name="daggers" />
                </button>
              ) : (
                <p className="ex-alert">{t.stale}</p>
              )}
            </article>
          );
        })}
      </div>
      <footer>
        <span>
          <Glyph name="crown" />
          {t.gold} · {results.filter((r) => r.best === 'gold').length} / {tickets.length}
        </span>
        {t.isolation}
      </footer>
    </main>
  );
}
