/**
 * Рендер S5 «Настольная диорама» (контракты §7): стол, макет карты, бумажные стенди, физические кости,
 * тактические оверлеи render-core (стиль «мел и карандаш»), камеры «за столом» и тактическая.
 *
 * Кадр: основной вид + врезка «лоток для костей» (тот же стол второй камерой, пока на сукне есть кости) —
 * бросок виден при любом положении камеры. Тени лампы считаются один раз за кадр (во врезке — переиспользуются).
 */
import type { HoverInfoVM, OverlayState, PickResult } from '@luprodo/game';
import {
  boundsFromMap,
  type CameraController,
  createCameraController,
  createLoop,
  createOverlayLayer,
  createTabletopRig,
  createTacticalRig,
  createThreeContext,
  mapHeightSamplers,
  type OverlayHints,
  type OverlayLayer,
  pickMap,
  type Renderer,
  type RendererContext,
  type RenderLoop,
  type ScreenPoint,
  type ThreeCtx,
  worldToScreen,
} from '@luprodo/render-core';
import type { Creature, EntityId, GameState, HazardInstance, PropId, PropState, Vec3 } from '@luprodo/rules';
import * as THREE from 'three';
import { type Assets, createAssets } from './assets';
import { createDiceTray, type DiceTrayView, disposeDiceCaches, staticDie } from './dice/view';
import { buildDiorama, type Diorama, TABLE_Y } from './diorama';
import { S5_OVERLAY_STYLE } from './overlayStyle';
import { paintFelt, paintFlame } from './paint';
import { createPresenter } from './present';
import { createStandeeArtCache, STANDEE_ART, Standee, standeeDefFor } from './standees';
import { buildTable, type TableScene, TRAY } from './table';

export interface TabletopRendererOptions {
  /** Камера следует за тем, чей ход. */
  followTurns?: boolean;
  /** Прямоугольник врезки лотка (CSS-пиксели контейнера) по размеру вида. */
  insetRect?: (w: number, h: number) => { x: number; y: number; w: number; h: number };
  /** Не запускать цикл (тесты, снимки по кадру). */
  autoStart?: boolean;
  /** Стартовая камера «за столом»: дальность (м), наклон от вертикали (рад), рыскание (рад). */
  view?: { dist?: number; polar?: number; yaw?: number };
}

export interface TabletopStats {
  fps: number;
  frameMs: number;
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
  /** Кости в лотке: бросок идёт / все легли (для скриптов скриншотов и тестов подачи). */
  dice: { active: boolean; settled: boolean };
}

export interface TabletopRenderer extends Renderer {
  /** Ускорить текущую подачу: кости ложатся, анимации доигрываются. */
  skip(): void;
  stats(): TabletopStats;
  readonly three: ThreeCtx | null;
  readonly loop: RenderLoop | null;
}

/**
 * Врезка по умолчанию: правая колонка раскладки tabletop — под кнопками меню, над журналом
 * (свободна во всех точках; окно броска, диалог и подсказка у цели её не перекрывают).
 */
export const DEFAULT_INSET = (w: number, h: number) => {
  const iw = Math.round(Math.min(420, Math.max(240, w * 0.2)));
  const ih = Math.round(iw * 0.66);
  return { x: Math.round(w - iw - Math.max(12, w * 0.01)), y: Math.round(Math.max(128, h * 0.125)), w: iw, h: ih };
};

function hintsFrom(session: RendererContext['session'], h: HoverInfoVM | null): OverlayHints {
  if (!h) return {};
  const out: OverlayHints = {};
  if (h.path && !h.path.reachable && h.path.cost > 0)
    out.reachLength = ((h.path.cost + h.path.remaining) * h.path.length) / h.path.cost;
  const at = h.target.entity ? session.live.get(h.target.entity)?.pos : undefined;
  if (at && h.cover !== 'none') out.cover = { at, level: h.cover };
  if (at && h.highGround) out.highGround = { at };
  return out;
}

export function createTabletopRenderer(rc: RendererContext, opts: TabletopRendererOptions = {}): TabletopRenderer {
  const { session, container } = rc;
  const map = session.map;
  let ctx: ThreeCtx | null = null;
  let assets: Assets | null = null;
  let table: TableScene | null = null;
  let diorama: Diorama | null = null;
  let tray: DiceTrayView | null = null;
  let trayNode: THREE.Object3D | null = null;
  let overlay: OverlayLayer | null = null;
  let controller: CameraController | null = null;
  let loop: RenderLoop | null = null;
  let presenter: ReturnType<typeof createPresenter> | null = null;
  let artCache: ReturnType<typeof createStandeeArtCache> | null = null;
  let disposed = false;
  let detachInput: (() => void) | null = null;
  const offs: (() => void)[] = [];
  const standees = new Map<EntityId, Standee>();
  const colliders = new Map<EntityId, THREE.Object3D>();
  const matCache = new Map<THREE.Material, THREE.Material>();
  const hazards = new Map<string, THREE.Object3D>();
  const insetCam = new THREE.PerspectiveCamera(38, 1.5, 1, 200);
  const camPos = new THREE.Vector3();
  let time = 0;
  /** Опускать наружные стены, заслоняющие вид (макет «в разрезе»). */
  const cutaway = true;
  let sheetFor: EntityId | undefined;

  // DOM врезки: рамка и подпись результата.
  const insetEl = document.createElement('div');
  insetEl.className = 's5-dice-inset';
  Object.assign(insetEl.style, {
    position: 'absolute',
    pointerEvents: 'none',
    display: 'none',
    border: '3px solid #c9a35f',
    borderRadius: '6px',
    boxShadow: '0 0 0 2px #1c110a, 0 10px 28px rgba(10,5,2,0.65), inset 0 0 18px rgba(0,0,0,0.55)',
    zIndex: '2',
  } satisfies Partial<CSSStyleDeclaration>);
  const labelEl = document.createElement('div');
  Object.assign(labelEl.style, {
    position: 'absolute',
    left: '50%',
    top: 'calc(100% - 14px)',
    transform: 'translateX(-50%)',
    textAlign: 'center',
    padding: '3px 14px',
    whiteSpace: 'nowrap',
    font: '700 20px/1.2 "Literata", Georgia, serif',
    color: '#2b1d12',
    background: 'linear-gradient(180deg,#f6ecd2,#e0cb9c)',
    border: '2px solid #8a6a3a',
    borderRadius: '4px',
    boxShadow: '0 4px 10px rgba(0,0,0,0.45)',
    display: 'none',
  } satisfies Partial<CSSStyleDeclaration>);
  insetEl.appendChild(labelEl);
  let insetRect = { x: 0, y: 0, w: 0, h: 0 };
  let insetShown = false;

  const isTactical = () => controller?.mode === 'tactical';

  function addStandee(c: Creature, hidden: boolean) {
    if (!ctx || !artCache) return;
    const def = standeeDefFor(c);
    void artCache.get(def).then((art) => {
      if (disposed || !ctx || standees.has(c.id)) return;
      const live = session.getState().entities[c.id];
      if (!live) return;
      const s = new Standee(c.id, live, art);
      s.root.position.set(live.pos.x, live.pos.y, live.pos.z);
      s.collider.position.copy(s.root.position);
      if (hidden) s.setHidden(true);
      ctx.scene.add(s.root, s.collider);
      standees.set(c.id, s);
      colliders.set(c.id, s.collider);
    });
  }

  function spawnPending(id: EntityId): boolean {
    return session.presentation.queued().some((e) => e.t === 'flag' && e.key === `spawned.${id}` && e.value === true);
  }

  function reconcile(state: GameState, full: boolean) {
    for (const c of Object.values(state.entities)) {
      const s = standees.get(c.id);
      if (!s) addStandee(c, spawnPending(c.id));
      else if (full) {
        s.setHidden(false);
        s.setLife(c.life.state, true);
      }
    }
    for (const [id, s] of standees)
      if (!state.entities[id]) {
        s.dispose();
        standees.delete(id);
        colliders.delete(id);
      }
    // Лист персонажа на столе — того, кем управляет игрок.
    const who = session.input.actor ?? state.party.members[0];
    if (who !== sheetFor && table) {
      sheetFor = who;
      table.setSheet(who ? state.entities[who] : undefined);
    }
  }

  const feltCache = new Map<string, THREE.Texture>();
  function hazardView(op: 'created' | 'changed' | 'removed', h: HazardInstance) {
    if (!ctx) return;
    const old = hazards.get(h.id);
    if (old) {
      old.removeFromParent();
      old.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        if (m.material && !(m as unknown as THREE.Sprite).isSprite) (m.material as THREE.Material).dispose();
      });
      hazards.delete(h.id);
    }
    if (op === 'removed') return;
    const fire = /fire|burn|flame/i.test(h.hazard);
    const grease = /grease|oil/i.test(h.hazard);
    const col = fire ? '#c8501c' : grease ? '#3a2c18' : '#5b3f7a';
    let tex = feltCache.get(col);
    if (!tex) {
      tex = paintFelt(col, 31);
      feltCache.set(col, tex);
    }
    const g = new THREE.Group();
    const patch = new THREE.Mesh(
      new THREE.CircleGeometry(h.radius, 40),
      new THREE.MeshStandardMaterial({ map: tex, roughness: grease ? 0.25 : 1, transparent: true, opacity: 0.92 }),
    );
    patch.rotation.x = -Math.PI / 2;
    patch.position.y = 0.04;
    patch.receiveShadow = true;
    g.add(patch);
    if (fire) {
      const flameMat = new THREE.SpriteMaterial({
        map: paintFlame(),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      });
      for (let i = 0; i < Math.min(10, 3 + Math.round(h.radius * 2)); i++) {
        const sp = new THREE.Sprite(flameMat);
        const a = i * 2.4;
        const r = h.radius * 0.6 * Math.sqrt((i + 0.5) / 10);
        sp.position.set(Math.cos(a) * r, 0.5, Math.sin(a) * r);
        sp.scale.set(0.6, 1.0, 1);
        sp.userData.flame = i;
        g.add(sp);
      }
    }
    g.position.set(h.center.x, h.center.y, h.center.z);
    ctx.scene.add(g);
    hazards.set(h.id, g);
  }

  function placeInset() {
    if (!ctx) return;
    const { width, height } = ctx.size;
    insetRect = (opts.insetRect ?? DEFAULT_INSET)(width, height);
    Object.assign(insetEl.style, {
      left: `${insetRect.x}px`,
      top: `${insetRect.y}px`,
      width: `${insetRect.w}px`,
      height: `${insetRect.h}px`,
    });
    insetCam.aspect = insetRect.w / insetRect.h;
    insetCam.updateProjectionMatrix();
  }

  /** Камера врезки плавно идёт за костями последнего броска (числа на гранях читаются). */
  const insetAim = new THREE.Vector3();
  const insetAimTo = new THREE.Vector3();
  const insetDir = new THREE.Vector3(0.4, 12.2, -4.2).normalize();
  let insetDist = 14;
  let insetSnap = true;
  function aimInset(dt: number) {
    if (!tray || !trayNode) return;
    const r = tray.focus(insetAimTo);
    if (r === 0) {
      insetSnap = true;
      return;
    }
    insetAimTo.x = Math.max(-TRAY.halfW + 3, Math.min(TRAY.halfW - 3, insetAimTo.x));
    insetAimTo.z = Math.max(-TRAY.halfD + 2, Math.min(TRAY.halfD - 2, insetAimTo.z));
    trayNode.localToWorld(insetAimTo);
    const d = Math.max(7.5, Math.min(14.2, 4.2 + r * 2.4));
    const k = insetSnap ? 1 : 1 - Math.exp(-dt * 3.2);
    insetSnap = false;
    insetAim.lerp(insetAimTo, k);
    insetDist += (d - insetDist) * k;
    insetCam.position.copy(insetAim).addScaledVector(insetDir, insetDist);
    insetCam.lookAt(insetAim.x, insetAim.y, insetAim.z + 0.05 * insetDist);
  }

  function frame(dt: number) {
    if (!ctx || !controller) return;
    time += dt;
    session.live.tick();
    controller.update(dt);
    ctx.camera.getWorldPosition(camPos);
    const tactical = isTactical();
    for (const [id, s] of standees) s.update(dt, session.live.get(id), camPos, tactical);
    overlay?.update(dt);
    table?.update(time, dt);
    diorama?.update(time, dt, camPos, cutaway);
    tray?.update(dt);
    aimInset(dt);
    for (const g of hazards.values())
      for (const c of g.children)
        if (c.userData.flame !== undefined) {
          const k = 0.8 + 0.2 * Math.sin(time * 12 + (c.userData.flame as number) * 1.7);
          c.scale.set(0.6, 1.0 * k, 1);
        }

    const r = ctx.renderer;
    r.info.reset();
    r.setScissorTest(false);
    r.setViewport(0, 0, ctx.size.width, ctx.size.height);
    r.render(ctx.scene, ctx.camera);
    const show = !!tray?.active;
    if (show !== insetShown) {
      insetShown = show;
      insetEl.style.display = show ? 'block' : 'none';
      if (!show) labelEl.style.display = 'none';
    }
    if (show) {
      const y = ctx.size.height - insetRect.y - insetRect.h;
      r.setScissorTest(true);
      r.setScissor(insetRect.x, y, insetRect.w, insetRect.h);
      r.setViewport(insetRect.x, y, insetRect.w, insetRect.h);
      // Туман не трогаем: без него у каждого материала был бы другой вариант шейдера (компиляция при первом
      // броске), а на 8–14 ед. от камеры врезки FogExp2 меняет цвет меньше чем на 0,4 %.
      r.shadowMap.autoUpdate = false;
      const hideOverlay = overlay?.group.visible;
      if (overlay) overlay.group.visible = false;
      r.render(ctx.scene, insetCam);
      if (overlay) overlay.group.visible = hideOverlay ?? true;
      r.shadowMap.autoUpdate = true;
      r.setScissorTest(false);
      r.setViewport(0, 0, ctx.size.width, ctx.size.height);
    }
  }

  const self: TabletopRenderer = {
    get three() {
      return ctx;
    },
    get loop() {
      return loop;
    },

    async init() {
      const highQ = rc.quality === 'high';
      ctx = createThreeContext(container, { antialias: true, maxPixelRatio: highQ ? 1.5 : 1 });
      if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
      container.appendChild(insetEl);
      const r = ctx.renderer;
      r.shadowMap.enabled = true;
      r.shadowMap.type = THREE.PCFShadowMap;
      r.toneMapping = THREE.ACESFilmicToneMapping;
      r.toneMappingExposure = 1.05;
      r.info.autoReset = false;

      assets = await createAssets(rc.assetsBase);
      if (disposed) return;
      artCache = createStandeeArtCache(assets);
      // Арт всех стенди заранее (появления из засады — без задержки).
      const arts = Promise.all(Object.values(STANDEE_ART).map((d) => artCache?.get(d)));
      const state = session.getState();
      const [t, dio] = await Promise.all([
        buildTable(ctx, assets, map.def.size),
        buildDiorama(map, assets, state.props, matCache),
      ]);
      await arts;
      if (disposed || !ctx) {
        t.dispose();
        dio.dispose();
        return;
      }
      table = t;
      diorama = dio;
      ctx.scene.add(t.group, dio.group);

      // Запасные кости на столе (декор).
      const deco: [Parameters<typeof staticDie>, [number, number, number]][] = [
        [
          ['d20', 'party', 20, 0.4],
          [map.def.size.w + 19, TABLE_Y, -9],
        ],
        [
          ['d6', 'physical', 6, 1.1],
          [TRAY.x - 4, TABLE_Y, TRAY.z - 9],
        ],
        [
          ['d6', 'physical', 3, 0.3],
          [TRAY.x - 1.6, TABLE_Y, TRAY.z - 9.8],
        ],
        [
          ['d4', 'hostile', 4, 0.8],
          [-6, TABLE_Y, map.def.size.d + 7],
        ],
        [
          ['d12', 'neutral', 12, 2.1],
          [map.def.size.w + 9, TABLE_Y, map.def.size.d + 13],
        ],
        [
          ['d8', 'fire', 8, 0.2],
          [map.def.size.w + 13, TABLE_Y, map.def.size.d + 9],
        ],
      ];
      for (const [args, p] of deco) {
        const m = staticDie(...args);
        m.position.x += p[0];
        m.position.y += p[1];
        m.position.z += p[2];
        t.group.add(m);
      }

      tray = createDiceTray(t.tray, { halfW: TRAY.halfW, halfD: TRAY.halfD }, { hold: 0 });
      trayNode = t.tray;
      tray.prewarm(ctx.renderer, ctx.scene, insetCam);
      // Все текстуры сцены — на GPU сразу: иначе загрузка (с мипами) случается при первом попадании в кадр —
      // рывок 60+ мс на первом броске (врезка видит лоток и угол стола) или при первом повороте камеры.
      const uploaded = new Set<THREE.Texture>();
      ctx.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        for (const mat of Array.isArray(m) ? m : m ? [m] : [])
          for (const v of Object.values(mat))
            if (v instanceof THREE.Texture && !uploaded.has(v)) {
              uploaded.add(v);
              ctx?.renderer.initTexture(v);
            }
      });
      const trayWorld = new THREE.Vector3();
      t.tray.getWorldPosition(trayWorld);
      insetCam.position.set(trayWorld.x + 0.6, trayWorld.y + 12.2, trayWorld.z - 7.2);
      insetCam.lookAt(trayWorld.x, trayWorld.y, trayWorld.z + 0.7);
      ctx.onResize(placeInset);
      placeInset();

      reconcile(state, true);
      for (const h of state.hazards) hazardView('created', h);
      offs.push(session.subscribe((s) => reconcile(s, false)));
      offs.push(
        session.presentation.subscribe((p) => {
          if (p.phase === 'skipped') self.skip();
        }),
      );

      overlay = createOverlayLayer(ctx, map, S5_OVERLAY_STYLE, {
        resolveEntity: (id) => {
          const s = standees.get(id);
          const p = session.live.get(id);
          return p && s?.root.visible ? { pos: p.pos, radius: 0.66 } : undefined;
        },
      });

      const { heightAt, terrainAt } = mapHeightSamplers(map);
      const free = createTabletopRig(ctx, {
        bounds: boundsFromMap(map, 10),
        terrainAt,
        initialDist: opts.view?.dist ?? 58,
        minDist: 12,
        maxDist: 130,
        initialPolar: opts.view?.polar ?? 0.92,
        yaw: opts.view?.yaw ?? 0,
        minPolar: 0.3,
        maxPolar: 1.2,
      });
      const tactical = createTacticalRig(ctx, { bounds: boundsFromMap(map, 2), heightAt, terrainAt });
      controller = createCameraController(ctx, {
        free,
        tactical,
        resolveEntity: (id) => session.live.get(id)?.pos,
      });
      const actor = session.input.actor;
      const focus = (actor ? session.live.get(actor)?.pos : undefined) ?? {
        x: map.def.size.w / 2,
        y: 0,
        z: map.def.size.d / 2,
      };
      controller.focus({ point: focus }, { instant: true });
      detachInput = controller.attach(ctx.canvas);
      ctx.camera.far = 900;
      ctx.camera.updateProjectionMatrix();

      // Клик по врезке — пропуск броска.
      const onDown = (e: PointerEvent) => {
        if (!insetShown || !ctx) return;
        const rect = ctx.canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        if (x >= insetRect.x && x <= insetRect.x + insetRect.w && y >= insetRect.y && y <= insetRect.y + insetRect.h)
          self.skip();
      };
      ctx.canvas.addEventListener('pointerdown', onDown);
      offs.push(() => ctx?.canvas.removeEventListener('pointerdown', onDown));

      presenter = createPresenter({
        session,
        standee: (id) => standees.get(id),
        tray,
        showResult(text, tone) {
          if (!text) {
            labelEl.replaceChildren();
            labelEl.style.display = 'none';
            return;
          }
          const line = document.createElement('div');
          line.textContent = text;
          line.style.color = tone === 'good' ? '#1f5a2a' : tone === 'bad' ? '#7a1c14' : '#2b1d12';
          labelEl.appendChild(line);
          while (labelEl.childElementCount > 2) labelEl.firstElementChild?.remove();
          if (labelEl.childElementCount > 1) (labelEl.firstElementChild as HTMLElement).style.opacity = '0.6';
          labelEl.style.display = 'block';
        },
        setProp(id: PropId, change: Partial<PropState>) {
          const v = diorama?.props.get(id);
          const st = session.getState().props[id];
          v?.setState({ ...(st ?? {}), ...change }, false);
        },
        hazard: hazardView,
        focus(id) {
          const p = session.live.get(id)?.pos;
          if (p) controller?.focus({ point: p });
        },
        cameraPos: () => camPos,
        followTurns: opts.followTurns ?? true,
      });

      loop = createLoop({ frame }, { maxDelta: 0.1 });
      if (opts.autoStart ?? true) loop.start();
    },

    sync(state) {
      reconcile(state, true);
      for (const [id, v] of diorama?.props ?? []) v.setState(state.props[id], true);
      for (const id of [...hazards.keys()])
        if (!state.hazards.some((h) => h.id === id)) hazardView('removed', { id } as HazardInstance);
      for (const h of state.hazards) hazardView('created', h);
    },

    async present(events) {
      if (!presenter || disposed) return;
      await presenter.present(events);
    },

    setOverlay(o: OverlayState) {
      overlay?.set(o, hintsFrom(session, session.vm.hoverInfo()));
    },

    pick(x: number, y: number): PickResult {
      if (!ctx) return {};
      if (
        insetShown &&
        x >= insetRect.x &&
        x <= insetRect.x + insetRect.w &&
        y >= insetRect.y &&
        y <= insetRect.y + insetRect.h
      )
        return {};
      const visible = new Map<EntityId, THREE.Object3D>();
      for (const [id, obj] of colliders) if (standees.get(id)?.root.visible) visible.set(id, obj);
      const propColliders = new Map<PropId, THREE.Object3D>();
      for (const [id, v] of diorama?.props ?? []) propColliders.set(id, v.collider);
      return pickMap(ctx, map, x, y, visible, { propColliders });
    },

    worldToScreen(p: Vec3): ScreenPoint {
      if (!ctx) return { x: Number.NaN, y: Number.NaN, visible: false };
      return worldToScreen(ctx.camera, ctx.size, p);
    },

    camera: {
      focus: (t, o) => controller?.focus(t, o),
      setMode: (m) => controller?.setMode(m),
      rotate: (deg) => controller?.rotate(deg),
      zoom: (d) => controller?.zoom(d),
    },

    resize(w, h) {
      ctx?.resize(w, h);
    },

    skip() {
      presenter?.skip();
      tray?.skip();
      for (const s of standees.values()) s.finish();
    },

    stats() {
      const info = ctx?.renderer.info;
      return {
        fps: loop?.stats.fps ?? 0,
        frameMs: loop?.stats.frameMs ?? 0,
        calls: info?.render.calls ?? 0,
        triangles: info?.render.triangles ?? 0,
        geometries: info?.memory.geometries ?? 0,
        textures: info?.memory.textures ?? 0,
        programs: info?.programs?.length ?? 0,
        dice: { active: !!tray?.active, settled: !!tray?.settled },
      };
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      loop?.stop();
      detachInput?.();
      for (const off of offs) off();
      controller?.dispose();
      overlay?.dispose();
      tray?.dispose();
      for (const s of standees.values()) s.dispose();
      standees.clear();
      for (const id of [...hazards.keys()]) hazardView('removed', { id } as HazardInstance);
      for (const t of feltCache.values()) t.dispose();
      table?.dispose();
      diorama?.dispose();
      artCache?.dispose();
      for (const m of matCache.values()) m.dispose();
      assets?.dispose();
      disposeDiceCaches();
      insetEl.remove();
      ctx?.dispose();
      ctx = null;
    },
  };
  return self;
}
