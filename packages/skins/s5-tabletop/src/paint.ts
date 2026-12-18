/**
 * Процедурные текстуры «настольной» отделки (холст 2D): плиты двора, кладка, гофрокартон, войлок, бумага,
 * обложки книг, лист персонажа. Всё рисуется детерминированно (mulberry32), один раз при `init`.
 * Цветовые текстуры — sRGB (`colorSpace` выставляется здесь же), рельеф — линейные.
 */
import type { CompiledMap, Creature } from '@luprodo/rules';
import * as THREE from 'three';
import { mulberry32 } from './dice/sim';

type Ctx2D = CanvasRenderingContext2D;

export function makeCanvas(w: number, h: number): { c: HTMLCanvasElement; g: Ctx2D } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d') as Ctx2D;
  return { c, g };
}

export function canvasTexture(
  c: HTMLCanvasElement,
  o: { srgb: boolean; repeat?: boolean; anisotropy?: number },
): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = o.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (o.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = o.anisotropy ?? 8;
  t.needsUpdate = true;
  return t;
}

const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${h.toFixed(1)},${s.toFixed(1)}%,${l.toFixed(1)}%,${a})`;

/** Мелкий шум поверх всего холста (зерно краски/бумаги). */
function grain(g: Ctx2D, w: number, h: number, rnd: () => number, amount: number, cell = 2) {
  const n = makeCanvas(Math.ceil(w / cell), Math.ceil(h / cell));
  const img = n.g.createImageData(n.c.width, n.c.height);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = rnd() < 0.5 ? 0 : 255;
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = Math.floor(rnd() * 255 * amount);
  }
  n.g.putImageData(img, 0, 0);
  g.save();
  g.imageSmoothingEnabled = true;
  g.drawImage(n.c, 0, 0, w, h);
  g.restore();
}

/** Пятна «сухой кисти»: светлые штрихи по камню. */
function drybrush(g: Ctx2D, x: number, y: number, w: number, h: number, rnd: () => number, light: string, n = 4) {
  g.save();
  g.strokeStyle = light;
  g.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    g.lineWidth = 1 + rnd() * 2.5;
    g.globalAlpha = 0.18 + rnd() * 0.25;
    const sx = x + rnd() * w;
    const sy = y + rnd() * h;
    g.beginPath();
    g.moveTo(sx, sy);
    g.lineTo(sx + (rnd() - 0.3) * w * 0.5, sy + (rnd() - 0.5) * h * 0.25);
    g.stroke();
  }
  g.restore();
}

function roundRect(g: Ctx2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.lineTo(x + w - r, y);
  g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r);
  g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r);
  g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}

/** Неровный камень: скруглённый прямоугольник с дрожью вершин. */
function stonePath(g: Ctx2D, x: number, y: number, w: number, h: number, rnd: () => number, j: number) {
  const pts: [number, number][] = [];
  const k = 3;
  for (let i = 0; i <= k; i++) pts.push([x + (w * i) / k, y]);
  for (let i = 1; i <= k; i++) pts.push([x + w, y + (h * i) / k]);
  for (let i = k - 1; i >= 0; i--) pts.push([x + (w * i) / k, y + h]);
  for (let i = k - 1; i >= 1; i--) pts.push([x, y + (h * i) / k]);
  g.beginPath();
  pts.forEach(([px, py], i) => {
    const qx = px + (rnd() - 0.5) * j;
    const qy = py + (rnd() - 0.5) * j;
    if (i === 0) g.moveTo(qx, qy);
    else g.lineTo(qx, qy);
  });
  g.closePath();
}

export interface FloorPaint {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
}

/**
 * Пол двора целиком (32 × 32 м, 64 px/м): плиты известняка, плиты оссуария, тропа и фетровая трава за воротами,
 * мох у стен, трещины и швы картонных планшетов (каждые 8 м). u = x / W, v = 1 − z / D.
 */
export function paintFloor(map: CompiledMap, ppm = 64): FloorPaint {
  const W = map.def.size.w;
  const D = map.def.size.d;
  const pw = Math.round(W * ppm);
  const ph = Math.round(D * ppm);
  const { c, g } = makeCanvas(pw, ph);
  const bumpC = makeCanvas(pw / 2, ph / 2);
  const b = bumpC.g;
  b.scale(0.5, 0.5);
  const rnd = mulberry32(1337);
  const P = (m: number) => m * ppm;

  // Затирка (швы) — тёмная.
  g.fillStyle = '#3b3123';
  g.fillRect(0, 0, pw, ph);
  b.fillStyle = '#202020';
  b.fillRect(0, 0, pw, ph);

  const slabs = map.def.brushes.find((br) => br.id === 'crypt_slabs');
  const inSlabs = (x: number, z: number) =>
    !!slabs && x > slabs.min.x && x < slabs.max.x && z > slabs.min.z && z < slabs.max.z;
  const gateZ = 3.5;

  // Плиты двора рядами.
  let z = gateZ - 0.25;
  while (z < D) {
    const rowH = 0.62 + rnd() * 0.3;
    let x = rnd() * -0.5;
    while (x < W) {
      const w = 0.6 + rnd() * 0.75;
      const cx = x + w / 2;
      const cz = z + rowH / 2;
      if (!inSlabs(cx, cz)) {
        const hue = 38 + rnd() * 10;
        const sat = 28 + rnd() * 16;
        const lit = 52 + rnd() * 14;
        stonePath(g, P(x) + 2, P(z) + 2, P(w) - 4, P(rowH) - 4, rnd, 5);
        g.fillStyle = hsl(hue, sat, lit);
        g.fill();
        // Объём: светлый верх-лево, тёмный низ-право (покраска «по-миниатюрному»).
        const grd = g.createLinearGradient(P(x), P(z), P(x + w), P(z + rowH));
        grd.addColorStop(0, hsl(hue, sat, lit + 10, 0.55));
        grd.addColorStop(0.5, hsl(hue, sat, lit, 0));
        grd.addColorStop(1, hsl(hue - 6, sat, lit - 16, 0.5));
        g.fillStyle = grd;
        g.fill();
        drybrush(g, P(x), P(z), P(w), P(rowH), rnd, '#fff2cc', 3);
        if (rnd() < 0.18) {
          g.strokeStyle = 'rgba(40,30,20,0.7)';
          g.lineWidth = 1.4;
          g.beginPath();
          let px = P(x + w * (0.2 + rnd() * 0.6));
          let py = P(z) + 4;
          g.moveTo(px, py);
          for (let k = 0; k < 4; k++) {
            px += (rnd() - 0.5) * 18;
            py += P(rowH) / 4.5;
            g.lineTo(px, py);
          }
          g.stroke();
        }
        stonePath(b, P(x) + 2, P(z) + 2, P(w) - 4, P(rowH) - 4, rnd, 5);
        const bv = 150 + Math.floor(rnd() * 60);
        b.fillStyle = `rgb(${bv},${bv},${bv})`;
        b.fill();
      }
      x += w;
    }
    z += rowH;
  }

  // Плиты оссуария: крупные тёмные с резной рамкой.
  if (slabs) {
    const sw = (slabs.max.x - slabs.min.x) / 4;
    const sd = (slabs.max.z - slabs.min.z) / 2;
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 2; j++) {
        const x0 = P(slabs.min.x + i * sw) + 3;
        const z0 = P(slabs.min.z + j * sd) + 3;
        const ww = P(sw) - 6;
        const hh = P(sd) - 6;
        roundRect(g, x0, z0, ww, hh, 4);
        g.fillStyle = hsl(30, 8 + rnd() * 6, 38 + rnd() * 6);
        g.fill();
        g.strokeStyle = 'rgba(20,16,12,0.65)';
        g.lineWidth = 3;
        roundRect(g, x0 + 10, z0 + 10, ww - 20, hh - 20, 3);
        g.stroke();
        g.strokeStyle = 'rgba(230,220,190,0.25)';
        g.lineWidth = 1.5;
        roundRect(g, x0 + 12, z0 + 12, ww - 24, hh - 24, 3);
        g.stroke();
        // Знак оссуария: круг с крестом.
        g.strokeStyle = 'rgba(20,16,12,0.55)';
        g.lineWidth = 3;
        g.beginPath();
        g.arc(x0 + ww / 2, z0 + hh / 2, Math.min(ww, hh) * 0.16, 0, Math.PI * 2);
        g.moveTo(x0 + ww / 2, z0 + hh / 2 - Math.min(ww, hh) * 0.26);
        g.lineTo(x0 + ww / 2, z0 + hh / 2 + Math.min(ww, hh) * 0.26);
        g.stroke();
        drybrush(g, x0, z0, ww, hh, rnd, '#e8dcc0', 5);
        roundRect(b, x0, z0, ww, hh, 4);
        b.fillStyle = '#a0a0a0';
        b.fill();
      }
  }

  // За воротами: фетровая «трава» и утоптанная тропа к воротам.
  const outH = P(gateZ - 0.25);
  const turf = g.createLinearGradient(0, 0, 0, outH);
  turf.addColorStop(0, '#4f6b2e');
  turf.addColorStop(1, '#5d7a34');
  g.fillStyle = turf;
  g.fillRect(0, 0, pw, outH);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = hsl(78 + rnd() * 30, 35 + rnd() * 25, 22 + rnd() * 25, 0.55);
    g.fillRect(rnd() * pw, rnd() * outH, 2 + rnd() * 3, 2 + rnd() * 3);
  }
  g.fillStyle = 'rgba(120,96,62,0.9)';
  g.beginPath();
  g.moveTo(P(12.5), 0);
  g.bezierCurveTo(P(13.5), P(1.2), P(14.4), P(2.2), P(14.6), outH);
  g.lineTo(P(17.4), outH);
  g.bezierCurveTo(P(17.6), P(2.2), P(18.6), P(1.2), P(19.8), 0);
  g.closePath();
  g.fill();
  for (let i = 0; i < 500; i++) {
    g.fillStyle = hsl(30 + rnd() * 10, 25, 30 + rnd() * 30, 0.6);
    g.fillRect(P(13 + rnd() * 6), rnd() * outH, 2, 2);
  }
  b.fillStyle = '#707070';
  b.fillRect(0, 0, pw, outH);

  // Мох вдоль стен и в углах + пятна в швах.
  const moss = (mx: number, mz: number, r: number, a: number) => {
    const grd = g.createRadialGradient(P(mx), P(mz), 0, P(mx), P(mz), P(r));
    grd.addColorStop(0, `rgba(78,104,44,${a})`);
    grd.addColorStop(0.6, `rgba(70,96,40,${a * 0.55})`);
    grd.addColorStop(1, 'rgba(70,96,40,0)');
    g.fillStyle = grd;
    g.fillRect(P(mx - r), P(mz - r), P(r * 2), P(r * 2));
    for (let i = 0; i < r * 40; i++) {
      const ang = rnd() * Math.PI * 2;
      const rr = rnd() * r * 0.8;
      g.fillStyle = hsl(80 + rnd() * 25, 40, 25 + rnd() * 22, 0.7);
      g.fillRect(P(mx + Math.cos(ang) * rr), P(mz + Math.sin(ang) * rr), 2, 2);
    }
  };
  for (let i = 0; i < 60; i++) {
    const side = Math.floor(rnd() * 4);
    const t = rnd();
    const [mx, mz] =
      side === 0
        ? [0.6 + rnd() * 1.2, 3.6 + t * 24]
        : side === 1
          ? [31.4 - rnd() * 1.2, 3.6 + t * 24]
          : side === 2
            ? [0.5 + t * 31, 27.3 - rnd() * 0.5]
            : [0.5 + t * 31, 3.7 + rnd() * 1];
    moss(mx, mz, 0.5 + rnd() * 1.1, 0.45 + rnd() * 0.3);
  }
  for (let i = 0; i < 40; i++) moss(2 + rnd() * 28, 4 + rnd() * 23, 0.25 + rnd() * 0.4, 0.35);

  // Швы картонных планшетов (модульная диорама 8 × 8 м).
  g.strokeStyle = 'rgba(25,18,10,0.35)';
  g.lineWidth = 2;
  for (let k = 8; k < W; k += 8) {
    g.beginPath();
    g.moveTo(P(k), outH);
    g.lineTo(P(k), ph);
    g.stroke();
  }
  for (let k = 8; k < D; k += 8) {
    g.beginPath();
    g.moveTo(0, P(k));
    g.lineTo(pw, P(k));
    g.stroke();
  }
  grain(g, pw, ph, rnd, 0.1, 3);
  grain(b, pw, ph, rnd, 0.25, 3);
  return { map: canvasTexture(c, { srgb: true }), bump: canvasTexture(bumpC.c, { srgb: false }) };
}

/** Тайл кладки 2 × 2 м (256 px/м): ряды тёсаных блоков известняка с мхом у шва. */
export function paintBricks(seed = 7, ppm = 192): THREE.CanvasTexture {
  const size = 2 * ppm;
  const { c, g } = makeCanvas(size, size);
  const rnd = mulberry32(seed);
  g.fillStyle = '#3d3326';
  g.fillRect(0, 0, size, size);
  const rows = 6;
  const rh = size / rows;
  for (let r = 0; r < rows; r++) {
    const off = r % 2 ? 0.5 : 0;
    const n = 3;
    for (let k = -1; k <= n; k++) {
      const bw = size / n;
      const x = (k + off) * bw;
      const hue = 36 + rnd() * 10;
      const lit = 50 + rnd() * 14;
      stonePath(g, x + 3, r * rh + 3, bw - 6, rh - 6, rnd, 4);
      g.fillStyle = hsl(hue, 26 + rnd() * 12, lit);
      g.fill();
      const grd = g.createLinearGradient(0, r * rh, 0, (r + 1) * rh);
      grd.addColorStop(0, hsl(hue, 30, lit + 12, 0.5));
      grd.addColorStop(0.35, hsl(hue, 30, lit, 0));
      grd.addColorStop(1, hsl(hue - 8, 30, lit - 18, 0.55));
      g.fillStyle = grd;
      g.fill();
      drybrush(g, x, r * rh, bw, rh, rnd, '#fff3d0', 3);
    }
  }
  // Мох у нижних швов.
  for (let i = 0; i < 160; i++) {
    g.fillStyle = hsl(80 + rnd() * 25, 38, 26 + rnd() * 18, 0.5);
    const r = Math.floor(rnd() * rows);
    g.fillRect(rnd() * size, (r + 1) * rh - 4 - rnd() * 6, 3 + rnd() * 6, 2 + rnd() * 3);
  }
  grain(g, size, size, rnd, 0.1, 2);
  return canvasTexture(c, { srgb: true, repeat: true });
}

/** Торец гофрокартона (крышки стен, борт планшета): слои бумаги и волна гофры. 1 тайл = 1 м. */
export function paintCardboard(ppm = 256): THREE.CanvasTexture {
  const { c, g } = makeCanvas(ppm, ppm);
  const rnd = mulberry32(99);
  g.fillStyle = '#b98d58';
  g.fillRect(0, 0, ppm, ppm);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(${90 + rnd() * 60},${60 + rnd() * 40},${30 + rnd() * 20},0.18)`;
    g.fillRect(rnd() * ppm, rnd() * ppm, 1 + rnd() * 3, 1);
  }
  grain(g, ppm, ppm, rnd, 0.12, 2);
  return canvasTexture(c, { srgb: true, repeat: true });
}

/** Борт планшета: слоёный картон (полосы и гофра), низ — тёмная краска. Тайл 4 × 1.2 м по (u, v). */
export function paintBoardEdge(): THREE.CanvasTexture {
  const { c, g } = makeCanvas(512, 160);
  const rnd = mulberry32(5);
  g.fillStyle = '#2a2018';
  g.fillRect(0, 0, 512, 160);
  // Верхняя полоса — покрашенный край (чёрная «окантовка» модели), ниже — слои картона.
  const layers = [
    { y: 0, h: 22, col: '#1d1712' },
    { y: 22, h: 34, col: '#b78a55', flute: true },
    { y: 56, h: 6, col: '#8f6a3e' },
    { y: 62, h: 34, col: '#b28650', flute: true },
    { y: 96, h: 6, col: '#8a6538' },
    { y: 102, h: 34, col: '#b98c57', flute: true },
    { y: 136, h: 24, col: '#5e4529' },
  ];
  for (const l of layers) {
    g.fillStyle = l.col;
    g.fillRect(0, l.y, 512, l.h);
    if (l.flute) {
      g.strokeStyle = 'rgba(70,48,24,0.75)';
      g.lineWidth = 2.2;
      g.beginPath();
      for (let x = 0; x <= 512; x += 2) {
        const y = l.y + l.h / 2 + Math.sin((x / 512) * Math.PI * 2 * 24) * (l.h / 2 - 4);
        if (x === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
  }
  grain(g, 512, 160, rnd, 0.15, 2);
  return canvasTexture(c, { srgb: true, repeat: true });
}

/** Войлок / сукно: волокна на цветном фоне. */
export function paintFelt(color: string, seed = 3, size = 256): THREE.CanvasTexture {
  const { c, g } = makeCanvas(size, size);
  const rnd = mulberry32(seed);
  g.fillStyle = color;
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < size * 14; i++) {
    const l = rnd() < 0.5 ? 255 : 0;
    g.strokeStyle = `rgba(${l},${l},${l},${0.04 + rnd() * 0.06})`;
    g.lineWidth = 1;
    const x = rnd() * size;
    const y = rnd() * size;
    const a = rnd() * Math.PI * 2;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * 6, y + Math.sin(a) * 6);
    g.stroke();
  }
  return canvasTexture(c, { srgb: true, repeat: true });
}

/** Тайл камня для верха галереи и ступеней (1 тайл = 2 м). */
export function paintTopStone(seed = 11, ppm = 128): THREE.CanvasTexture {
  const size = 2 * ppm;
  const { c, g } = makeCanvas(size, size);
  const rnd = mulberry32(seed);
  g.fillStyle = '#3b3123';
  g.fillRect(0, 0, size, size);
  const n = 3;
  const s = size / n;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const hue = 38 + rnd() * 8;
      const lit = 52 + rnd() * 12;
      stonePath(g, i * s + 3, j * s + 3, s - 6, s - 6, rnd, 4);
      g.fillStyle = hsl(hue, 30, lit);
      g.fill();
      drybrush(g, i * s, j * s, s, s, rnd, '#fff3d0', 3);
    }
  for (let i = 0; i < 90; i++) {
    g.fillStyle = hsl(85, 38, 28 + rnd() * 14, 0.45);
    g.fillRect(rnd() * size, rnd() * size, 3, 3);
  }
  grain(g, size, size, rnd, 0.1, 2);
  return canvasTexture(c, { srgb: true, repeat: true });
}

/** Обложка книги правил: кожа, тиснёные рамки, золотой знак (без текста). */
export function paintBookCover(base: string, accent: string, seed: number): THREE.CanvasTexture {
  const { c, g } = makeCanvas(512, 640);
  const rnd = mulberry32(seed);
  g.fillStyle = base;
  g.fillRect(0, 0, 512, 640);
  grain(g, 512, 640, rnd, 0.22, 2);
  g.strokeStyle = accent;
  g.lineWidth = 6;
  g.strokeRect(34, 34, 444, 572);
  g.lineWidth = 2;
  g.strokeRect(50, 50, 412, 540);
  // Знак: d20 в круге.
  g.lineWidth = 7;
  g.beginPath();
  g.arc(256, 300, 110, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = Math.PI / 6 + (k * Math.PI) / 3;
    const x = 256 + Math.cos(a) * 82;
    const y = 300 + Math.sin(a) * 82;
    if (k === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
  g.stroke();
  g.beginPath();
  g.moveTo(256, 218);
  g.lineTo(327, 341);
  g.lineTo(185, 341);
  g.closePath();
  g.stroke();
  g.fillStyle = accent;
  g.fillRect(150, 470, 212, 10);
  g.fillRect(190, 495, 132, 6);
  return canvasTexture(c, { srgb: true });
}

/** Обрез страниц книги: кремовые полосы. */
export function paintPages(): THREE.CanvasTexture {
  const { c, g } = makeCanvas(256, 64);
  g.fillStyle = '#efe3c4';
  g.fillRect(0, 0, 256, 64);
  for (let y = 0; y < 64; y += 2) {
    g.fillStyle = `rgba(120,100,70,${0.08 + ((y * 37) % 11) / 90})`;
    g.fillRect(0, y, 256, 1);
  }
  return canvasTexture(c, { srgb: true });
}

/** «Рукописная» строка без букв — волнистые петли пером. */
function scribble(g: Ctx2D, x: number, y: number, w: number, rnd: () => number, size = 10) {
  g.beginPath();
  let px = x;
  g.moveTo(px, y);
  while (px < x + w) {
    const step = size * (0.5 + rnd() * 0.6);
    g.quadraticCurveTo(px + step * 0.3, y - size * (0.4 + rnd() * 0.7), px + step * 0.6, y);
    g.quadraticCurveTo(px + step * 0.8, y + size * 0.25, px + step, y - size * 0.1);
    px += step;
    if (rnd() < 0.12) {
      px += size * 0.6;
      g.moveTo(px, y);
    }
  }
  g.stroke();
}

/**
 * Лист персонажа: бумажный бланк с рамками характеристик; числа — настоящие значения выбранного героя
 * (характеристики и хиты), подписи — «рукописные» загогулины (без строк локализации).
 */
export function paintCharacterSheet(c0: Creature | undefined): THREE.CanvasTexture {
  const W = 1024;
  const H = 1400;
  const { c, g } = makeCanvas(W, H);
  const rnd = mulberry32(21);
  const paper = g.createRadialGradient(W / 2, H * 0.4, 100, W / 2, H / 2, W);
  paper.addColorStop(0, '#f6ecd2');
  paper.addColorStop(1, '#dcc89c');
  g.fillStyle = paper;
  g.fillRect(0, 0, W, H);
  grain(g, W, H, rnd, 0.12, 2);
  const ink = '#3a2a1c';
  g.strokeStyle = ink;
  g.fillStyle = ink;
  g.lineWidth = 3;
  g.strokeRect(40, 40, W - 80, H - 80);
  g.lineWidth = 1.5;
  g.strokeRect(52, 52, W - 104, H - 104);
  // Шапка: имя (загогулина), класс, уровень.
  g.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    g.beginPath();
    g.moveTo(90 + i * 300, 190);
    g.lineTo(350 + i * 300, 190);
    g.stroke();
  }
  g.strokeStyle = '#1f3b6e';
  g.lineWidth = 3.2;
  scribble(g, 100, 170, 220, rnd, 22);
  scribble(g, 400, 172, 150, rnd, 18);
  g.strokeStyle = ink;
  // Шесть характеристик.
  const abil = c0?.abilities as Record<string, number> | undefined;
  const order = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  order.forEach((k, i) => {
    const x = 90;
    const y = 250 + i * 170;
    roundRect(g, x, y, 170, 150, 18);
    g.lineWidth = 3;
    g.stroke();
    g.beginPath();
    g.ellipse(x + 85, y + 128, 36, 22, 0, 0, Math.PI * 2);
    g.fillStyle = '#f4e9cf';
    g.fill();
    g.stroke();
    const v = abil?.[k] ?? 10;
    g.fillStyle = '#1f3b6e';
    g.font = 'bold 64px "Caveat", "Comic Sans MS", cursive';
    g.fillText(String(v), x + 85, y + 62);
    const mod = Math.floor((v - 10) / 2);
    g.font = 'bold 30px "Caveat", "Comic Sans MS", cursive';
    g.fillText(mod >= 0 ? `+${mod}` : String(mod), x + 85, y + 129);
    g.fillStyle = ink;
  });
  // Хиты, КД — круги с числами.
  const hp = c0?.hp;
  const box = (x: number, y: number, w: number, h: number, val: string) => {
    roundRect(g, x, y, w, h, 14);
    g.lineWidth = 3;
    g.stroke();
    g.fillStyle = '#1f3b6e';
    g.font = 'bold 72px "Caveat", "Comic Sans MS", cursive';
    g.fillText(val, x + w / 2, y + h / 2 + 4);
    g.fillStyle = ink;
  };
  box(330, 250, 180, 150, hp ? String(hp.max) : '—');
  box(540, 250, 180, 150, hp ? String(hp.current) : '—');
  box(750, 250, 180, 150, c0 ? String(c0.classes[0]?.level ?? 1) : '1');
  // Строки навыков и снаряжения.
  g.lineWidth = 1.2;
  for (let i = 0; i < 18; i++) {
    const y = 470 + i * 44;
    g.strokeStyle = 'rgba(58,42,28,0.55)';
    g.beginPath();
    g.moveTo(330, y);
    g.lineTo(W - 90, y);
    g.stroke();
    g.beginPath();
    g.arc(345, y - 14, 8, 0, Math.PI * 2);
    g.stroke();
    if (rnd() < 0.35) {
      g.fillStyle = '#1f3b6e';
      g.beginPath();
      g.arc(345, y - 14, 6, 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = rnd() < 0.6 ? 'rgba(31,59,110,0.85)' : 'rgba(58,42,28,0.7)';
    g.lineWidth = 2;
    scribble(g, 370, y - 12, 140 + rnd() * 300, rnd, 12);
    g.lineWidth = 1.2;
  }
  // Пятно от кружки и загнутый угол.
  g.strokeStyle = 'rgba(110,70,30,0.28)';
  g.lineWidth = 9;
  g.beginPath();
  g.arc(W - 220, H - 230, 95, 0.4, Math.PI * 1.85);
  g.stroke();
  g.fillStyle = 'rgba(0,0,0,0.12)';
  g.beginPath();
  g.moveTo(W - 40, H - 160);
  g.lineTo(W - 160, H - 40);
  g.lineTo(W - 40, H - 40);
  g.closePath();
  g.fill();
  return canvasTexture(c, { srgb: true });
}

/** Мягкое пятно (для пламени, боке, пара, пыли): белый радиальный градиент. */
export function paintSoftDot(size = 64): THREE.CanvasTexture {
  const { c, g } = makeCanvas(size, size);
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.6)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  return canvasTexture(c, { srgb: false });
}

/** Язычок пламени (вертикальная капля) для свечи и факелов. */
export function paintFlame(): THREE.CanvasTexture {
  const { c, g } = makeCanvas(64, 128);
  const grd = g.createRadialGradient(32, 92, 2, 32, 80, 60);
  grd.addColorStop(0, 'rgba(255,255,235,1)');
  grd.addColorStop(0.25, 'rgba(255,214,120,0.95)');
  grd.addColorStop(0.6, 'rgba(255,128,32,0.55)');
  grd.addColorStop(1, 'rgba(255,80,0,0)');
  g.fillStyle = grd;
  g.beginPath();
  g.moveTo(32, 4);
  g.bezierCurveTo(52, 44, 60, 78, 50, 104);
  g.bezierCurveTo(42, 124, 22, 124, 14, 104);
  g.bezierCurveTo(4, 78, 12, 44, 32, 4);
  g.fill();
  return canvasTexture(c, { srgb: true });
}
