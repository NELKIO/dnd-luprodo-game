/**
 * Dev-страница S5 «Настольная диорама» на MockSession: настоящий рендер скина, ввод → `session.input`,
 * подача событий → `renderer.present` (кости в лотке, анимации стенди), по желанию — `GameUI` в раскладке tabletop.
 *
 * URL: `?cp=start|dialogue|roll|combat|aoe|inventory|end` · `&ui=1` — HUD (GameUI) · `&lang=en`
 * `&cam=tactical` · `&yaw=<град>` · `&dist=<м>` · `&tilt=<рад>` · `&focus=x,z` · `&hover=entity:<id>|x,z`
 * `&play=N` — сыграть N записанных команд точки · `&shot=1` — без dev-HUD.
 * Клавиши: N — следующая записанная команда, K — пропуск подачи, B — тестовый бросок всех костей, O — тактика,
 * Q/E, WASD, колесо, средняя кнопка (наклон) — камера.
 */
import type { PickResult } from '@luprodo/game';
import { CHECKPOINT_IDS, type CheckpointId, createMockSession, loadFixture } from '@luprodo/game';
import { groundHeightAt, type Vec3 } from '@luprodo/rules';
import { createTabletopRenderer, type DieKind, dieShape, type TabletopRenderer } from '../src/index';

const q = new URLSearchParams(location.search);
const cpParam = q.get('cp') ?? 'combat';
const cp: CheckpointId = (CHECKPOINT_IDS as readonly string[]).includes(cpParam) ? (cpParam as CheckpointId) : 'combat';
if (q.get('shot') === '1') document.body.classList.add('shot');

const session = createMockSession(cp);
const map = session.map;
const view = document.getElementById('view') as HTMLElement;
const uiRoot = document.getElementById('ui') as HTMLElement;
const hud = document.getElementById('hud') as HTMLElement;
view.dataset.lpWorld = '';

const renderer: TabletopRenderer = createTabletopRenderer(
  { container: view, session, assetsBase: '/assets', quality: q.get('q') === 'low' ? 'low' : 'high' },
  {
    followTurns: true,
    view: {
      ...(q.get('dist') ? { dist: Number(q.get('dist')) } : {}),
      ...(q.get('tilt') ? { polar: Number(q.get('tilt')) } : {}),
      ...(q.get('yaw') ? { yaw: (Number(q.get('yaw')) * Math.PI) / 180 } : {}),
    },
  },
);
const t0 = performance.now();
await renderer.init();
renderer.sync(session.getState());
session.presentation.attach(renderer);
const initMs = performance.now() - t0;

// ─── Камера из URL ───────────────────────────────────────────────────────────
const parseXZ = (s: string | null): Vec3 | undefined => {
  const m = s?.split(',').map(Number);
  return m && m.length === 2 && m.every(Number.isFinite)
    ? { x: m[0] as number, y: groundHeightAt(map, m[0] as number, m[1] as number), z: m[1] as number }
    : undefined;
};
const ctl = renderer.camera;
const focus = parseXZ(q.get('focus'));
if (focus) ctl.focus({ point: focus }, { instant: true });
if (q.get('cam') === 'tactical') ctl.setMode('tactical');

// ─── UI (по желанию) ─────────────────────────────────────────────────────────
if (q.get('ui') === '1') {
  const [{ createElement }, { createRoot }, ui] = await Promise.all([
    import('react'),
    import('react-dom/client'),
    import('@luprodo/ui'),
  ]);
  createRoot(uiRoot).render(
    createElement(ui.GameUI, {
      session,
      layout: 'tabletop',
      worldToScreen: (p: Vec3) => renderer.worldToScreen(p),
      assetsBase: '/assets',
      settings: { lang: q.get('lang') === 'en' ? 'en' : 'ru' },
    }),
  );
}

// ─── Ввод ────────────────────────────────────────────────────────────────────
const canvas = view.querySelector('canvas') as HTMLCanvasElement;
const local = (e: MouseEvent): PickResult => {
  const r = canvas.getBoundingClientRect();
  return renderer.pick(e.clientX - r.left, e.clientY - r.top);
};
canvas.addEventListener('pointermove', (e) => session.input.pointerMove(local(e)));
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.button !== 2) return;
  session.input.pointerDown(local(e), e.button === 0 ? 'left' : 'right', { shift: e.shiftKey, ctrl: e.ctrlKey });
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
session.input.subscribe((s) => renderer.setOverlay(s.overlay));
renderer.setOverlay(session.input.snapshot().overlay);

const script = loadFixture(cp).script;
let step = 0;
function playStep(): boolean {
  const next = script[step];
  if (!next) return false;
  step++;
  const r = session.send(next.cmd);
  return r.ok;
}
/**
 * Тестовый бросок: все виды костей с заданными значениями (проверка «докатки»).
 * `single` — одна горсть d4…d20 (крупный кадр), иначе d20 атаки с преимуществом, затем кости урона.
 */
function rollTest(values: Partial<Record<'d4' | 'd6' | 'd8' | 'd10' | 'd12' | 'd20', number>> = {}, single = false) {
  const seq = session.getState().seq + 1000 + Math.floor(Math.random() * 1000);
  const kinds = single
    ? (['d4', 'd6', 'd8', 'd10', 'd12', 'd20'] as const)
    : (['d4', 'd6', 'd8', 'd10', 'd12'] as const);
  const parts = kinds.map((k, i) => ({
    dice: `1${k}`,
    rolls: [values[k] ?? Number(k.slice(1))],
    bonus: 0,
    type: (['fire', 'cold', 'lightning', 'necrotic', 'radiant', 'force'] as const)[single ? i : 0],
  }));
  if (single) {
    const amount = parts.reduce((s, p) => s + (p.rolls[0] as number), 0);
    return renderer.present([
      { seq, t: 'damage', target: 'bandit1', amount, type: 'fire', crit: false, parts },
    ] as Parameters<typeof renderer.present>[0]);
  }
  return renderer.present([
    {
      seq,
      t: 'roll',
      roll: {
        id: `test-${seq}`,
        kind: 'attack',
        who: 'kairen',
        mode: 'advantage',
        d20: [values.d20 ?? 20, 7],
        kept: values.d20 ?? 20,
        mods: [{ label: { text: 'test' }, value: 5 }],
        total: (values.d20 ?? 20) + 5,
        target: { kind: 'AC', value: 15 },
        outcome: 'success',
      },
    },
    { seq: seq + 1, t: 'damage', target: 'bandit1', amount: 30, type: 'fire', crit: false, parts },
  ] as Parameters<typeof renderer.present>[0]);
}

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  if (e.code === 'KeyN') playStep();
  else if (e.code === 'KeyK') renderer.skip();
  else if (e.code === 'KeyB') void rollTest();
  else if (q.get('ui') !== '1' && (e.code === 'Escape' || e.code === 'Space' || e.code === 'Tab')) {
    e.preventDefault();
    session.input.key(e.code);
  }
});

/**
 * Проверка «докатки» по картинке: для каждой кости в лотке — грань (по геометрии меша), чья нормаль
 * смотрит выше всех, и её число; d4 — вершина. `want` — значение ядра.
 */
function diceUp() {
  const out: { kind: DieKind; want: number; up: number }[] = [];
  renderer.three?.scene.traverse((o) => {
    const d = o.userData.die as { kind: DieKind; value: number } | undefined;
    if (!d || !o.visible) return;
    const sh = dieShape(d.kind);
    const q = o.getWorldQuaternion(new (o.quaternion.constructor as typeof o.quaternion)());
    const feats = d.kind === 'd4' ? sh.vertices : sh.normals;
    let best = 0;
    let by = Number.NEGATIVE_INFINITY;
    feats.forEach((f, i) => {
      const v = o.up.clone().set(f[0], f[1], f[2]).normalize().applyQuaternion(q);
      if (v.y > by) {
        by = v.y;
        best = i;
      }
    });
    out.push({ kind: d.kind, want: d.value, up: (d.kind === 'd4' ? sh.vertexValue : sh.faceValue)[best] as number });
  });
  return out;
}

/** Навести курсор на мировую точку через настоящую цепочку worldToScreen → pick → input. */
function hoverWorld(p: Vec3): PickResult {
  const s = renderer.worldToScreen(p);
  const pick = renderer.pick(s.x, s.y);
  session.input.pointerMove(pick);
  return pick;
}

// ─── Сценарий из URL и HUD ───────────────────────────────────────────────────
const plays = Number(q.get('play') ?? 0);
for (let i = 0; i < plays; i++) playStep();
const dist = Number(q.get('zoom') ?? 'NaN');
if (Number.isFinite(dist)) ctl.zoom(dist);
setTimeout(() => {
  const hv = q.get('hover');
  if (hv?.startsWith('entity:')) {
    const pos = session.live.get(hv.slice(7))?.pos;
    if (pos) hoverWorld({ x: pos.x, y: pos.y + 1.2, z: pos.z });
  } else {
    const p = parseXZ(hv);
    if (p) hoverWorld(p);
  }
}, 350);

let frames = 0;
let ready = false;
const tick = () => {
  frames++;
  if (frames % 20 === 0) {
    const s = renderer.stats();
    hud.textContent =
      `S5 tabletop · cp ${cp} · init ${initMs.toFixed(0)} ms · step ${step}/${script.length}\n` +
      `fps ${s.fps.toFixed(0)} (${s.frameMs.toFixed(1)} ms) · calls ${s.calls} · tris ${s.triangles} · geo ${s.geometries} · tex ${s.textures} · prg ${s.programs}\n` +
      'N step · K skip · B dice test · O tactical · Q/E WASD wheel MMB';
  }
  if (frames === 30) ready = true;
  requestAnimationFrame(tick);
};
requestAnimationFrame(tick);

Object.assign(window, {
  __s5: {
    renderer,
    session,
    map,
    playStep,
    rollTest,
    diceUp,
    hoverWorld,
    ready: () => ready,
    stats: () => renderer.stats(),
    info: () => renderer.three?.renderer.info,
  },
});
