/**
 * Экран броска (проверка в диалоге): настоящий физический 3D-икосаэдр d20 на `<canvas>` с гранями,
 * золотыми рёбрами, броском с отскоком и плавным затуханием точно на грань `roll.kept`.
 * Поддерживает две кости при преимуществе/помехе. Без спойлеров во время полёта и без отладочных ID.
 */
import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PortraitImg } from '../components/Art';
import { Btn } from '../components/Bits';
import { Glyph } from '../components/Glyph';
import { useSessionValue, useUi, useUiState } from '../context';
import { useT } from '../i18n/useT';
import { useTip } from '../tooltip/useTip';
import type { SlotProps } from '../types';

export const ROLL_ANIM_MS = 1150;

type Vec3 = readonly [number, number, number];
type Mat3 = readonly [number, number, number, number, number, number, number, number, number];

interface IcoFace {
  verts: readonly [number, number, number];
  value: number;
  normal: Vec3;
  center: Vec3;
  right: Vec3;
  up: Vec3;
  /** Матрица, поворачивающая грань ровно на зрителя (+Z) вершиной вверх (+Y). */
  align: Mat3;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (v: Vec3): Vec3 => {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
};
const mulMatVec = (m: Mat3, v: Vec3): Vec3 => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
const mulMat = (a: Mat3, b: Mat3): Mat3 => [
  a[0] * b[0] + a[1] * b[3] + a[2] * b[6],
  a[0] * b[1] + a[1] * b[4] + a[2] * b[7],
  a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
  a[3] * b[0] + a[4] * b[3] + a[5] * b[6],
  a[3] * b[1] + a[4] * b[4] + a[5] * b[7],
  a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
  a[6] * b[0] + a[7] * b[3] + a[8] * b[6],
  a[6] * b[1] + a[7] * b[4] + a[8] * b[7],
  a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
];
const rotXYZ = (ax: number, ay: number, az: number): Mat3 => {
  const cx = Math.cos(ax);
  const sx = Math.sin(ax);
  const cy = Math.cos(ay);
  const sy = Math.sin(ay);
  const cz = Math.cos(az);
  const sz = Math.sin(az);
  const rx: Mat3 = [1, 0, 0, 0, cx, -sx, 0, sx, cx];
  const ry: Mat3 = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
  const rz: Mat3 = [cz, -sz, 0, sz, cz, 0, 0, 0, 1];
  return mulMat(rz, mulMat(ry, rx));
};

/** Геометрия правильного икосаэдра с 20 гранями и сбалансированной нумерацией (противоположные дают 21). */
function buildIcosahedron(): { verts: Vec3[]; faces: IcoFace[] } {
  const phi = (1 + Math.sqrt(5)) / 2;
  const rawVerts: Vec3[] = [
    [-1, phi, 0],
    [1, phi, 0],
    [-1, -phi, 0],
    [1, -phi, 0],
    [0, -1, phi],
    [0, 1, phi],
    [0, -1, -phi],
    [0, 1, -phi],
    [phi, 0, -1],
    [phi, 0, 1],
    [-phi, 0, -1],
    [-phi, 0, 1],
  ];
  const verts = rawVerts.map(norm);
  const rawFaces: [number, number, number][] = [
    [0, 11, 5],
    [0, 5, 1],
    [0, 1, 7],
    [0, 7, 10],
    [0, 10, 11],
    [1, 5, 9],
    [5, 11, 4],
    [11, 10, 2],
    [10, 7, 6],
    [7, 1, 8],
    [3, 9, 4],
    [3, 4, 2],
    [3, 2, 6],
    [3, 6, 8],
    [3, 8, 9],
    [4, 9, 5],
    [2, 4, 11],
    [6, 2, 10],
    [8, 6, 7],
    [9, 8, 1],
  ];

  // Нумеруем пары противоположных граней так, чтобы сумма напротив всегда была 21.
  const normals = rawFaces.map(([a, b, c]) => {
    const va = verts[a] as Vec3;
    const vb = verts[b] as Vec3;
    const vc = verts[c] as Vec3;
    return norm([(va[0] + vb[0] + vc[0]) / 3, (va[1] + vb[1] + vc[1]) / 3, (va[2] + vb[2] + vc[2]) / 3]);
  });
  const values = new Array<number>(20).fill(0);
  const order = [20, 14, 8, 18, 12, 6, 16, 10, 4, 2];
  let nextPair = 0;
  for (let i = 0; i < 20; i++) {
    if (values[i] !== 0) continue;
    let opp = i;
    let bestDot = 1;
    for (let j = i + 1; j < 20; j++) {
      if (values[j] !== 0) continue;
      const d = dot(normals[i] as Vec3, normals[j] as Vec3);
      if (d < bestDot) {
        bestDot = d;
        opp = j;
      }
    }
    const v = order[nextPair++] ?? i + 1;
    values[i] = v;
    values[opp] = 21 - v;
  }

  const faces: IcoFace[] = rawFaces.map(([a, b, c], idx) => {
    const va = verts[a] as Vec3;
    const vb = verts[b] as Vec3;
    const vc = verts[c] as Vec3;
    const center: Vec3 = [(va[0] + vb[0] + vc[0]) / 3, (va[1] + vb[1] + vc[1]) / 3, (va[2] + vb[2] + vc[2]) / 3];
    const normal = norm(center);
    // Упорядочим вершины против часовой стрелки снаружи.
    const winding = dot(cross(sub(vb, va), sub(vc, va)), normal);
    const ordered: readonly [number, number, number] = winding >= 0 ? [a, b, c] : [a, c, b];
    const apex = verts[ordered[0]] as Vec3;
    const toApex = sub(apex, center);
    const proj = dot(toApex, normal);
    const up = norm([toApex[0] - proj * normal[0], toApex[1] - proj * normal[1], toApex[2] - proj * normal[2]]);
    const right = norm(cross(up, normal));
    // Ортонормированная матрица выравнивания: (right, up, normal) -> (X, Y, Z)
    const align: Mat3 = [right[0], right[1], right[2], up[0], up[1], up[2], normal[0], normal[1], normal[2]];
    return { verts: ordered, value: values[idx] ?? idx + 1, normal, center, right, up, align };
  });

  return { verts, faces };
}

const ICO = buildIcosahedron();
const FACE_BY_VALUE = new Map<number, IcoFace>(ICO.faces.map((f) => [f.value, f]));

/** Детерминированный псевдослучайный хеш строки для уникальной траектории каждого броска. */
function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

const LIGHT_KEY = norm([-0.42, 0.72, 0.85]);
const LIGHT_RIM = norm([0.62, -0.44, 0.45]);

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

/** Отрисовка 3D-икосаэдра d20 на 2D-canvas для конкретного угла, отскока и состояния. */
function drawIcosahedron(
  ctx: CanvasRenderingContext2D,
  size: number,
  rot: Mat3,
  offsetX: number,
  bounceY: number,
  targetValue: number,
  settled: boolean,
  crit: 'nat20' | 'nat1' | undefined,
  dropped: boolean,
) {
  ctx.clearRect(0, 0, size, size);
  const cx = size * 0.5 + offsetX;
  const cy = size * 0.52 - bounceY;
  const radius = size * 0.37;
  const fov = 3.7;

  // Мягкая тень на сукне, сжимающаяся и темнеющая при касании поверхности.
  const shadowScale = Math.max(0.55, 1 - bounceY / (size * 0.42));
  const shadowAlpha = Math.max(0.16, 0.52 * shadowScale) * (dropped ? 0.5 : 1);
  ctx.save();
  ctx.translate(cx, size * 0.86);
  ctx.scale(1, 0.32);
  const shGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, radius * 1.05 * shadowScale);
  shGrad.addColorStop(0, `rgba(6, 3, 1, ${shadowAlpha})`);
  shGrad.addColorStop(0.65, `rgba(10, 6, 3, ${shadowAlpha * 0.45})`);
  shGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = shGrad;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.05 * shadowScale, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Сияние крита / провала позади кости (ТОЛЬКО после приземления!).
  if (settled && crit && !dropped) {
    ctx.save();
    const glow = ctx.createRadialGradient(cx, cy, radius * 0.3, cx, cy, radius * 1.38);
    if (crit === 'nat20') {
      glow.addColorStop(0, 'rgba(255, 224, 128, 0.55)');
      glow.addColorStop(0.5, 'rgba(236, 185, 76, 0.25)');
      glow.addColorStop(1, 'rgba(236, 185, 76, 0)');
    } else {
      glow.addColorStop(0, 'rgba(228, 62, 56, 0.52)');
      glow.addColorStop(0.55, 'rgba(156, 24, 24, 0.22)');
      glow.addColorStop(1, 'rgba(156, 24, 24, 0)');
    }
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 1.38, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const project = (v: Vec3): [number, number] => {
    const persp = fov / (fov - v[2]);
    return [cx + v[0] * radius * persp, cy - v[1] * radius * persp];
  };

  const rotVerts = ICO.verts.map((v) => mulMatVec(rot, v));
  const projVerts = rotVerts.map(project);

  // Сортируем видимые грани по глубине (painter's algorithm).
  const visible: { face: IcoFace; n: Vec3; depth: number }[] = [];
  for (const face of ICO.faces) {
    const n = mulMatVec(rot, face.normal);
    if (n[2] <= -0.05) continue;
    const va = rotVerts[face.verts[0]] as Vec3;
    const vb = rotVerts[face.verts[1]] as Vec3;
    const vc = rotVerts[face.verts[2]] as Vec3;
    visible.push({ face, n, depth: (va[2] + vb[2] + vc[2]) / 3 });
  }
  visible.sort((a, b) => a.depth - b.depth);

  for (const { face, n } of visible) {
    const [ia, ib, ic] = face.verts;
    const p0 = projVerts[ia] as [number, number];
    const p1 = projVerts[ib] as [number, number];
    const p2 = projVerts[ic] as [number, number];

    const key = Math.max(0, dot(n, LIGHT_KEY));
    const rim = Math.max(0, dot(n, LIGHT_RIM));
    const spec = Math.max(0, n[2]) ** 5 * 0.28;
    const isTargetFront = settled && face.value === targetValue && n[2] > 0.72;

    // Оттенок кованого обсидиана и античной бронзы (или золота/багрянца на крите после приземления).
    let rBase = 34;
    let gBase = 24;
    let bBase = 17;
    if (dropped) {
      rBase = 26;
      gBase = 22;
      bBase = 20;
    } else if (isTargetFront && crit === 'nat20') {
      rBase = 78;
      gBase = 55;
      bBase = 22;
    } else if (isTargetFront && crit === 'nat1') {
      rBase = 74;
      gBase = 18;
      bBase = 18;
    } else if (isTargetFront) {
      rBase = 52;
      gBase = 37;
      bBase = 23;
    }

    const r = clampByte(rBase + key * 58 + rim * 24 + spec * 76);
    const g = clampByte(gBase + key * 42 + rim * 16 + spec * 56);
    const b = clampByte(bBase + key * 24 + rim * 8 + spec * 30);

    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1]);
    ctx.lineTo(p1[0], p1[1]);
    ctx.lineTo(p2[0], p2[1]);
    ctx.closePath();
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    ctx.fill();

    // Кованая золотая фаска рёбер.
    const edgeAlpha = dropped ? 0.35 : 0.45 + key * 0.5;
    if (!dropped && isTargetFront && crit === 'nat20') {
      ctx.strokeStyle = `rgba(255, 232, 146, ${Math.min(1, edgeAlpha + 0.25)})`;
      ctx.lineWidth = 2.1;
    } else if (!dropped && isTargetFront && crit === 'nat1') {
      ctx.strokeStyle = `rgba(244, 104, 96, ${Math.min(1, edgeAlpha + 0.22)})`;
      ctx.lineWidth = 2.1;
    } else {
      ctx.strokeStyle = `rgba(236, 197, 120, ${edgeAlpha})`;
      ctx.lineWidth = isTargetFront ? 1.85 : 1.15;
    }
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Аффинно-спроецированная цифра грани прямо в плоскости треугольника.
    if (n[2] > 0.14) {
      const c3 = mulMatVec(rot, face.center);
      const r3 = mulMatVec(rot, face.right);
      const u3 = mulMatVec(rot, face.up);
      const c2 = project(c3);
      const span = 0.36;
      const rx2 = project([c3[0] + r3[0] * span, c3[1] + r3[1] * span, c3[2] + r3[2] * span]);
      const uy2 = project([c3[0] - u3[0] * span, c3[1] - u3[1] * span, c3[2] - u3[2] * span]);
      const dxx = (rx2[0] - c2[0]) / 24;
      const dxy = (rx2[1] - c2[1]) / 24;
      const dyx = (uy2[0] - c2[0]) / 24;
      const dyy = (uy2[1] - c2[1]) / 24;

      ctx.save();
      ctx.transform(dxx, dxy, dyx, dyy, c2[0], c2[1]);
      const textAlpha = Math.min(1, Math.max(0.18, (n[2] - 0.12) * 1.4)) * (dropped ? 0.55 : 1);
      ctx.font = '800 22px "Cormorant Garamond", "Golos Text", Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = `rgba(10, 6, 3, ${textAlpha * 0.85})`;
      const label = String(face.value);
      ctx.fillText(label, 0.8, 1.4);
      if (!dropped && isTargetFront && crit === 'nat20') {
        ctx.fillStyle = `rgba(255, 244, 184, ${textAlpha})`;
      } else if (!dropped && isTargetFront && crit === 'nat1') {
        ctx.fillStyle = `rgba(255, 166, 158, ${textAlpha})`;
      } else {
        ctx.fillStyle = `rgba(255, 241, 206, ${textAlpha})`;
      }
      ctx.fillText(label, 0, 0.5);
      // Точка под 6 и 9 для безошибочного чтения в любом положении.
      if (face.value === 6 || face.value === 9) {
        ctx.beginPath();
        ctx.arc(0, 12.2, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/**
 * 3D-кость d20 на `<canvas>` с физическим вращением, отскоком и точным приземлением на `face`.
 */
export function D20(props: {
  face: number;
  state: 'rolling' | 'kept' | 'dropped';
  crit?: 'nat20' | 'nat1';
  rollKey?: string;
  size?: number;
  instant?: boolean;
}) {
  const size = props.size ?? 168;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const targetVal = Math.max(1, Math.min(20, Math.round(props.face)));
  const settled = props.state !== 'rolling';
  const dropped = props.state === 'dropped';
  const crit = settled ? props.crit : undefined;
  const rollKey = props.rollKey ?? String(targetVal);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const targetFace = FACE_BY_VALUE.get(targetVal) ?? (ICO.faces[0] as IcoFace);
    if (props.instant || settled) {
      drawIcosahedron(ctx, size, targetFace.align, 0, 0, targetVal, true, crit, dropped);
      return;
    }

    const s1 = hashSeed(`${rollKey}:x`);
    const s2 = hashSeed(`${rollKey}:y`);
    const s3 = hashSeed(`${rollKey}:z`);
    const dirX = s1 > 0.5 ? 1 : -1;
    const dirY = s2 > 0.5 ? 1 : -1;
    const dirZ = s3 > 0.5 ? 1 : -1;
    const totalPitch = dirX * (Math.PI * 2 * (4 + Math.floor(s1 * 2)) + 1.65);
    const totalYaw = dirY * (Math.PI * 2 * (3 + Math.floor(s2 * 2)) + 2.15);
    const totalRoll = dirZ * (Math.PI * 2 * (2 + Math.floor(s3 * 2)) + 1.25);
    const slideStart = (s1 - 0.5) * size * 0.34;

    const start = performance.now();
    let raf = 0;

    const renderFrame = (now: number) => {
      const p = Math.min(1, (now - start) / ROLL_ANIM_MS);
      const decay = (1 - p) ** 3.8;
      const wobble = p > 0.66 && p < 1 ? Math.sin((p - 0.66) * Math.PI * 9) * (1 - p) ** 1.4 * 0.24 : 0;
      const ax = decay * totalPitch + wobble;
      const ay = decay * totalYaw - wobble * 0.65;
      const az = decay * totalRoll + wobble * 0.3;
      const rot = mulMat(rotXYZ(ax, ay, az), targetFace.align);
      const bounceY = Math.abs(Math.sin(p * Math.PI * 3)) * (1 - p) ** 1.7 * (size * 0.21);
      const offsetX = (1 - p) ** 2.6 * slideStart;
      drawIcosahedron(ctx, size, rot, offsetX, bounceY, targetVal, p >= 1, undefined, false);
      if (p < 1) {
        raf = requestAnimationFrame(renderFrame);
      }
    };

    raf = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(raf);
  }, [targetVal, settled, dropped, crit, rollKey, size, props.instant]);

  return (
    <span
      className={`lp-d20 is-${props.state} ${crit ? `is-${crit}` : ''}`}
      data-d20-canvas=""
      data-face={settled ? targetVal : undefined}
      style={{ '--d20-size': `${size}px` } as CSSProperties}
    >
      <canvas ref={canvasRef} className="lp-d20__canvas" width={size} height={size} aria-hidden />
      {settled ? <span className="lp-d20__sr">{targetVal}</span> : null}
    </span>
  );
}

/** Таймер завершения 3D-броска без спойлеров во время вращения; позволяет досрочно пропустить анимацию. */
function useRollSettled(key: string, instant: boolean): [boolean, () => void] {
  const [settledKey, setSettledKey] = useState('');
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (instant || !key) {
      setSettledKey(key);
      return;
    }
    setSettledKey('');
    const timer = setTimeout(() => {
      timerRef.current = undefined;
      setSettledKey(key);
    }, ROLL_ANIM_MS);
    timerRef.current = timer;
    return () => {
      clearTimeout(timer);
      if (timerRef.current === timer) timerRef.current = undefined;
    };
  }, [key, instant]);
  const skip = useCallback(() => {
    if (timerRef.current !== undefined) {
      clearTimeout(timerRef.current);
      timerRef.current = undefined;
    }
    setSettledKey(key);
  }, [key]);
  return [instant || settledKey === key, skip];
}

export function RollView(_: SlotProps) {
  const { send, mobile, store } = useUi();
  const reducedMotion = useUiState((s) => s.settings.reducedMotion);
  const t = useT();
  const r = useSessionValue((vm) => vm.pendingRoll());
  const who = useSessionValue((vm) => (r ? vm.portrait(r.who) : null), undefined, [r?.who]);
  const inspTip = useTip({ kind: 'rule', id: 'heroicInspiration' });
  const instant = reducedMotion || prefersReducedMotion() || !r;
  const [done, skip] = useRollSettled(r?.id ?? '', instant);
  const advance = useCallback(
    (id: string) => {
      if (!r || r.id !== id) return;
      if (!done) skip();
      else if (r.canContinue) send({ t: 'dialogueContinue' });
    },
    [r, done, skip, send],
  );
  useLayoutEffect(() => {
    store.advanceRoll = advance;
    return () => {
      delete store.advanceRoll;
    };
  }, [store, advance]);
  if (!r) return null;
  const roll = r.roll;
  const bonus = roll.total - roll.kept;
  const good = r.success;
  const outcome =
    roll.outcome === 'critSuccess'
      ? 'critSuccess'
      : roll.outcome === 'critFailure'
        ? 'critFailure'
        : good
          ? 'success'
          : 'failure';
  const whoName = t(r.whoName);
  const dual = roll.d20.length > 1;
  const keptIdx = roll.d20.indexOf(roll.kept);

  return (
    <div className="lp-rollview-wrap">
      <section
        className={`lp-rollview lp-frame ${
          done
            ? `${good ? 'is-success' : 'is-failure'} ${
                outcome === 'critSuccess' ? 'is-nat20' : outcome === 'critFailure' ? 'is-nat1' : ''
              }`
            : 'is-rolling'
        }`}
        data-roll-state={done ? outcome : 'rolling'}
      >
        <header className="lp-rollview__head">
          <div className="lp-rollview__kind">{t(`ui.roll.title.${r.kind}`)}</div>
          <h2 className="lp-title lp-rollview__label">{t(r.label)}</h2>
          <div className="lp-rollview__who">
            {who ? (
              <span className="lp-rollview__avatar lp-portrait-frame">
                <PortraitImg portrait={who.portrait} name={whoName} />
              </span>
            ) : null}
            {t('ui.roll.who', { who: whoName })}
          </div>
        </header>
        <div className="lp-rollview__stage">
          <div className="lp-rollview__dc">
            <span className="lp-rollview__dcnum lp-num">{r.dc}</span>
            <span className="lp-rollview__dclabel">{t('ui.roll.dcLabel')}</span>
          </div>
          <div className={`lp-rollview__dice ${dual ? 'is-dual' : ''}`}>
            {dual ? (
              roll.d20.map((d, i) => {
                const isKept = i === keptIdx;
                const dieCrit = done && isKept ? (d === 20 ? 'nat20' : d === 1 ? 'nat1' : undefined) : undefined;
                return (
                  <D20
                    // biome-ignore lint/suspicious/noArrayIndexKey: кости броска в порядке выпадения
                    key={`${r.id}-${i}`}
                    face={d}
                    state={!done ? 'rolling' : isKept ? 'kept' : 'dropped'}
                    rollKey={`${r.id}-${i}`}
                    size={136}
                    instant={instant}
                    {...(dieCrit ? { crit: dieCrit } : {})}
                  />
                );
              })
            ) : (
              <D20
                key={r.id}
                face={roll.kept}
                state={done ? 'kept' : 'rolling'}
                rollKey={r.id}
                size={176}
                instant={instant}
                {...(done && roll.kept === 20
                  ? { crit: 'nat20' as const }
                  : done && roll.kept === 1
                    ? { crit: 'nat1' as const }
                    : {})}
              />
            )}
          </div>
          <div className="lp-rollview__chance">
            <span className="lp-rollview__chancenum lp-num">{t.pct(r.chance)}</span>
            <span className="lp-rollview__chancelabel">{t('ui.roll.chanceLabel')}</span>
          </div>
        </div>
        {r.mode !== 'normal' ? <div className="lp-rollview__mode">{t(`ui.roll.mode.${r.mode}`)}</div> : null}
        <ul className="lp-rollview__bonuses">
          {r.bonuses.map((b, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: слагаемые броска статичны
            <li key={i}>
              <span>{t(b.label)}</span>
              <b className="lp-num">
                {t.signed(b.value)}
                {b.dice ? <small> {b.dice}</small> : null}
              </b>
            </li>
          ))}
        </ul>
        <div
          className={`lp-rollview__result ${done ? 'is-shown' : 'is-pending'}`}
          style={{ '--roll-bonus': bonus } as CSSProperties}
        >
          <span className="lp-rollview__sum lp-num">
            {done ? (
              <>
                {roll.kept} {t.signed(bonus)} = <b>{roll.total}</b>
              </>
            ) : (
              <span className="lp-rollview__pending-sum">d20 {t.signed(bonus)}</span>
            )}
          </span>
          <span className="lp-rollview__vs">{t('ui.combatLog.vs.DC', { n: r.dc })}</span>
          <span className={`lp-rollview__outcome lp-title ${done ? `is-${outcome}` : 'is-rolling'}`}>
            {done ? t(`ui.roll.${outcome}`) : t('ui.roll.rolling')}
          </span>
        </div>
        <footer className="lp-rollview__actions">
          <span {...(mobile && done && r.canUseInspiration ? {} : inspTip)}>
            <Btn
              variant="ghost"
              disabled={!done || !r.canUseInspiration}
              onClick={() => send({ t: 'useInspiration' })}
              className="lp-rollview__insp"
            >
              <Glyph name="inspiration" />
              {r.rerolled ? t('ui.roll.rerolled') : t('ui.roll.inspiration')}
            </Btn>
          </span>
          <Btn
            variant="primary"
            className={`lp-rollview__primary ${done ? 'is-continue' : 'is-skipping'}`}
            disabled={done && !r.canContinue}
            onClick={() => advance(r.id)}
            hotkey={done ? 'Space' : undefined}
          >
            {done ? t('ui.roll.continue') : t('ui.roll.skip')}
          </Btn>
        </footer>
      </section>
    </div>
  );
}
