import { expect, type Page, test } from '@playwright/test';
import {
  CHECKPOINTS,
  type Checkpoint,
  expectCheckpoint,
  expectPreset,
  type HubDebugApi as Lp,
  lpReady,
  lpStateJson,
  PRESETS,
  settle,
  watchConsole,
} from './hub';

const jump = (page: Page, cp: Checkpoint) =>
  page.evaluate((c) => (window as unknown as { __luprodo: Lp }).__luprodo.jump(c), cp);
const playScript = (page: Page, n: number) =>
  page.evaluate((k) => (window as unknown as { __luprodo: Lp }).__luprodo.playScript(k), n);
const seq = (page: Page) => page.evaluate(() => (window as unknown as { __luprodo: Lp }).__luprodo.state().seq);
const yaw = (page: Page) => page.evaluate(() => (window as unknown as { __luprodo: Lp }).__luprodo.renderer().scene3d.controller.rig.yaw);

for (const preset of PRESETS) {
  test(`${preset}: Академия Лупродо → игра → 7 точек и два шага боя`, async ({ page }) => {
    const con = watchConsole(page);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Академия Лупродо');
    await page.locator(`[data-preset-pick="${preset}"]`).click();
    await expect(page.locator('.hub-shot')).toHaveAttribute('src', `/hub/${preset}.jpg`);
    await expect.poll(() => page.locator('.hub-shot').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    await expect(page.locator('[data-menu-battle]')).toHaveCount(0);
    const battle = preset === 'twilight';
    if (battle) {
      await page.locator('details.hub-dev summary').click();
      await page.locator('[data-cp-select]').selectOption('combat');
      await page.locator('details.hub-dev > div button').click();
    } else {
      await page.locator('[data-menu-new]').click();
    }
    await lpReady(page);
    await expectPreset(page, preset);
    await expectCheckpoint(page, battle ? 'combat' : 'start');
    await expect(page.locator('.lp-ui--bg3')).toBeVisible();
    for (const cp of CHECKPOINTS) {
      await jump(page, cp);
      await lpReady(page);
      await expectCheckpoint(page, cp);
      await expectPreset(page, preset);
      await settle(page, 150);
    }
    await jump(page, 'combat');
    await lpReady(page);
    const seq0 = await seq(page);
    expect(await playScript(page, 2)).toBe(2);
    expect(await seq(page)).toBeGreaterThan(seq0);
    con.report(test.info());
    expect(con.errors).toEqual([]);
  });

  test(`${preset}: 450p, пикинг, 60 FPS и правый drag камеры в таргетинге`, async ({ page }) => {
    const con = watchConsole(page);
    await page.goto(`/?cp=combat&preset=${preset}&dev=1`);
    await lpReady(page);
    await expectPreset(page, preset);
    await settle(page);
    await expect(page.locator('.gh-world canvas').first()).toHaveJSProperty('height', 450);
    const picked = await page.evaluate(() => {
      const r = (window as unknown as { __luprodo: Lp }).__luprodo.renderer();
      r.camera.zoom(1);
      const hit = r.pick(innerWidth / 2, innerHeight / 2);
      return !!(hit.point || hit.entity || hit.prop);
    });
    expect(picked).toBe(true);
    const fps = page.locator('[data-dev-fps]');
    const calls = page.locator('[data-dev-calls]');
    await expect.poll(async () => Number(await calls.textContent())).toBeGreaterThan(0);
    // Допуск на округление и пропуск одного кадра в окне измерения 0,5 с.
    await expect.poll(async () => Number(await fps.textContent())).toBeGreaterThanOrEqual(58);
    console.log(`[${preset}] fps=${await fps.textContent()} calls=${await calls.textContent()}`);
    await page.keyboard.press('Backquote');
    await jump(page, 'aoe');
    await lpReady(page);
    await expectCheckpoint(page, 'aoe');
    const before = await yaw(page);
    await page.mouse.move(720, 420);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(900, 440, { steps: 6 });
    await page.mouse.up({ button: 'right' });
    await expect.poll(async () => Math.abs((await yaw(page)) - before)).toBeGreaterThan(0.5);
    await expectCheckpoint(page, 'aoe');
    con.report(test.info());
    expect(con.errors).toEqual([]);
  });
}

test('Backquote: смена атмосферы на месте без потери GameState, камеры и таргетинга', async ({ page }) => {
  const con = watchConsole(page);
  await page.goto('/?skin=s4&cp=combat');
  await lpReady(page);
  await expectPreset(page, 'sakura');
  await expect(page.locator('[data-dev-overlay]')).toHaveCount(0);
  await page.keyboard.press('Backquote');
  await expect(page.locator('[data-dev-overlay]')).toBeVisible();
  await expect(page.locator('[data-dev-mode]')).toHaveText('combat');
  await expect(page.locator('[data-dev-turn]')).toContainText('round');
  await expect(page.locator('[data-dev-seq]')).toHaveText(String(await seq(page)));
  await page.locator('[data-cp-btn="aoe"]').click();
  await lpReady(page);
  await expectCheckpoint(page, 'aoe');
  const state = await lpStateJson(page);
  const renderer = await page.evaluateHandle(() => (window as unknown as { __luprodo: Lp }).__luprodo.renderer());
  for (const p of ['twilight', 'sakura'] as const) {
    await page.locator(`[data-preset-btn="${p}"]`).click();
    await expectPreset(page, p);
    await expect(page).toHaveURL(new RegExp(`cp=aoe&preset=${p}`));
    await expectCheckpoint(page, 'aoe');
    expect(await renderer.evaluate((r) => r === (window as unknown as { __luprodo: Lp }).__luprodo.renderer())).toBe(true);
    expect(await lpStateJson(page)).toBe(state);
  }
  await page.keyboard.press('Backquote');
  await expect(page.locator('[data-dev-overlay]')).toHaveCount(0);
  con.report(test.info());
  expect(con.errors).toEqual([]);
});

test('Split-Side VN диалог: портреты по бокам, речевое облачко → бросок', async ({ page }) => {
  const con = watchConsole(page);
  await page.goto('/?cp=dialogue');
  await lpReady(page);
  await expectCheckpoint(page, 'dialogue');
  await expect(page.locator('.lp-vn')).toBeVisible();
  await expect(page.locator('[data-dialogue-bubble]')).toBeVisible();
  await expect(page.locator('.lp-vn__flank')).toHaveCount(2);
  await page.locator('.lp-vn__optbtn').first().click();
  await expect(page.locator('.lp-rollview')).toBeVisible();
  con.report(test.info());
  expect(con.errors).toEqual([]);
});

test('Тултип хотбара: значения фактов разделены зазором', async ({ page }) => {
  const con = watchConsole(page);
  await page.goto('/?cp=combat');
  await lpReady(page);
  await page.locator('.lp-hotbar .lp-slot').first().hover();
  await expect(page.locator('.lp-tip')).toBeVisible();
  const ddStyle = await page.locator('.lp-tip__fact dd').first().evaluate((el) => {
    const s = getComputedStyle(el);
    return { display: s.display, columnGap: s.columnGap };
  });
  expect(ddStyle.display).toMatch(/flex/);
  expect(Number.parseFloat(ddStyle.columnGap)).toBeGreaterThanOrEqual(4);
  con.report(test.info());
  expect(con.errors).toEqual([]);
});

test('«Авторы / Credits»: CC-BY волк, SRD 5.2.1, шрифты — из ATTRIBUTION.md', async ({ page }) => {
  const con = watchConsole(page);
  await page.goto('/');
  await page.locator('[data-credits-btn]').click();
  await expect(page).toHaveURL(/credits=1/);
  const ccby = page.locator('[data-credits-ccby]');
  await expect(ccby).toContainText('[Animated] Wolf');
  await expect(ccby).toContainText('CoinCoin');
  await expect(ccby).toContainText('CC-BY-4.0');
  const srd = page.locator('[data-credits-srd]');
  await expect(srd).toContainText('System Reference Document 5.2.1');
  await expect(srd).toContainText('Creative Commons Attribution 4.0 International License');
  await expect(page.locator('[data-credits]')).toContainText('Pixelify Sans');
  await expect(page.locator('[data-credits]')).toContainText('Google Gemini');
  await page.locator('[data-lang-btn="en"]').click();
  await expect(page.locator('#cr-title')).toHaveText('Credits');
  await page.goBack();
  await expect(page.locator('[data-menu-new]')).toBeVisible();
  con.report(test.info());
  expect(con.errors).toEqual([]);
});

test('URL: ui=0, seed, debug API и F9 без HUD, EN, «Назад» в меню, галерея', async ({ page }) => {
  const con = watchConsole(page);
  await page.goto('/?skin=s4&cp=inventory&lang=en&ui=0&seed=42');
  await lpReady(page);
  await expect(page.locator('.lp-ui')).toHaveCount(0);
  await page.evaluate(() => (window as unknown as { __luprodo: Lp }).__luprodo.setPreset('twilight'));
  await expectPreset(page, 'twilight');
  await page.keyboard.press('F9');
  await expectPreset(page, 'sakura');
  await expect(page).toHaveURL(/cp=inventory&preset=sakura&seed=42&lang=en&ui=0/);
  await page.goto('/?lang=en');
  await page.locator('[data-menu-new]').click();
  await lpReady(page);
  await expect(page.locator('.lp-ui--bg3')).toHaveAttribute('lang', 'en');
  await page.goBack();
  await expect(page.locator('[data-menu-new]')).toBeVisible();
  await page.goto('/?gallery=1&layout=diablo&scene=combat');
  await expect(page.locator('.lp-ui--diablo')).toBeVisible();
  con.report(test.info());
  expect(con.errors).toEqual([]);
});

test('Живая сессия и тактический ИИ: передача хода врагу и возврат управления без зависаний', async ({ page }) => {
  const con = watchConsole(page);
  await page.goto('/?cp=combat&seed=42');
  await lpReady(page);
  await expectCheckpoint(page, 'combat');

  const initial = await page.evaluate(() => {
    const lp = (window as unknown as { __luprodo: Lp }).__luprodo;
    const st = lp.state();
    const actorId = st.combat?.turn.actorId;
    return {
      mock: lp.session.debug.mock,
      mode: st.mode,
      seq: st.seq,
      actorId,
      controller: actorId ? st.entities[actorId]?.controller : undefined,
      turnKey: st.combat ? `${st.combat.round}:${st.combat.index}:${actorId}` : undefined,
    };
  });
  expect(initial.mock).toBe(false);
  expect(initial.mode).toBe('combat');
  expect(initial.actorId).toBeTruthy();
  expect(initial.controller).not.toBe('ai');

  // Подписываемся на обновления сессии, чтобы зафиксировать ход(ы) ИИ даже если они пройдут быстрее опроса.
  await page.evaluate(() => {
    const w = window as unknown as {
      __luprodo: Lp;
      __e2eAiTracker?: { aiTurns: string[]; unsub(): void };
    };
    w.__e2eAiTracker?.unsub();
    const aiTurns: string[] = [];
    const record = () => {
      const st = w.__luprodo.state();
      if (st.mode !== 'combat' || !st.combat) return;
      const id = st.combat.turn.actorId;
      const key = `${st.combat.round}:${st.combat.index}:${id}`;
      if (st.entities[id]?.controller === 'ai' && aiTurns[aiTurns.length - 1] !== key) aiTurns.push(key);
    };
    record();
    const unsub = w.__luprodo.session.subscribe(record);
    w.__e2eAiTracker = { aiTurns, unsub };
  });

  try {
    const getSnapshot = () =>
      page.evaluate(() => {
        const w = window as unknown as { __luprodo: Lp; __e2eAiTracker?: { aiTurns: string[] } };
        const st = w.__luprodo.state();
        const actorId = st.combat?.turn.actorId;
        const pendingWho = st.pendingReaction?.who;
        return {
          mode: st.mode,
          seq: st.seq,
          actorId,
          controller: actorId ? st.entities[actorId]?.controller : undefined,
          pendingReactionForPlayer: !!pendingWho && st.entities[pendingWho]?.controller !== 'ai',
          turnKey: st.combat ? `${st.combat.round}:${st.combat.index}:${actorId}` : undefined,
          aiTurns: w.__e2eAiTracker?.aiTurns ?? [],
        };
      });

    // Завершаем ход(ы) партии, пока очередь не дойдёт до врага под управлением ИИ.
    for (let i = 0; i < 6; i++) {
      const snap = await getSnapshot();
      if (snap.mode !== 'combat' || snap.aiTurns.length > 0) break;
      const endBtn = page.locator('.lp-endturn.is-ready');
      await expect(endBtn).toBeVisible();
      await expect(endBtn).toBeEnabled();
      await endBtn.click();
      await expect
        .poll(
          async () => {
            const next = await getSnapshot();
            return next.mode !== 'combat' || next.aiTurns.length > 0 || next.turnKey !== snap.turnKey;
          },
          { timeout: 15_000 },
        )
        .toBe(true);
    }

    const duringOrAfterAi = await getSnapshot();
    expect(duringOrAfterAi.aiTurns.length, 'должен выполниться хотя бы один ход ИИ').toBeGreaterThan(0);

    // Ждём завершения всех подряд идущих ходов ИИ (и отклоняем всплывшую реакцию игрока, если она случится).
    const deadline = Date.now() + 45_000;
    while (Date.now() < deadline) {
      const snap = await getSnapshot();
      if (snap.mode !== 'combat' || (snap.controller !== 'ai' && !snap.pendingReactionForPlayer)) break;
      if (snap.pendingReactionForPlayer) {
        const declineBtn = page.locator('.lp-reaction__actions .lp-btn--ghost');
        if (await declineBtn.isVisible()) await declineBtn.click();
      }
      await page.waitForTimeout(200);
    }

    const final = await getSnapshot();
    expect(final.mode !== 'combat' || final.controller !== 'ai', 'ход должен вернуться партии или завершить бой').toBe(
      true,
    );
    expect(final.seq).toBeGreaterThan(initial.seq);
    await lpReady(page);
  } finally {
    await page.evaluate(() => {
      const w = window as unknown as { __e2eAiTracker?: { unsub(): void } };
      w.__e2eAiTracker?.unsub();
      delete w.__e2eAiTracker;
    });
  }

  con.report(test.info());
  expect(con.errors).toEqual([]);
});

test('QuickSave (F5) → «Продолжить» в главном меню → восстановление состояния боя', async ({ page }) => {
  const con = watchConsole(page);
  await page.goto('/?cp=combat&seed=42');
  await lpReady(page);
  await expectCheckpoint(page, 'combat');

  const before = await page.evaluate(() => {
    const lp = (window as unknown as { __luprodo: Lp }).__luprodo;
    const st = lp.state();
    return {
      mock: lp.session.debug.mock,
      mode: st.mode,
      seq: st.seq,
      round: st.combat?.round,
      actorId: st.combat?.turn.actorId,
      preset: lp.preset,
    };
  });
  expect(before.mock).toBe(false);
  expect(before.mode).toBe('combat');

  await page.keyboard.press('F5');
  await expect(page.locator('[data-save-toast]')).toBeVisible();
  await expect(page.locator('[data-save-toast]')).toHaveText('Игра сохранена');

  await page.goto('/');
  const continueBtn = page.locator('[data-menu-continue]');
  await expect(continueBtn).toBeEnabled();
  await expect(page.locator('#hub-saves')).toHaveText(/Бой · раунд \d+ · \d{2}:\d{2}/);

  await continueBtn.click();
  await lpReady(page);

  const after = await page.evaluate(() => {
    const lp = (window as unknown as { __luprodo: Lp }).__luprodo;
    const st = lp.state();
    return {
      mock: lp.session.debug.mock,
      mode: st.mode,
      seq: st.seq,
      round: st.combat?.round,
      actorId: st.combat?.turn.actorId,
      preset: lp.preset,
    };
  });
  expect(after).toEqual(before);

  con.report(test.info());
  expect(con.errors).toEqual([]);
});

test('Этап 3A UI: тактическая сфера HP/движения, ноль колокольчиков и буквенных иконок, data-preset', async ({ page }) => {
  const con = watchConsole(page);
  await page.goto('/?cp=combat&preset=sakura');
  await lpReady(page);
  await expectCheckpoint(page, 'combat');
  await expect(page.locator('.lp-ui--bg3')).toHaveAttribute('data-preset', 'sakura');
  await expect(page.locator('.lp-tactical-orb')).toBeVisible();
  await expect(page.locator('.lp-tactical-orb__ring')).toBeVisible();
  await expect(page.locator('.lp-turnmark, .lp-bell')).toHaveCount(0);
  await expect(page.locator('.lp-resources .lp-monogram, .lp-hotbar .lp-monogram')).toHaveCount(0);
  con.report(test.info());
  expect(con.errors).toEqual([]);
});

test('Этап 3C Редактор персонажей BG3: настройка, сохранение в ростер и 0 ошибок', async ({ page }) => {
  const con = watchConsole(page);
  await page.goto('/');
  await page.locator('[data-menu-creator]').click();
  await expect(page.locator('[data-creator]')).toBeVisible();
  const nameInput = page.locator('[data-creator] .cc-name input');
  await nameInput.fill('Ария Лупродо');
  await page.locator('[data-creator-tab="appearance"]').click();
  await page.locator('[data-creator-save]').click();
  await expect(page.locator('[data-creator]')).toContainText('Ария Лупродо');
  con.report(test.info());
  expect(con.errors).toEqual([]);
});

test('Этап 3D Симулятор битв: 4 арены, Зал Магии и запуск живого боя', async ({ page }) => {
  const con = watchConsole(page);
  await page.goto('/');
  await page.locator('[data-menu-simulator]').click();
  await expect(page.locator('[data-battle-lobby]')).toBeVisible();
  for (const arena of ['trialCourtyard', 'academyHall', 'provincialRoad', 'throneHall']) {
    await expect(page.locator(`[data-arena-card="${arena}"]`)).toBeVisible();
  }
  await page.locator('[data-arena-card="academyHall"]').click();
  await page.locator('[data-battle-mode="pvp"]').click();
  await page.locator('[data-battle-mode="pve"]').click();
  await page.locator('[data-battle-start]').click();
  await lpReady(page);
  const st = await page.evaluate(() => {
    const lp = (window as unknown as { __luprodo: Lp }).__luprodo;
    const s = lp.state();
    return { mode: s.mode, mapId: s.mapId, mock: lp.session.debug.mock };
  });
  expect(st).toEqual({ mode: 'combat', mapId: 'academyHall', mock: false });
  await expect(page.locator('.lp-tactical-orb')).toBeVisible();
  con.report(test.info());
  expect(con.errors).toEqual([]);
});

test('Этап 4 RollView: 3D canvas отображается и нет сырых отладочных ID', async ({ page }) => {
  const con = watchConsole(page);
  await page.goto('/?cp=roll');
  await lpReady(page);
  await expectCheckpoint(page, 'roll');
  const canvas = page.locator('.lp-rollview canvas').first();
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  expect(box?.width ?? 0).toBeGreaterThan(0);
  expect(box?.height ?? 0).toBeGreaterThan(0);
  await expect(page.locator('.lp-rollview[data-roll-state]:not([data-roll-state="rolling"])')).toBeVisible();
  const rollText = (await page.locator('.lp-rollview').textContent()) ?? '';
  expect(rollText).not.toMatch(/#\d+|бросок #|roll #|·[a-z0-9]{2,}/i);
  con.report(test.info());
  expect(con.errors).toEqual([]);
});

test('Этап 4 Исследование: Escape останавливает движение по двору без ошибок', async ({ page }) => {
  const con = watchConsole(page);
  await page.goto('/?cp=start');
  await lpReady(page);
  await expectCheckpoint(page, 'start');
  const started = await page.evaluate(() => {
    const lp = (window as unknown as { __luprodo: Lp }).__luprodo;
    const leader = lp.state().party.leader;
    const res = lp.session.send({
      t: 'moveTo',
      actor: leader,
      dest: { x: 22.25, y: 0, z: 11.75 },
      group: true,
    });
    return { ok: res.ok, leader, moving: lp.session.live.isMoving(leader) };
  });
  expect(started.ok).toBe(true);
  expect(started.moving).toBe(true);
  await page.waitForTimeout(120);
  await page.keyboard.press('Escape');
  await expect
    .poll(() =>
      page.evaluate((leader) => {
        const lp = (window as unknown as { __luprodo: Lp }).__luprodo;
        return {
          moving: lp.session.live.isMoving(leader),
          hasPaths: Object.keys(lp.state().paths ?? {}).length > 0,
          mode: lp.state().mode,
        };
      }, started.leader),
    )
    .toEqual({ moving: false, hasPaths: false, mode: 'exploration' });
  await expect(page.locator('.lp-pause')).toHaveCount(0);
  con.report(test.info());
  expect(con.errors).toEqual([]);
});

test('Этап 4 Редактор: 6 видов, паладин/следопыт и черты 4-го уровня сохраняются', async ({ page }) => {
  const con = watchConsole(page);
  await page.goto('/');
  await page.locator('[data-menu-creator]').click();
  await expect(page.locator('[data-creator]')).toBeVisible();
  await expect(page.locator('[data-creator-species]')).toHaveCount(6);
  for (const species of ['elf', 'dwarf', 'tiefling'] as const) {
    const card = page.locator(`[data-creator-species="${species}"]`);
    await card.click();
    await expect(card).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator(`[data-creator-species-traits="${species}"]`)).toBeVisible();
  }
  await page.locator('[data-creator-tab="class"]').click();
  await expect(page.locator('[data-creator-class="paladin"]')).toBeVisible();
  await expect(page.locator('[data-creator-class="ranger"]')).toBeVisible();
  await page.locator('[data-creator-class="paladin"]').click();
  await expect(page.locator('[data-creator-class="paladin"]')).toHaveAttribute('aria-pressed', 'true');
  const levelOut = page.locator('[data-creator-level]');
  while (Number(await levelOut.textContent()) < 4) {
    await page.locator('[data-creator-level-up]').click();
  }
  await expect(levelOut).toHaveText('4');
  const toughFeat = page.locator('[data-creator-feat="tough"]');
  await expect(toughFeat).toBeVisible();
  await toughFeat.click();
  await expect(toughFeat).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-creator-class="ranger"]').click();
  await expect(page.locator('[data-creator-class="ranger"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-creator-level-up]').click();
  await expect(levelOut).toHaveText('5');
  await expect(toughFeat).toBeVisible();
  await expect(toughFeat).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-creator-errors="0"]')).toBeVisible();
  await page.locator('[data-creator-name]').fill('Элира Следопыт');
  await page.locator('[data-creator-save]').click();
  await expect(page.locator('[data-creator-toast="ok"]')).toBeVisible();
  await expect(page.locator('[data-creator-roster]')).toContainText('Элира Следопыт');
  con.report(test.info());
  expect(con.errors).toEqual([]);
});

test('Этап 4 Симулятор битв: вкладка онлайн-комнаты открывает браузер комнат без ошибок', async ({ page }) => {
  const con = watchConsole(page);
  await page.route('http://127.0.0.1:8787/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/health') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
    }
    if (url.pathname === '/rooms') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rooms: [] }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
  });
  await page.goto('/');
  await page.locator('[data-menu-simulator]').click();
  await expect(page.locator('[data-battle-lobby]')).toBeVisible();
  const onlineToggle = page.getByRole('button', { name: 'Онлайн-комната' });
  await onlineToggle.click();
  await expect(onlineToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.bl-directory')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Создать комнату' })).toBeEnabled();
  const joinBtn = page.getByRole('button', { name: 'Войти по коду' });
  await expect(joinBtn).toBeDisabled();
  await page.locator('.bl-join input.bl-code').fill('ABC123');
  await expect(joinBtn).toBeEnabled();
  await expect(page.locator('.bl-light--online')).toBeVisible();
  con.report(test.info());
  expect(con.errors).toEqual([]);
});
