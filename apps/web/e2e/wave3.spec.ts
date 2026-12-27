import type { S4Renderer } from '@luprodo/skin-s4';
import { expect, type Page, test } from '@playwright/test';

async function ready(page: Page, mapId: string) {
  await expect(page.locator('[data-game][data-ready="1"]')).toBeVisible({ timeout: 30000 });
  await expect(page.locator('[data-fallback]')).toHaveCount(0);
  expect(
    await page.evaluate(async () => {
      const api = window.__luprodo;
      if (!api) throw Error('Missing host');
      api.session.setAutoAi?.(false);
      await api.ready();
      const renderer = api.renderer() as S4Renderer;
      return { mapId: api.state().mapId, field: !!renderer.scene3d?.three.scene.getObjectByName('field') };
    }),
  ).toEqual({ mapId, field: true });
}

for (const [map, weather, owner] of [
  ['floodedArchive', 'storm', 'youngObsidianDragon'],
  ['skyOrrery', 'fog', 'stormTempestGiant'],
  ['eclipseForge', 'sakura', 'imperialEclipseEmperor'],
] as const) {
  test(`${map}: launch weather and lair from the simulator`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/?page=battle&lang=en');
    await page.locator(`[data-arena-card="${map}"]`).click();
    await page.locator('[data-field-weather]').selectOption(weather);
    await page.locator('[data-field-lair]').check();
    await page.getByRole('button', { name: /Select the owner/ }).click();
    await page.locator('[data-battle-start]').click();
    await ready(page, map);
    await expect(page.locator('.lp-field-hud')).toHaveAttribute('data-weather', weather);
    await expect(page.locator('.lp-field20')).toHaveCount(1);
    expect(
      await page.evaluate(() => {
        const state = window.__luprodo?.state();
        const id = state?.combat?.field?.owner;
        return id && state?.entities[id]?.templateId;
      }),
    ).toBe(owner);

    if (map === 'floodedArchive') {
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(page.locator('.lp-hand-rail')).toBeVisible();
      const chalk = page.getByRole('button', { name: 'Chalk', exact: true });
      await expect(chalk).toBeVisible();
      const bottom = await chalk.evaluate((button) => button.getBoundingClientRect().bottom);
      expect(await page.locator('.lp-field-hud').evaluate((hud) => hud.getBoundingClientRect().top)).toBeGreaterThan(
        bottom,
      );
    }
    if (map === 'eclipseForge') {
      const chalk = page.getByRole('button', { name: 'Chalk', exact: true });
      await chalk.click();
      const bottom = await page.locator('.lp-topbar__btns').evaluate((row) => row.getBoundingClientRect().bottom);
      expect(await page.locator('.lp-chalk').evaluate((panel) => panel.getBoundingClientRect().top)).toBeGreaterThan(
        bottom,
      );
      await chalk.click();
      await page.locator('.lp-field-hud button').click();
      await expect(page.locator('.lp-field-hud button')).toHaveAttribute('aria-expanded', 'true');
      await page.evaluate(() => {
        const api = window.__luprodo;
        if (!api) throw Error('Missing host');
        const { seq, party } = api.state();
        api.session.presentation.enqueue([{ t: 'turnStarted', actor: party.leader, seq: seq + 1 }]);
      });
      await expect(page.locator('.lp-cbanner')).toBeVisible();
      const fieldBottom = await page.locator('.lp-field-hud').evaluate((hud) => hud.getBoundingClientRect().bottom);
      expect(await page.locator('.lp-cbanner').evaluate((card) => card.getBoundingClientRect().top)).toBeGreaterThan(
        fieldBottom,
      );
    }
  });
}

async function dialogue(page: Page, option?: string) {
  await expect(page.locator('[data-dialogue-bubble]')).toBeVisible();
  await page.evaluate(async (choice) => {
    const session = window.__luprodo?.session;
    if (!session) throw Error('Missing session');
    for (let i = 0; i < 12; i++) {
      const dlg = session.getState().dialogue;
      if (!dlg) return;
      const node = session.content.dialogues[dlg.dialogueId]?.nodes[dlg.nodeId];
      const result =
        node?.kind === 'choice' && choice
          ? session.send({ t: 'dialogueChoose', optionId: choice })
          : session.send({ t: 'dialogueContinue' });
      if (!result.ok) throw Error(JSON.stringify(result.reasons));
      await session.presentation.idle();
    }
    throw Error('Dialogue did not finish');
  }, option);
}

async function win(page: Page, weather: string) {
  await expect(page.locator('.lp-field-hud')).toHaveAttribute('data-weather', weather);
  await expect(page.locator('.lp-echo-voice')).toBeVisible();
  // Prepare only the last turn. The live transport, victory queue, camp and end screens run normally.
  await page.evaluate(() => {
    const session = window.__luprodo?.session;
    if (!session) throw Error('Missing session');
    const state = structuredClone(session.getState());
    if (!state.combat) throw Error('Missing combat');
    const actor = state.party.leader;
    state.combat.index = state.combat.order.findIndex((e) => e.entityId === actor);
    state.combat.turn.actorId = actor;
    for (const c of Object.values(state.entities)) {
      if (c.faction !== 'hostile') continue;
      c.hp.current = 0;
      c.life.state = 'dead';
    }
    session.debug.load(state);
    const result = session.send({ t: 'endTurn', actor });
    if (!result.ok) throw Error(JSON.stringify(result.reasons));
  });
}

test('The Fifth Echo: hub → both camps → all three entries with the original choices', async ({ page }) => {
  test.setTimeout(120000);
  await page.goto('/?lang=en');
  await page.locator('[data-menu-echo]').click();
  await ready(page, 'floodedArchive');
  await dialogue(page, 'riya');
  await win(page, 'fog');
  await page.getByRole('button', { name: 'Rest and talk' }).click();
  await dialogue(page, 'riya');
  await win(page, 'rain');
  await dialogue(page, 'ledger');
  const next = page.getByRole('button', { name: 'Next entry' });
  await next.click();
  await expect(page).toHaveURL(/scenario=stage0-echo-orrery/);
  await ready(page, 'skyOrrery');
  await dialogue(page, 'cross');
  await win(page, 'storm');
  await dialogue(page, 'trail');
  await next.click();
  await expect(page).toHaveURL(/scenario=stage0-echo-forge/);
  await ready(page, 'eclipseForge');
  await dialogue(page, 'ask');
  await win(page, 'sakura');
  await page.getByRole('button', { name: /Move on · no rest/ }).click();
  await dialogue(page);
  await win(page, 'eclipse');
  await dialogue(page, 'riya');
  expect(await page.evaluate(() => window.__luprodo?.state().flags)).toMatchObject({
    'w3.kept.riya': true,
    'w3.ending.writing': true,
    'scene.outcome': 'victory',
  });
  await expect(next).toHaveCount(0);
});
