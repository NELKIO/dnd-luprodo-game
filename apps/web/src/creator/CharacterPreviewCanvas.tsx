/**
 * Сцена-вертушка персонажа редактора. Если `@luprodo/scene3d` экспортирует `createCharacterPreviewStage` и есть WebGL —
 * монтируется 3D-превью (внешность и снаряжение обновляются на лету, размер — по `ResizeObserver`); иначе (нет GPU,
 * экспорт ещё не готов, сцена упала) — стилизованная карточка: портрет + силуэт в цветах внешности.
 */
import type { CharacterAppearance, CharacterDraft } from '@luprodo/game';
import type { Translate } from '@luprodo/ui';
import { type CSSProperties, type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react';
import { ASSETS_BASE } from '../baseUrl';
import { portraitUrl } from '../content';

type Equipment = CharacterDraft['equipment'];

interface PreviewStage {
  setAppearance(a: CharacterAppearance): void;
  setEquipment(e: Equipment): void;
  resize(w: number, h: number): void;
  dispose(): void;
}
type CreateStage = (
  container: HTMLElement,
  opts: { initial: CharacterAppearance; equipment: Equipment; assetsBase: string },
) => PreviewStage | Promise<PreviewStage>;

export type PreviewMode = 'loading' | 'stage' | 'fallback';

export function hasWebGL(): boolean {
  if (typeof window === 'undefined') return false;
  return typeof window.WebGL2RenderingContext === 'function' || typeof window.WebGLRenderingContext === 'function';
}

async function loadCreateStage(): Promise<CreateStage | null> {
  try {
    const mod: Record<string, unknown> = await import('@luprodo/scene3d');
    const fn = 'createCharacterPreviewStage' in mod ? mod.createCharacterPreviewStage : undefined;
    return typeof fn === 'function' ? (fn as CreateStage) : null;
  } catch {
    return null;
  }
}

export interface CharacterPreviewCanvasProps {
  appearance: CharacterAppearance;
  equipment: Equipment;
  name: string;
  subtitle?: string;
  t: Translate;
}

export function CharacterPreviewCanvas({ appearance, equipment, name, subtitle, t }: CharacterPreviewCanvasProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<PreviewStage | null>(null);
  const latest = useRef({ appearance, equipment });
  latest.current = { appearance, equipment };
  const [mode, setMode] = useState<PreviewMode>('loading');

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let ro: ResizeObserver | undefined;
    let boundCanvas: HTMLCanvasElement | null = null;
    const onContextLost = (e: Event) => {
      e.preventDefault();
      if (disposed) return;
      ro?.disconnect();
      ro = undefined;
      stageRef.current?.dispose();
      stageRef.current = null;
      setMode('fallback');
    };
    if (!hasWebGL()) {
      setMode('fallback');
      return;
    }
    void (async () => {
      const create = await loadCreateStage();
      if (disposed) return;
      if (!create) {
        setMode('fallback');
        return;
      }
      try {
        const { appearance: initial, equipment: eq } = latest.current;
        const stage = await create(host, { initial, equipment: eq, assetsBase: ASSETS_BASE });
        if (disposed) {
          stage?.dispose();
          return;
        }
        const canvas = host.querySelector('canvas');
        if (!stage || !canvas) {
          stage?.dispose();
          setMode('fallback');
          return;
        }
        boundCanvas = canvas;
        canvas.addEventListener('webglcontextlost', onContextLost);
        stageRef.current = stage;
        stage.setAppearance(latest.current.appearance);
        stage.setEquipment(latest.current.equipment);
        stage.resize(host.clientWidth, host.clientHeight);
        ro = new ResizeObserver(() => stage.resize(host.clientWidth, host.clientHeight));
        ro.observe(host);
        setMode('stage');
      } catch (err) {
        console.warn('[creator] 3D preview unavailable, using portrait fallback', err);
        if (!disposed) setMode('fallback');
      }
    })();
    return () => {
      disposed = true;
      boundCanvas?.removeEventListener('webglcontextlost', onContextLost);
      ro?.disconnect();
      stageRef.current?.dispose();
      stageRef.current = null;
    };
  }, []);

  useEffect(() => {
    stageRef.current?.setAppearance(appearance);
  }, [appearance]);
  useEffect(() => {
    stageRef.current?.setEquipment(equipment);
  }, [equipment]);

  return (
    <div className="cc-stage" data-preview-mode={mode} style={stageVars(appearance)}>
      <div className="cc-stage__glow" aria-hidden />
      <div className="cc-stage__host" ref={hostRef} />
      {mode === 'stage' ? null : <FallbackFigure appearance={appearance} loading={mode === 'loading'} />}
      <div className="cc-stage__plate">
        <strong>{name || '—'}</strong>
        {subtitle ? <span>{subtitle}</span> : null}
      </div>
      <span className="cc-stage__hint" data-preview-hint>
        <span aria-hidden>⟲</span> {mode === 'stage' ? t('ui.creator.preview.drag') : t('ui.creator.preview.fallback')}
      </span>
    </div>
  );
}

const stageVars = (a: CharacterAppearance) =>
  ({
    '--cc-cloak': a.cloakColor,
    '--cc-accent': a.accentColor,
    '--cc-primary': a.outfitPrimary,
  }) as CSSProperties;

/** Запасное превью: портрет-карта и силуэт (кожа, причёска, одежда, плащ, телосложение и рост) с поворотом мышью. */
function FallbackFigure({ appearance: a, loading }: { appearance: CharacterAppearance; loading: boolean }) {
  const [yaw, setYaw] = useState(-14);
  const drag = useRef<{ x: number; yaw: number } | null>(null);
  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    drag.current = { x: e.clientX, yaw };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    setYaw(Math.max(-55, Math.min(55, drag.current.yaw + (e.clientX - drag.current.x) * 0.4)));
  };
  const onUp = () => {
    drag.current = null;
  };
  const src = portraitUrl(a.portraitId);
  return (
    <div
      className={`cc-fallback ${loading ? 'cc-fallback--loading' : ''}`}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      data-preview-fallback
    >
      {src ? (
        <figure className="cc-fallback__card">
          <img src={src} alt="" draggable={false} />
        </figure>
      ) : null}
      <div className="cc-fallback__figure" style={{ transform: `rotateY(${yaw}deg)` }}>
        <Silhouette a={a} />
      </div>
      <div className="cc-fallback__pedestal" aria-hidden />
    </div>
  );
}

const BUILD: Record<CharacterAppearance['bodyType'], { w: number; shoulders: number }> = {
  athletic: { w: 1, shoulders: 1.06 },
  slim: { w: 0.86, shoulders: 0.9 },
  sturdy: { w: 1.18, shoulders: 1.16 },
};

const SPECIES_SILHOUETTE: Record<string, { h: number; w: number }> = {
  human: { h: 1, w: 1 },
  elf: { h: 1.06, w: 0.91 },
  dwarf: { h: 0.82, w: 1.2 },
  halfling: { h: 0.72, w: 0.88 },
  tiefling: { h: 1.02, w: 0.96 },
  gnome: { h: 0.7, w: 0.9 },
};

function Hair({ a }: { a: CharacterAppearance }) {
  const c = a.hairColor;
  switch (a.hairStyle) {
    case 'bald':
      return null;
    case 'long':
      return (
        <g fill={c}>
          <path d="M70 42 Q100 12 130 42 L136 118 Q120 108 116 70 L84 70 Q80 108 64 118 Z" />
        </g>
      );
    case 'ponytail':
      return (
        <g fill={c}>
          <path d="M70 46 Q100 14 130 46 Q118 34 100 36 Q82 34 70 46 Z" />
          <path d="M126 44 Q150 60 140 100 Q132 80 122 58 Z" />
        </g>
      );
    case 'spiky':
      return (
        <path
          fill={c}
          d="M68 50 L72 30 L82 40 L88 20 L98 36 L106 16 L112 36 L122 22 L124 42 L134 34 L130 52 Q100 36 68 50 Z"
        />
      );
    case 'braid':
      return (
        <g fill={c}>
          <path d="M70 48 Q100 14 130 48 Q100 32 70 48 Z" />
          <circle cx="132" cy="64" r="7" />
          <circle cx="134" cy="78" r="6.5" />
          <circle cx="135" cy="91" r="6" />
          <circle cx="135" cy="103" r="5" />
        </g>
      );
    case 'hood':
      return (
        <path
          fill={a.cloakColor}
          stroke="#0006"
          strokeWidth="1.5"
          d="M62 76 Q60 22 100 18 Q140 22 138 76 L128 80 Q128 40 100 36 Q72 40 72 80 Z"
        />
      );
    default:
      return <path fill={c} d="M70 50 Q100 14 130 50 Q124 38 100 38 Q78 38 70 50 Z" />;
  }
}

function Silhouette({ a }: { a: CharacterAppearance }) {
  const b = BUILD[a.bodyType];
  const sp = SPECIES_SILHOUETTE[a.speciesId ?? 'human'] ?? { h: 1, w: 1 };
  const sx = b.w * sp.w;
  const sh = b.shoulders;
  const isRobe = a.outfitStyle === 'robe';
  const isHeavy = a.outfitStyle === 'heavy';
  const isTiefling = a.speciesId === 'tiefling';
  const isDwarf = a.speciesId === 'dwarf';
  const pointedEars = a.speciesId === 'elf' || a.speciesId === 'gnome' || a.speciesId === 'halfling';
  return (
    <svg viewBox="0 0 200 330" role="img" aria-hidden style={{ height: `${Math.round(a.heightScale * sp.h * 100)}%` }}>
      <defs>
        <linearGradient id="cc-cloak-g" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={a.cloakColor} />
          <stop offset="1" stopColor={a.cloakColor} stopOpacity="0.55" />
        </linearGradient>
      </defs>
      <g transform={`translate(100 0) scale(${sx} 1) translate(-100 0)`}>
        {/* плащ */}
        <path fill="url(#cc-cloak-g)" d={`M${100 - 40 * sh} 92 L${100 + 40 * sh} 92 L150 296 Q100 310 50 296 Z`} />
        {isTiefling ? (
          <path
            d="M112 204 Q158 214 152 262 Q148 286 164 294"
            fill="none"
            stroke={a.skinTone}
            strokeWidth="7"
            strokeLinecap="round"
          />
        ) : null}
        {/* ноги */}
        <rect x="80" y="214" width="17" height="86" rx="6" fill={a.outfitSecondary} />
        <rect x="103" y="214" width="17" height="86" rx="6" fill={a.outfitSecondary} />
        <rect x="76" y="292" width="23" height="12" rx="5" fill="#21170f" />
        <rect x="101" y="292" width="23" height="12" rx="5" fill="#21170f" />
        {/* руки */}
        <rect x={100 - 46 * sh} y="98" width="15" height="92" rx="7" fill={a.outfitPrimary} />
        <rect x={100 + 46 * sh - 15} y="98" width="15" height="92" rx="7" fill={a.outfitPrimary} />
        <circle cx={100 - 46 * sh + 7.5} cy="194" r="7" fill={a.skinTone} />
        <circle cx={100 + 46 * sh - 7.5} cy="194" r="7" fill={a.skinTone} />
        {/* корпус / мантия / броня */}
        {isRobe ? (
          <path
            fill={a.outfitPrimary}
            d={`M${100 - 34 * sh} 92 Q100 84 ${100 + 34 * sh} 92 L140 286 Q100 298 60 286 Z`}
          />
        ) : (
          <path
            fill={a.outfitPrimary}
            d={`M${100 - 34 * sh} 92 Q100 84 ${100 + 34 * sh} 92 L126 220 Q100 228 74 220 Z`}
          />
        )}
        <path
          fill={a.outfitSecondary}
          opacity="0.55"
          d={isRobe ? 'M92 94 L108 94 L118 286 L82 286 Z' : 'M94 94 L106 94 L110 218 L90 218 Z'}
        />
        {isHeavy ? (
          <>
            <ellipse cx={100 - 38 * sh} cy="100" rx="16" ry="11" fill={a.accentColor} opacity="0.92" />
            <ellipse cx={100 + 38 * sh} cy="100" rx="16" ry="11" fill={a.accentColor} opacity="0.92" />
          </>
        ) : null}
        <rect x="74" y="166" width="52" height="9" rx="3" fill={a.accentColor} />
        <rect x="95" y="164" width="10" height="13" rx="2" fill="#fff6" />
        <path fill={a.accentColor} d={`M${100 - 34 * sh} 92 L${100 - 22 * sh} 104 L100 96 Z`} opacity="0.9" />
        <path fill={a.accentColor} d={`M${100 + 34 * sh} 92 L${100 + 22 * sh} 104 L100 96 Z`} opacity="0.9" />
      </g>
      {/* шея и голова */}
      <rect x="92" y="76" width="16" height="18" rx="5" fill={a.skinTone} />
      {pointedEars ? (
        <g fill={a.skinTone}>
          <path d="M74 52 L50 42 L72 66 Z" />
          <path d="M126 52 L150 42 L128 66 Z" />
        </g>
      ) : null}
      <ellipse cx="100" cy="56" rx="28" ry="31" fill={a.skinTone} />
      <ellipse cx="90" cy="60" rx="3" ry="4" fill="#241a12" />
      <ellipse cx="110" cy="60" rx="3" ry="4" fill="#241a12" />
      <path d="M93 74 Q100 78 107 74" stroke="#7a3b3b" strokeWidth="2" fill="none" strokeLinecap="round" />
      {isDwarf ? <path fill={a.hairColor} d="M76 66 Q100 84 124 66 L118 122 Q100 138 82 122 Z" /> : null}
      <Hair a={a} />
      {isTiefling ? (
        <g fill="#422624" stroke="#1e1210" strokeWidth="1.5">
          <path d="M84 32 Q68 12 76 2 Q78 16 92 26 Z" />
          <path d="M116 32 Q132 12 124 2 Q122 16 108 26 Z" />
        </g>
      ) : null}
    </svg>
  );
}
