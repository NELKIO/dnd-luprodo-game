import type { LiveGameSession } from '@luprodo/game';
import { expect, type Page, test } from '@playwright/test';

const leaders = ['astralStarTitan', 'pitFiendSovereign', 'eclipseArchlich', 'ancientMagmaWyrm'];
async function checkViewport(page: Page, mobile: boolean) {
  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    return { x: root.scrollWidth - innerWidth, y: root.scrollHeight - innerHeight };
  });
  expect(overflow.x).toBeLessThanOrEqual(1);
  if (!mobile) expect(overflow.y).toBeLessThanOrEqual(1);
}

for (const mobile of [false, true]) {
  test.describe(mobile ? '390×844' : 'desktop', () => {
    test.use({
      hasTouch: mobile,
      isMobile: mobile,
      viewport: mobile ? { width: 390, height: 844 } : { width: 1600, height: 940 },
    });
    const press = async (page: Page, selector: string) => {
      const button = page.locator(selector).first();
      if (mobile) await button.tap();
      else await button.click();
    };
    test('Arcanum IX at 17, Spell Mastery at 18 and tabletop resources', async ({ page }) => {
      await page.goto('/');
      const pick = (s: string) => press(page, s);
      await pick('[data-menu-creator]');
      await pick('[data-creator-tab="class"]');
      await pick('[data-creator-class="warlock"]');
      await expect(page.locator('[data-creator-level-pick]')).toHaveCount(20);
      await pick('[data-creator-level-pick="17"]');
      await expect(page.locator('[data-creator-stat="pb"] b')).toHaveText('+6');
      await pick('[data-creator-tab="skills"]');
      const ix = page.locator('[data-creator-arcanum-circle="9"]');
      await expect(ix.locator('h3')).toContainText('IX');
      await pick('[data-creator-arcanum="powerWordKill"]');
      await expect(ix.locator('[aria-pressed="true"]')).toHaveAttribute('data-creator-arcanum', 'powerWordKill');
      await expect(page.locator('[data-creator-errors="0"]')).toBeAttached();
      await checkViewport(page, mobile);
      await pick('[data-creator-tab="class"]');
      await pick('[data-creator-class="wizard"]');
      await pick('[data-creator-level-pick="17"]');
      await pick('[data-creator-upgrade]');
      await expect(page.locator('[data-level-target="18"]')).toHaveAttribute('aria-pressed', 'true');
      await pick('[data-level-apply]');
      await expect(page.locator('[data-creator-upgrade]')).toBeEnabled();
      await pick('[data-creator-tab="skills"]');
      for (const circle of [1, 2]) {
        const group = page.locator(`[data-creator-spell-mastery-circle="${circle}"]`);
        await expect(group.locator('[aria-pressed="true"]')).toHaveCount(1);
        const other = group.locator('[data-creator-spell-mastery][aria-pressed="false"]').first();
        if (await other.count()) {
          const id = await other.getAttribute('data-creator-spell-mastery');
          await pick(`[data-creator-spell-mastery="${id}"]`);
          await expect(group.locator('[aria-pressed="true"]')).toHaveAttribute('data-creator-spell-mastery', id ?? '');
        }
      }
      await expect(page.locator('[data-creator-errors="0"]')).toBeAttached();
      await pick('.cc-sheet-toggle');
      for (const lang of ['en', 'ru']) {
        const tools = page.locator('details.cc-tools');
        if (!(await page.locator(`[data-lang-btn="${lang}"]:visible`).count())) await pick('details.cc-tools summary');
        await pick(`[data-lang-btn="${lang}"]:visible`);
        if ((await tools.getAttribute('open')) !== null) await pick('details.cc-tools summary');
        await expect(page.locator('[data-sheet-spell-mastery] h3')).toHaveText(
          lang === 'en' ? 'Spell Mastery' : 'Мастерство заклинаний',
        );
        await expect(page.locator('[data-sheet-spell-mastery] .cc-line')).toHaveCount(2);
        await expect(page.locator('[data-sheet-pool="slot9"]')).toContainText('IX');
        await checkViewport(page, mobile);
      }
    });

    test('Lobby recruits L18 heroes and starts a seeded CR20 encounter', async ({ page }) => {
      test.setTimeout(120000);
      const pick = (s: string) => press(page, s);
      await page.goto('/');
      await pick('[data-menu-simulator]');
      await pick('[data-battle-mode="pve"]');
      const clear = async (team: string) => {
        const selector = `[data-team="${team}"] [data-slot-remove]`;
        while (await page.locator(selector).count()) await pick(selector);
      };
      await clear('alpha');
      await pick('[data-team="alpha"] .bl-recruit');
      await pick('[data-alpha-tab="archetypes"]');
      await expect(page.locator('[data-archetype-level]')).toHaveCount(20);
      await pick('[data-archetype-level="18"]');
      for (const id of ['classWizard', 'classWarlock', 'classFighter']) await pick(`[data-pick-archetype="${id}"]`);
      await checkViewport(page, mobile);
      await pick('[data-team="beta"] .bl-recruit');
      await pick('[data-beta-tab="encounters"]');
      for (const id of ['astralTitanSanctum', 'infernalSovereignCourt', 'archlichEclipseSpire', 'ancientWyrmCataclysm'])
        await expect(page.locator(`[data-encounter-preset="${id}"]`)).toBeVisible();
      await pick('[data-beta-tab="bestiary"]');
      for (const id of leaders) await expect(page.locator(`[data-bestiary-enemy="${id}"]`)).toBeVisible();
      await clear('beta');
      await pick('[data-bestiary-enemy="ancientMagmaWyrm"]');
      await page.locator('[data-battle-seed]').fill('l18-live');
      await pick('[data-battle-start]');
      await expect(page.locator('[data-ready="1"]').first()).toBeVisible({ timeout: 60000 });
      const result = await page.evaluate(() => {
        const session = (window as Window & { __luprodo?: { session: LiveGameSession } }).__luprodo?.session;
        if (!session) throw Error('Missing battle session');
        session.setAutoAi?.(false);
        const actors = Object.values(session.getState().entities);
        const hero = (id: string) => actors.find((c) => c.classes.some((cl) => cl.classId === id && cl.level === 18));
        return {
          boss: actors.some((c) => c.templateId === 'ancientMagmaWyrm'),
          surge: hero('fighter')?.resources.actionSurge?.max,
          mastery: Object.keys(hero('wizard')?.spellMastery ?? {}),
          slots: hero('wizard')?.resources.spellSlot?.byLevelMax?.[8],
          arcanum: hero('warlock')?.mysticArcanum?.[9],
        };
      });
      expect(result).toEqual({ boss: true, surge: 2, mastery: ['1', '2'], slots: 1, arcanum: 'powerWordKill' });
      const cast = await page.evaluate(() => {
        const session = (window as Window & { __luprodo?: { session: LiveGameSession } }).__luprodo?.session;
        if (!session) throw Error('Missing battle session');
        let caster: string | undefined;
        for (let step = 0; step < 24; step++) {
          const state = session.getState();
          const actor = state.combat?.turn.actorId;
          if (!actor) throw Error('Combat ended before the wizard turn');
          if (state.pendingReaction) {
            session.send({ t: 'reaction', promptId: state.pendingReaction.id, accept: false });
            continue;
          }
          if (caster) return state.entities[caster]?.resources.spellSlot?.byLevel?.[8];
          const mage = state.entities[actor];
          if (!mage?.classes.some((c) => c.classId === 'wizard')) {
            const end = session.send({ t: 'endTurn', actor });
            if (!end.ok) throw Error(JSON.stringify(end.reasons));
            continue;
          }
          const boss = Object.values(state.entities).find((c) => c.templateId === 'ancientMagmaWyrm');
          if (!boss || !mage.actions.includes('meteorSwarm')) throw Error('Missing target or Meteor Swarm');
          const { x, y, z } = boss.pos;
          const sent = session.send({
            t: 'useAction',
            actor,
            action: 'meteorSwarm',
            slotLevel: 9,
            targets: { points: [boss.pos, { x: x + 1, y, z }, { x, y, z: z + 1 }, { x: x + 1, y, z: z + 1 }] },
          });
          if (!sent.ok) throw Error(JSON.stringify(sent.reasons));
          caster = actor;
        }
        throw Error('Could not resolve Meteor Swarm');
      });
      expect(cast).toBe(0);
      await checkViewport(page, mobile);
    });
  });
}
