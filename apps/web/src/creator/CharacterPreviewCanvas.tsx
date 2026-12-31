/** Live turntable with a draggable silhouette when WebGL is unavailable. */
import type { CharacterAppearance, CharacterDraft } from '@luprodo/game';
import type { Translate } from '@luprodo/ui';
import { useEffect, useRef, useState } from 'react';
import { portraitUrl } from '../content';
import type { createAtelier } from './atelierStage';
import { creatorLabel } from './creatorLabels';

type Equipment = CharacterDraft['equipment'];

type PreviewStage = ReturnType<typeof createAtelier>;

export type PreviewMode = 'loading' | 'stage' | 'fallback';

export function hasWebGL(): boolean {
  if (typeof window === 'undefined') return false;
  return typeof window.WebGL2RenderingContext === 'function' || typeof window.WebGLRenderingContext === 'function';
}

export function previewDrag(rotate: (delta: number) => void) {
  let drag: { pointerId: number; clientX: number } | null = null;
  const end = ({ pointerId }: Pick<PointerEvent, 'pointerId'>) => {
    if (drag?.pointerId === pointerId) drag = null;
  };
  return {
    onPointerDown({
      pointerId,
      clientX,
      currentTarget,
    }: Pick<PointerEvent, 'pointerId' | 'clientX'> & {
      currentTarget: Pick<Element, 'setPointerCapture'>;
    }) {
      if (drag) return;
      currentTarget.setPointerCapture(pointerId);
      drag = { pointerId, clientX };
    },
    onPointerMove({ pointerId, clientX }: Pick<PointerEvent, 'pointerId' | 'clientX'>) {
      if (drag?.pointerId !== pointerId) return;
      rotate((clientX - drag.clientX) * 0.012);
      drag.clientX = clientX;
    },
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: end,
  };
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
  const stageRef = useRef<PreviewStage>(null);
  const [yaw, setYaw] = useState(-14);
  const rotate = (delta: number) => {
    if (stageRef.current) stageRef.current.rotate(delta);
    else setYaw((y) => Math.max(-55, Math.min(55, y + delta * 55)));
  };
  const [drag] = useState(() => previewDrag(rotate));
  const latest = useRef({ appearance, equipment });
  latest.current = { appearance, equipment };
  const [mode, setMode] = useState<PreviewMode>('loading');

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let ro: ResizeObserver | undefined;
    let boundCanvas: HTMLCanvasElement | null = null;
    const release = () => {
      ro?.disconnect();
      ro = undefined;
      boundCanvas?.removeEventListener('webglcontextlost', onContextLost);
      boundCanvas = null;
      const stage = stageRef.current;
      stageRef.current = null;
      stage?.dispose();
    };
    function onContextLost(e: Event) {
      e.preventDefault();
      if (disposed) return;
      release();
      setMode('fallback');
    }
    if (!hasWebGL()) {
      setMode('fallback');
      return;
    }
    // The running stage pauses its own loop. Don't allocate a new WebGL
    // context at all while the page is hidden (including during import).
    const start = async () => {
      if (disposed || document.hidden) return;
      document.removeEventListener('visibilitychange', start);
      try {
        const { createAtelier } = await import('./atelierStage');
        if (disposed) return;
        if (document.hidden) return document.addEventListener('visibilitychange', start);
        const { appearance: initial, equipment: eq } = latest.current;
        const stage = createAtelier(host, initial, eq);
        const canvas = host.querySelector('canvas');
        if (!stage || !canvas) {
          stage?.dispose();
          setMode('fallback');
          return;
        }
        stageRef.current = stage;
        boundCanvas = canvas;
        canvas.addEventListener('webglcontextlost', onContextLost);
        ro = new ResizeObserver(() => {
          if (stageRef.current === stage) stage.resize(host.clientWidth, host.clientHeight);
        });
        ro.observe(host);
        setMode('stage');
      } catch (err) {
        if (disposed) return;
        release();
        console.warn('[creator] 3D preview unavailable, using portrait fallback', err);
        setMode('fallback');
      }
    };
    if (document.hidden) document.addEventListener('visibilitychange', start);
    else void start();
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', start);
      release();
    };
  }, []);

  useEffect(() => {
    stageRef.current?.setAppearance(appearance);
  }, [appearance]);
  useEffect(() => {
    stageRef.current?.setEquipment(equipment);
  }, [equipment]);

  return (
    <div className="cc-stage" data-preview-mode={mode}>
      <div className="cc-stage__glow" aria-hidden />
      <div className="cc-stage__host" ref={hostRef} {...drag}>
        {mode !== 'stage' && (
          <div className="cc-fallback" data-preview-fallback>
            <div className="cc-fallback__figure" style={{ transform: `rotateY(${yaw}deg)` }}>
              <Silhouette a={appearance} />
            </div>
          </div>
        )}
      </div>
      <div className="cc-stage__plate">
        <strong>{name || '—'}</strong>
        {subtitle ? <span>{subtitle}</span> : null}
      </div>
      <div className="cc-turn">
        <button type="button" aria-label={creatorLabel(t, 'left')} onClick={() => rotate(-Math.PI / 4)}>
          ↶
        </button>
        <img alt="" src={portraitUrl(appearance.portraitId)} draggable={false} />
        <button type="button" aria-label={creatorLabel(t, 'right')} onClick={() => rotate(Math.PI / 4)}>
          ↷
        </button>
      </div>
      <span className="cc-stage__hint" data-preview-hint>
        {mode === 'stage' ? t('ui.creator.preview.drag') : t('ui.creator.preview.fallback')}
      </span>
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
  dragonborn: { h: 1.1, w: 1.12 },
  goliath: { h: 1.17, w: 1.26 },
  orc: { h: 1.07, w: 1.2 },
  aasimar: { h: 1.05, w: 0.97 },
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
      return (
        <path
          fill={c}
          d="M70 60 Q61 29 85 23 L78 18 Q106 8 121 24 Q138 33 130 62 L118 39 L112 49 L91 34 L95 43 L80 38 Z"
        />
      );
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
        {a.cloakStyle !== 'none' && (
          <path fill="url(#cc-cloak-g)" d={`M${100 - 40 * sh} 92 L${100 + 40 * sh} 92 L150 296 Q100 310 50 296 Z`} />
        )}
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
      <g fill={a.eyeColor ?? '#241a12'} stroke="#241a12">
        <ellipse cx="90" cy="60" rx="3" ry="4" />
        <ellipse cx="110" cy="60" rx="3" ry="4" />
      </g>
      <path d="M93 74 Q100 78 107 74" stroke="#7a3b3b" strokeWidth="2" fill="none" strokeLinecap="round" />
      {isDwarf && a.facialHair !== 'none' ? (
        <path fill={a.hairColor} d="M76 66 Q100 84 124 66 L118 122 Q100 138 82 122 Z" />
      ) : null}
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
