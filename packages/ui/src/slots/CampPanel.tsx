import { bondTier, canSpeak, type GameSession, isEchoEpisode } from '@luprodo/game';
import { useEffect } from 'react';
import { PortraitImg } from '../components/Art';
import { Btn } from '../components/Bits';
import { useSessionStateValue, useUi, useUiState } from '../context';
import type { ContentBundle, GameEvent, GameState } from '../gameTypes';
import { useT } from '../i18n/useT';
import { hasModal } from '../keyboard';
import './echo.css';

type Camper = {
  id: string;
  name: GameState['entities'][string]['name'];
  portrait?: string;
  hp: { current: number; max: number };
  dice: { left: number; die?: number }[];
  restore: { name: string; n: number }[];
  ending: string[];
  arcane: boolean;
  tier: number;
};
type CampView =
  | { kind: 'fled' }
  | { kind: 'continue'; actor: string; encounter: string }
  | { kind: 'camp'; camp: string; actor: string; encounter: string; party: Camper[] };
export function campView(s: GameState, content: ContentBundle): CampView | null {
  if (!isEchoEpisode(s.scenarioId) || s.mode !== 'exploration' || s.combat || s.pendingReaction || s.dialogue)
    return null;
  const camp = s.flags['w3.campReady'];
  const pending = s.flags['w3.afterVictory'];
  const scenario = content.scenarios[s.scenarioId];
  const encounter =
    typeof pending === 'string'
      ? pending
      : typeof camp === 'string'
        ? Object.entries(scenario?.encounters ?? {}).find(([, e]) => e.afterVictory?.camp === camp)?.[0]
        : undefined;
  const actor = [s.party.leader, ...s.party.members].find((id) => canSpeak(s, id));
  if (!actor || !encounter)
    return s.party.members.some((id) => s.entities[id]?.fled) ? { kind: 'fled' as const } : null;
  if (typeof camp !== 'string') return { kind: 'continue' as const, actor, encounter };
  const party = s.party.members.flatMap((id) => {
    const c = s.entities[id];
    if (!c || c.life.state === 'dead' || c.fled) return [];
    const dice = c.classes.map((cl) => ({
      left: cl.level - (cl.hitDiceSpent ?? 0),
      die: content.classes[cl.classId]?.hitDie,
    }));
    const restore = Object.entries(c.resources).flatMap(([key, r]) => {
      const def = content.resources[key];
      if (!def || r.current >= r.max) return [];
      const n = Math.min(r.max - r.current, def.shortRestRestore ?? (def.recharge === 'shortRest' ? r.max : 0));
      return n ? [{ name: def.name, n }] : [];
    });
    const ending = c.statuses.flatMap(({ duration: d, statusId }) => {
      const name = content.statuses[statusId]?.name;
      const expires =
        statusId === 'harmReduction' ||
        (typeof d === 'object' &&
          ('until' in d ||
            ('untilRest' in d && d.untilRest === 'short') ||
            ('hours' in d && d.hours <= 1) ||
            ('minutes' in d && d.minutes <= 60) ||
            ('rounds' in d && d.rounds <= 600)));
      return expires && name ? [name] : [];
    });
    const pool = c.resources.spellSlot;
    const arcane =
      !!c.resources.arcaneRecovery?.current &&
      !!pool?.byLevel?.slice(0, 5).some((n, i) => n < (pool.byLevelMax?.[i] ?? 0));
    return [{ id, name: c.name, portrait: c.portrait, hp: c.hp, dice, restore, ending, arcane, tier: bondTier(s, id) }];
  });
  return { kind: 'camp' as const, camp, actor, encounter, party };
}

export function campRecovery(
  events: readonly GameEvent[],
  party: Camper[],
  content: ContentBundle,
  translate: (key: string | { text: string }) => string,
) {
  if (!events.some((e) => e.t === 'rested' && e.kind === 'short')) return [];
  return party.flatMap((c) => {
    let hp = c.hp.current;
    const details: string[] = [];
    for (const e of events) {
      if (e.t === 'healed' && e.target === c.id) hp += e.amount;
      if (e.t === 'resource' && e.who === c.id && e.delta)
        details.push(
          `${e.delta > 0 ? '+' : ''}${e.delta} ${translate(content.resources[e.res]?.name ?? e.res)}${e.level ? ` (${e.level})` : ''}`,
        );
      if (e.t === 'statusRemoved' && e.target === c.id)
        details.push(`− ${translate(content.statuses[e.statusId]?.name ?? e.statusId)}`);
      if (e.t === 'concentration' && e.who === c.id && e.op === 'end')
        details.push(`− ${translate(content.actions[e.actionId]?.name ?? e.actionId)}`);
    }
    if (hp !== c.hp.current) details.unshift(`${c.hp.current} → ${hp}`);
    return details.length ? [`${translate(c.name)}: ${details.join(', ')}`] : [];
  });
}

export function CampPanel({ blocked = false }: { session?: GameSession; blocked?: boolean } = {}) {
  const { session, hub, send, pushToast, store, cutInDirector } = useUi();
  const t = useT();
  const view = useSessionStateValue((_, session) => campView(session.getState(), session.content));
  const modal = useUiState((s) => hasModal(s.windows) || !!s.windows.logExpanded || !!s.focusRoll);
  const wait = blocked || modal;
  useEffect(() => {
    if (wait || view?.kind !== 'continue') return;
    let cancelled = false;
    const step = () => {
      if (
        cancelled ||
        session.live.isMoving() ||
        cutInDirector?.get() ||
        !session.presentation.isIdle() ||
        hasModal(store.get().windows) ||
        session.getState().flags['w3.afterVictory'] !== view.encounter
      )
        return;
      cancelled = true;
      send({ t: 'continueEncounter', actor: view.actor, encounter: view.encounter });
    };
    const off = session.live.onArrive(step);
    const cut = cutInDirector?.subscribe(step);
    void session.presentation.idle().then(step);
    return () => {
      cancelled = true;
      off();
      cut?.();
    };
  }, [view, wait, session, cutInDirector, store, send]);
  if (!view || wait) return null;
  if (view.kind === 'fled')
    return (
      <div className="lp-echo-camp lp-frame">
        <h2>{t('ui.echo.interrupted')}</h2>
        <Btn onClick={() => hub.onOpenSaves?.()}>{t('ui.echo.load')}</Btn>
        <Btn onClick={() => hub.onMainMenu?.()}>{t('ui.echo.exit')}</Btn>
      </div>
    );
  const advance = () =>
    send({
      t: 'continueEncounter',
      actor: view.actor,
      encounter: view.encounter,
      ...(view.kind === 'camp' ? { skipCamp: true } : {}),
    });
  if (view.kind === 'continue')
    return (
      <div className="lp-echo-step">
        <Btn onClick={advance}>{t('ui.echo.continue')}</Btn>
      </div>
    );
  const rest = (quiet: boolean) => {
    const seq = session.getState().seq;
    if (!send({ t: 'rest', kind: 'short', campId: view.camp })) return;
    const changes = campRecovery(
      session.debug.events().filter((e) => e.seq > seq),
      view.party,
      session.content,
      t,
    );
    if (changes.length) pushToast({ text: { text: changes.join(' · ') }, tone: 'good' });
    if (quiet) send({ t: 'dialogueChoose', optionId: 'quiet' });
  };
  return (
    <section className="lp-echo-camp lp-frame" aria-label={t('ui.echo.camp')}>
      <h2 className="lp-title">{t('ui.echo.camp')}</h2>
      <p>{t('ui.echo.explain')}</p>
      {view.party.map((c) => (
        <div key={c.id} className="lp-echo-row">
          <PortraitImg portrait={c.portrait} name={t(c.name)} />
          <span>
            <b>{t(c.name)}</b>
            {c.id !== 'teamA_1' && ` · ${t(`ui.echo.tier${c.tier}`)}`}
            <br />
            {t('ui.echo.dice')}: {c.dice.map((d) => `${d.left}d${d.die}`).join(' + ')}
            {c.restore.map((r) => ` · ${t(r.name)} +${r.n}`)}
            {c.ending.map((name) => ` · − ${t(name)}`)}
            {c.arcane && ` · ${t('ui.echo.arcane')}`}
          </span>
          <strong>
            {c.hp.current}/{c.hp.max}
          </strong>
        </div>
      ))}
      <p>{t('ui.echo.restore')}</p>
      <div className="lp-echo-buttons">
        <Btn variant="primary" onClick={() => rest(false)}>
          {t('ui.echo.rest')}
        </Btn>
        <Btn onClick={() => rest(true)}>{t('story.echo.quiet')}</Btn>
        <Btn variant="ghost" onClick={advance}>
          {t('ui.echo.skip')}
        </Btn>
      </div>
    </section>
  );
}
