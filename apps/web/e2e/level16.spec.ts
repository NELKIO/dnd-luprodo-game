import { expect, type Locator, type Page, test } from '@playwright/test';

const ROSTER_KEY = 'luprodo.roster.v1';
const LEVEL_CAP = 18;
const B16_BOSS_IDS = ['solarSeraph', 'dreadLichSovereign', 'abyssalBalorOverlord', 'imperialEclipseEmperor'] as const;
const PREFERRED_BOSS_ID = 'abyssalBalorOverlord';
const L16_ENCOUNTER_PRESETS = ['lichCitadel', 'eclipseThrone'] as const;
const PREFERRED_L8_SPELLS = [
  'befuddlement',
  'powerWordStun',
  'dominateMonster',
  'maze',
  'mindBlank',
  'holyAura',
  'sunburst',
  'horridWilting',
  'incendiaryCloud',
  'earthquake',
  'maddeningDarkness',
  'antimagicField',
] as const;

const FOOTPRINT_RADIUS: Readonly<Record<string, number>> = {
  tiny: 0.25,
  small: 0.5,
  medium: 0.5,
  large: 1,
  huge: 1.5,
  gargantuan: 2,
};

const MYSTIC_ARCANUM_HEADING_RE = /mystic\s+arcanum|(?:мистическ|таинственн|тайн)\S*\s+арканум/i;
const TAB_COMMON_RE = /^(?:Общее|Common)$/i;
const TAB_SPELLS_RE = /^(?:Заклинания|Spells)$/i;
const TAB_ALL_RE = /^(?:Все|All)$/i;
const PREV_PAGE_SEL = 'button[aria-label="Предыдущая страница"], button[aria-label="Previous page"]';
const NEXT_PAGE_SEL = 'button[aria-label="Следующая страница"], button[aria-label="Next page"]';
const ARCANUM_SECTION_SEL =
  '[id="cc-sec-field.mysticArcanum"], [id="cc-sec-mysticArcanum"], [data-creator-mystic-arcanum-section]';

type Vec3 = { x: number; y: number; z: number };
type UiTextLike = { key: string; params?: Record<string, unknown> } | { text: string };
type CreatureLike = {
  id: string;
  templateId: string;
  faction: 'party' | 'hostile' | 'neutral';
  controller: string;
  pos: Vec3;
  size: string;
  hp: { current: number; max: number; temp: number };
  life: { state: string };
  summon?: unknown;
  classes: { classId: string; level: number; subclassId?: string }[];
  features: string[];
  actions: string[];
  mysticArcanum?: Partial<Record<6 | 7 | 8, string>>;
  resources: Record<string, { current: number; max: number; byLevel?: number[]; byLevelMax?: number[] }>;
};
type GameStateLike = {
  mode: string;
  seq: number;
  entities: Record<string, CreatureLike>;
  combat?: {
    round: number;
    index: number;
    turn: {
      actorId: string;
      movementLeft: number;
      actionUsed: number;
      bonusUsed: boolean;
      attacksLeft: number;
    };
  };
  pendingReaction?: { id: string; who: string; reaction: string };
};
type HotbarSlotLike = {
  id: string;
  choice: { action: string; slotLevel?: number; variant?: string };
  name: UiTextLike;
  weaponName?: UiTextLike;
  enabled: boolean;
  spellLevel?: number;
  targeting: string;
  range?: number;
  aoe?: { shape: string; size: number };
};
type HotbarLike = {
  actorId: string;
  tabs: { id: string; slots: HotbarSlotLike[] }[];
};
type ActionDefLike = {
  id: string;
  name?: string;
  spell?: { level: number };
  targeting?: { type: string; shape?: string; origin?: string; side?: string; filter?: unknown };
};
type RecordedEvent = {
  seq: number;
  t: string;
  actor?: string;
  who?: string;
  source?: string;
  target?: string;
  action?: string;
  res?: string;
  level?: number;
  delta?: number;
  amount?: number;
  roll?: { kind: string; who: string; against?: string; outcome: string };
};
type CompiledMapLike = {
  cols: number;
  rows: number;
  def: { cell: number };
  walkable: ArrayLike<number | boolean>;
  height: ArrayLike<number>;
};
type SessionLike = {
  getState(): GameStateLike;
  send(cmd: Record<string, unknown>): { ok: boolean; reasons?: unknown[] };
  onEvents(fn: (events: RecordedEvent[]) => void): () => void;
  setAutoAi?(enabled: boolean): void;
  content: {
    actions: Record<string, ActionDefLike>;
    loc: { ru: Record<string, string>; en: Record<string, string> };
  };
  map: CompiledMapLike;
  vm: { hotbar(actorId: string): HotbarLike };
  input: { mode: { kind: string; picked?: string[]; needed?: number } };
};
type DebugWindow = Window & {
  __luprodo?: {
    ready(): Promise<void>;
    state(): GameStateLike;
    session: SessionLike;
  };
  __l16Events?: RecordedEvent[];
};

type SavedDraft = {
  id?: string;
  name?: string;
  classId?: string;
  level?: number;
  mysticArcanum?: Partial<Record<6 | 7 | 8, string>>;
  extraFeats?: Record<string, { featId?: string; asiBonuses?: Record<string, number> }>;
};

type SlotMeta = {
  found: boolean;
  enabled: boolean;
  tabId: string;
  name: string;
  weaponName?: string;
  spellLevel?: number;
  targeting: string;
  range?: number;
  aoeShape?: string;
  targetAlly: boolean;
};

function attachErrorListeners(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('requestfailed', (req) => {
    const text = req.failure()?.errorText ?? 'unknown';
    if (text === 'net::ERR_ABORTED') return;
    errors.push(`requestfailed: ${req.method()} ${req.url()} (${text})`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) errors.push(`http ${res.status()}: ${res.request().method()} ${res.url()}`);
  });
  return errors;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function arcanumSectionLocator(page: Page): Locator {
  return page
    .locator(ARCANUM_SECTION_SEL)
    .or(
      page.locator('section.cc-sec').filter({
        has: page.locator('h2', { hasText: MYSTIC_ARCANUM_HEADING_RE }),
      }),
    )
    .first();
}

async function waitReady(page: Page): Promise<void> {
  await page.waitForFunction(() => Boolean((window as DebugWindow).__luprodo));
  await page.evaluate(async () => {
    await (window as DebugWindow).__luprodo?.ready();
  });
}

async function resolvePendingReaction(page: Page): Promise<void> {
  for (let i = 0; i < 6; i++) {
    const pending = await page.evaluate(() => (window as DebugWindow).__luprodo?.session.getState().pendingReaction);
    if (!pending) return;
    const declineBtn = page.locator('[data-reaction-action="decline"]');
    if (await declineBtn.isVisible().catch(() => false)) {
      await declineBtn.click();
    } else {
      await page.evaluate((promptId) => {
        (window as DebugWindow).__luprodo?.session.send({ t: 'reaction', promptId, accept: false });
      }, pending.id);
    }
    await waitReady(page);
  }
}

async function readEvents(page: Page): Promise<RecordedEvent[]> {
  return page.evaluate(() => (window as DebugWindow).__l16Events ?? []);
}

async function readGameSnapshot(page: Page): Promise<GameStateLike> {
  return page.evaluate(() => {
    const s = (window as DebugWindow).__luprodo?.session.getState();
    if (!s) throw new Error('__luprodo session is not mounted');
    return {
      mode: s.mode,
      seq: s.seq,
      entities: s.entities,
      ...(s.combat ? { combat: s.combat } : {}),
      ...(s.pendingReaction ? { pendingReaction: s.pendingReaction } : {}),
    };
  });
}

async function edgeDistance(page: Page, aId: string, bId: string): Promise<number> {
  return page.evaluate(
    ({ a, b, radii }) => {
      const s = (window as DebugWindow).__luprodo?.session.getState();
      const entA = s?.entities[a];
      const entB = s?.entities[b];
      if (!entA || !entB) return Number.POSITIVE_INFINITY;
      const dx = entA.pos.x - entB.pos.x;
      const dz = entA.pos.z - entB.pos.z;
      const dy = entA.pos.y - entB.pos.y;
      const rA = radii[entA.size] ?? 0.5;
      const rB = radii[entB.size] ?? 0.5;
      const gap = Math.max(0, Math.sqrt(dx * dx + dz * dz) - rA - rB);
      return Math.sqrt(gap * gap + dy * dy);
    },
    { a: aId, b: bId, radii: FOOTPRINT_RADIUS },
  );
}

async function moveActorCloser(
  page: Page,
  actorId: string,
  targetId: string,
  desiredEdgeDist: number,
): Promise<number> {
  const stepToward = async (): Promise<{ ok: boolean; dist: number; actionUsed: number }> => {
    return page.evaluate(
      ({ actor, target, desired, radii }) => {
        const session = (window as DebugWindow).__luprodo?.session;
        if (!session) throw new Error('__luprodo session is not mounted');
        const state = session.getState();
        const me = state.entities[actor];
        const foe = state.entities[target];
        const turn = state.combat?.turn;
        if (!me || !foe || !turn || turn.actorId !== actor) {
          return { ok: false, dist: Number.POSITIVE_INFINITY, actionUsed: 1 };
        }
        const calcEdge = (p: Vec3) => {
          const dx = p.x - foe.pos.x;
          const dz = p.z - foe.pos.z;
          const dy = p.y - foe.pos.y;
          const gap = Math.max(0, Math.sqrt(dx * dx + dz * dz) - (radii[me.size] ?? 0.5) - (radii[foe.size] ?? 0.5));
          return Math.sqrt(gap * gap + dy * dy);
        };
        const curEdge = calcEdge(me.pos);
        if (curEdge <= desired || turn.movementLeft < 0.5) {
          return { ok: false, dist: curEdge, actionUsed: turn.actionUsed };
        }

        const { cols, rows, def, walkable, height } = session.map;
        const cell = def.cell;
        const minCenterDist = (radii[me.size] ?? 0.5) + (radii[foe.size] ?? 0.5) + 0.15;
        const maxMove = turn.movementLeft - 0.1;
        const candidates: { pos: Vec3; score: number }[] = [];
        for (let row = 0; row < rows; row++) {
          for (let col = 0; col < cols; col++) {
            const idx = row * cols + col;
            if (!walkable[idx]) continue;
            const pos: Vec3 = { x: (col + 0.5) * cell, y: height[idx] ?? 0, z: (row + 0.5) * cell };
            const stepDist = Math.sqrt((pos.x - me.pos.x) ** 2 + (pos.z - me.pos.z) ** 2);
            if (stepDist < 0.35 || stepDist > maxMove) continue;
            const centerToFoe = Math.sqrt((pos.x - foe.pos.x) ** 2 + (pos.z - foe.pos.z) ** 2);
            if (centerToFoe < minCenterDist) continue;
            const nextEdge = calcEdge(pos);
            if (nextEdge >= curEdge - 0.05) continue;
            const score = nextEdge <= desired ? nextEdge * 0.01 + stepDist * 0.001 : nextEdge;
            candidates.push({ pos, score });
          }
        }
        candidates.sort((a, b) => a.score - b.score);
        for (const cand of candidates.slice(0, 40)) {
          const res = session.send({ t: 'moveTo', actor, dest: cand.pos });
          if (res.ok) {
            const nextState = session.getState();
            const moved = nextState.entities[actor];
            return {
              ok: true,
              dist: moved ? calcEdge(moved.pos) : curEdge,
              actionUsed: nextState.combat?.turn.actionUsed ?? 1,
            };
          }
        }
        return { ok: false, dist: curEdge, actionUsed: turn.actionUsed };
      },
      { actor: actorId, target: targetId, desired: desiredEdgeDist, radii: FOOTPRINT_RADIUS },
    );
  };

  let res = await stepToward();
  await waitReady(page);
  await resolvePendingReaction(page);

  if (res.dist > desiredEdgeDist && res.actionUsed === 0) {
    const dashed = await page.evaluate((actor) => {
      const session = (window as DebugWindow).__luprodo?.session;
      return session?.send({ t: 'useAction', actor, action: 'dash', targets: {} }).ok ?? false;
    }, actorId);
    if (dashed) {
      await waitReady(page);
      res = await stepToward();
      await waitReady(page);
      await resolvePendingReaction(page);
    }
  }
  return res.dist;
}

async function readHotbarSlotMeta(page: Page, actorId: string, actionId: string): Promise<SlotMeta> {
  return page.evaluate(
    ({ actor, action }) => {
      const session = (window as DebugWindow).__luprodo?.session;
      if (!session) throw new Error('__luprodo session is not mounted');
      const lang: 'ru' | 'en' = document.documentElement.lang === 'en' ? 'en' : 'ru';
      const dict = session.content.loc[lang];
      const resolveText = (txt: UiTextLike | undefined): string => {
        if (!txt) return '';
        return 'key' in txt ? (dict[txt.key] ?? txt.key) : txt.text;
      };
      const bar = session.vm.hotbar(actor);
      for (const tab of bar.tabs) {
        const slot = tab.slots.find((s) => s.choice.action === action);
        if (!slot) continue;
        const def = session.content.actions[action];
        const targetAlly =
          def?.targeting?.type === 'creature' &&
          (def.targeting.side === 'ally' ||
            def.targeting.filter === 'ally' ||
            action === 'heal' ||
            action === 'mindBlank');
        return {
          found: true,
          enabled: slot.enabled,
          tabId: tab.id,
          name: resolveText(slot.name),
          ...(slot.weaponName ? { weaponName: resolveText(slot.weaponName) } : {}),
          ...(slot.spellLevel !== undefined ? { spellLevel: slot.spellLevel } : {}),
          targeting: slot.targeting,
          ...(slot.range !== undefined ? { range: slot.range } : {}),
          ...(slot.aoe ? { aoeShape: slot.aoe.shape } : {}),
          targetAlly,
        };
      }
      return { found: false, enabled: false, tabId: 'all', name: action, targeting: 'creature', targetAlly: false };
    },
    { actor: actorId, action: actionId },
  );
}

async function findAndClickHotbarButton(
  page: Page,
  meta: SlotMeta,
  preferredTabRe: RegExp,
  mobile: boolean,
  expectedRomanLevel?: string,
): Promise<void> {
  const fullLabel = meta.weaponName ? `${meta.name} (${meta.weaponName})` : meta.name;
  const labelRe = new RegExp(
    `^(?:${escapeRegExp(fullLabel)}|${escapeRegExp(meta.name)}(?:\\s*\\([^)]*\\))?)(?: · (?:Мистический арканум|Mystic Arcanum) .*)?$`,
    'i',
  );

  if (mobile) {
    const ribbon = page.locator('.lp-hand-ribbon');
    await expect(ribbon).toBeVisible();
    const directBtn = ribbon.getByRole('button', { name: labelRe }).first();
    if ((await directBtn.count()) > 0) {
      await directBtn.scrollIntoViewIfNeeded();
      if (expectedRomanLevel) {
        const levelBadge = directBtn.locator('.lp-slot__level');
        if ((await levelBadge.count()) > 0) {
          await expect(levelBadge).toHaveText(expectedRomanLevel);
        }
      }
      await expect(directBtn).toBeVisible();
      await expect(directBtn).not.toHaveAttribute('aria-disabled', 'true');
      await directBtn.tap();
      return;
    }

    const expandBtn = page.locator('.lp-hand-expand').first();
    if (await expandBtn.isVisible().catch(() => false)) {
      await expandBtn.tap();
    }
    for (const tabRe of [preferredTabRe, TAB_ALL_RE]) {
      const tabBtn = page.locator('.lp-hand-actions .lp-hotbar__tabs [role="tab"]', { hasText: tabRe }).first();
      if (await tabBtn.isVisible().catch(() => false)) {
        await tabBtn.scrollIntoViewIfNeeded();
        await tabBtn.tap();
      }
      const btn = page.locator('.lp-hand-ribbon').getByRole('button', { name: labelRe }).first();
      if ((await btn.count()) > 0) {
        await btn.scrollIntoViewIfNeeded();
        if (expectedRomanLevel) {
          const levelBadge = btn.locator('.lp-slot__level');
          if ((await levelBadge.count()) > 0) {
            await expect(levelBadge).toHaveText(expectedRomanLevel);
          }
        }
        await expect(btn).toBeVisible();
        await expect(btn).not.toHaveAttribute('aria-disabled', 'true');
        await btn.tap();
        return;
      }
    }
    throw new Error(`Mobile hotbar button not found for "${fullLabel}"`);
  }

  const tryTabs = [preferredTabRe, TAB_ALL_RE];
  for (const tabRe of tryTabs) {
    const tabBtn = page.locator('.lp-hotbar__tabs [role="tab"]', { hasText: tabRe }).first();
    if (await tabBtn.isVisible().catch(() => false)) {
      await tabBtn.click();
    }
    const prevBtn = page.locator(`.lp-hotbar ${PREV_PAGE_SEL}`).first();
    for (let back = 0; back < 8; back++) {
      if ((await prevBtn.isVisible().catch(() => false)) && (await prevBtn.isEnabled().catch(() => false))) {
        await prevBtn.click();
      } else break;
    }
    const nextBtn = page.locator(`.lp-hotbar ${NEXT_PAGE_SEL}`).first();
    for (let p = 0; p < 10; p++) {
      const btn = page.locator('.lp-hotbar').getByRole('button', { name: labelRe }).first();
      if (await btn.isVisible()) {
        if (expectedRomanLevel) {
          const levelBadge = btn.locator('.lp-slot__level');
          if ((await levelBadge.count()) > 0) {
            await expect(levelBadge).toHaveText(expectedRomanLevel);
          }
        }
        await expect(btn).toBeVisible();
        await expect(btn).not.toHaveAttribute('aria-disabled', 'true');
        await btn.click();
        return;
      }
      if ((await nextBtn.isVisible().catch(() => false)) && (await nextBtn.isEnabled().catch(() => false))) {
        await nextBtn.click();
      } else break;
    }
  }
  throw new Error(`Hotbar button not found for "${fullLabel}"`);
}

async function confirmOrTargetPortrait(
  page: Page,
  targetEntityId: string,
  selfConfirm: boolean,
  mobile: boolean,
): Promise<void> {
  const desktopConfirmBtn = page.locator('.lp-targeting__confirm');
  const mobileConfirmBtn = page.locator('.lp-hand-confirm button.lp-btn--primary');
  if (mobile) {
    if (!selfConfirm) {
      const portraitBtn = page.locator(`[data-init-entity="${targetEntityId}"] button.lp-init__frame`).first();
      await portraitBtn.scrollIntoViewIfNeeded();
      await expect(portraitBtn).toBeVisible();
      await portraitBtn.tap();
      await expect(page.locator('.lp-hand-preview')).toBeVisible();
    }
    for (let i = 0; i < 4; i++) {
      const stillTargeting = await page.evaluate(
        () => (window as DebugWindow).__luprodo?.session.input.mode.kind === 'targeting',
      );
      if (!stillTargeting) break;
      if (await mobileConfirmBtn.isVisible().catch(() => false)) {
        await mobileConfirmBtn.tap();
      } else if (await desktopConfirmBtn.isVisible().catch(() => false)) {
        await desktopConfirmBtn.tap();
      } else if (selfConfirm) {
        await page.keyboard.press('Enter');
      } else {
        const portraitBtn = page.locator(`[data-init-entity="${targetEntityId}"] button.lp-init__frame`).first();
        await portraitBtn.scrollIntoViewIfNeeded();
        await portraitBtn.tap();
      }
    }
  } else if (selfConfirm) {
    if (await desktopConfirmBtn.isVisible().catch(() => false)) {
      await desktopConfirmBtn.click();
    } else {
      await page.keyboard.press('Enter');
    }
  } else {
    const portraitBtn = page.locator(`[data-init-entity="${targetEntityId}"] button.lp-init__frame`).first();
    await expect(portraitBtn).toBeVisible();
    await portraitBtn.hover();
    await portraitBtn.click();
    for (let i = 0; i < 4; i++) {
      const stillTargeting = await page.evaluate(
        () => (window as DebugWindow).__luprodo?.session.input.mode.kind === 'targeting',
      );
      if (!stillTargeting) break;
      if (await desktopConfirmBtn.isVisible().catch(() => false)) {
        await desktopConfirmBtn.click();
      } else {
        await portraitBtn.hover();
        await portraitBtn.click();
      }
    }
  }
  await waitReady(page);
  await resolvePendingReaction(page);
}

async function endActiveTurn(page: Page, actorId: string, mobile: boolean): Promise<void> {
  const snap = await readGameSnapshot(page);
  if (snap.mode !== 'combat' || snap.combat?.turn.actorId !== actorId) return;
  const endBtn = page.locator('button.lp-endturn');
  if ((await endBtn.isVisible().catch(() => false)) && (await endBtn.isEnabled().catch(() => false))) {
    if (mobile) {
      await endBtn.tap();
    } else {
      await endBtn.click();
    }
  } else {
    await page.evaluate((actor) => {
      (window as DebugWindow).__luprodo?.session.send({ t: 'endTurn', actor });
    }, actorId);
  }
  await waitReady(page);
  await resolvePendingReaction(page);
}

async function selectArcanumForCircle(
  section: Locator,
  circle: 6 | 7 | 8,
  mobile: boolean,
): Promise<string | undefined> {
  const group = section.locator(`[data-creator-arcanum-circle="${circle}"]`);
  await group.scrollIntoViewIfNeeded();
  await expect(group).toBeVisible();
  const cards = group.locator('[data-creator-arcanum]');
  const count = await cards.count();
  expect(count).toBeGreaterThan(0);

  let currentPressedIdx = -1;
  let targetIdx = -1;
  for (let i = 0; i < count; i++) {
    const btn = cards.nth(i);
    const pressed = (await btn.getAttribute('aria-pressed')) === 'true';
    if (pressed && currentPressedIdx < 0) currentPressedIdx = i;
    if (!pressed && targetIdx < 0) targetIdx = i;
  }
  const chosenIdx = targetIdx >= 0 ? targetIdx : Math.max(currentPressedIdx, 0);
  const chosenBtn = cards.nth(chosenIdx);
  const pickedId = (await chosenBtn.getAttribute('data-creator-arcanum')) ?? undefined;
  if ((await chosenBtn.getAttribute('aria-pressed')) !== 'true') {
    await chosenBtn.scrollIntoViewIfNeeded();
    if (mobile) {
      await chosenBtn.tap();
    } else {
      await chosenBtn.click();
    }
    await expect(chosenBtn).toHaveAttribute('aria-pressed', 'true');
  }
  return pickedId;
}

async function tapOrClick(loc: Locator, mobile: boolean): Promise<void> {
  await loc.scrollIntoViewIfNeeded();
  if (mobile) {
    await loc.tap();
  } else {
    await loc.click();
  }
}

async function setCreatorLang(page: Page, lang: 'ru' | 'en', mobile: boolean): Promise<void> {
  const btn = page.locator(`[data-lang-btn="${lang}"]`).first();
  if (await btn.isVisible().catch(() => false)) {
    await tapOrClick(btn, mobile);
    return;
  }
  const tools = page.locator('details.cc-tools');
  const summary = tools.locator('summary').first();
  if ((await tools.getAttribute('open')) === null) {
    await tapOrClick(summary, mobile);
  }
  await tapOrClick(tools.locator(`[data-lang-btn="${lang}"]`).first(), mobile);
  if ((await tools.getAttribute('open')) !== null) {
    await tapOrClick(summary, mobile);
  }
}

async function setCreatorSheetOpen(page: Page, open: boolean, mobile: boolean): Promise<void> {
  if (!mobile) return;
  const toggle = page.locator('button.cc-sheet-toggle');
  if (!(await toggle.isVisible().catch(() => false))) return;
  const expanded = (await toggle.getAttribute('aria-expanded')) === 'true';
  if (expanded !== open) {
    await tapOrClick(toggle, mobile);
  }
}

async function runCreatorL16Flow(page: Page, mobile: boolean): Promise<void> {
  const errors = attachErrorListeners(page);
  const suffix = mobile ? 'Mob' : 'L16';

  await page.goto('/');
  await tapOrClick(page.locator('[data-menu-creator]'), mobile);
  await expect(page).toHaveURL(/page=creator/);
  await expect(page.locator('[data-creator]')).toBeVisible();

  // Verify the cap, then ensure Warlock L16 still has PB +5 and can advance.
  await tapOrClick(page.locator('[data-creator-tab="class"]'), mobile);
  await tapOrClick(page.locator('[data-creator-class="warlock"]'), mobile);
  await expect(page.locator('[data-creator-level-pick]')).toHaveCount(LEVEL_CAP);
  await tapOrClick(page.locator(`[data-creator-level-pick="${LEVEL_CAP}"]`), mobile);
  await expect(page.locator('[data-creator-level-up]')).toBeDisabled();
  await tapOrClick(page.locator('[data-creator-level-pick="16"]'), mobile);
  await expect(page.locator('[data-creator-level]')).toContainText('16');
  await expect(page.locator('[data-creator-level-up]')).toBeEnabled();
  await expect(page.locator('[data-creator-stat="pb"] b')).toHaveText('+5');

  const warlockName = `Veyr ${suffix}`;
  await page.locator('[data-creator-name]').fill(warlockName);
  await page.locator('[data-creator-name]').blur();

  // Pick Mystic Arcanum VI, VII, and VIII in the Skills tab.
  let arcanumSection = arcanumSectionLocator(page);
  if (!(await arcanumSection.isVisible().catch(() => false))) {
    await tapOrClick(page.locator('[data-creator-tab="skills"]'), mobile);
    arcanumSection = arcanumSectionLocator(page);
  }
  await expect(arcanumSection).toBeVisible();
  const pickedArc6 = await selectArcanumForCircle(arcanumSection, 6, mobile);
  const pickedArc7 = await selectArcanumForCircle(arcanumSection, 7, mobile);
  const pickedArc8 = await selectArcanumForCircle(arcanumSection, 8, mobile);

  // Confirm all three Mystic Arcanum entries appear on the summary sheet in EN and RU.
  await setCreatorLang(page, 'en', mobile);
  await setCreatorSheetOpen(page, true, mobile);
  for (const circle of [6, 7, 8] as const) {
    await expect(page.locator(`[data-creator-sheet-arcanum="${circle}"]`)).toBeVisible();
  }
  await expect(page.locator('[data-creator-stat="pb"] b')).toHaveText('+5');
  await expect(page.locator('[data-creator-errors="0"]')).toBeVisible();
  await setCreatorSheetOpen(page, false, mobile);

  await setCreatorLang(page, 'ru', mobile);
  await setCreatorSheetOpen(page, true, mobile);
  for (const circle of [6, 7, 8] as const) {
    await expect(page.locator(`[data-creator-sheet-arcanum="${circle}"]`)).toBeVisible();
  }
  await expect(page.locator('[data-creator-stat="pb"] b')).toHaveText('+5');
  await expect(page.locator('[data-creator-errors="0"]')).toBeVisible();
  await setCreatorSheetOpen(page, false, mobile);

  await tapOrClick(page.locator('[data-creator-save]'), mobile);
  await expect(page.locator('[data-creator-toast="ok"]')).toBeVisible();

  const savedWarlock = await page.evaluate(
    ({ key, name }) => {
      const raw = window.localStorage.getItem(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { version?: number; roster?: SavedDraft[] };
      if (parsed.version !== 1 || !Array.isArray(parsed.roster)) return null;
      return parsed.roster.find((d) => d.name === name) ?? null;
    },
    { key: ROSTER_KEY, name: warlockName },
  );
  expect(savedWarlock?.classId).toBe('warlock');
  expect(savedWarlock?.level).toBe(16);
  expect(savedWarlock?.mysticArcanum?.[6]).toBeTruthy();
  expect(savedWarlock?.mysticArcanum?.[7]).toBeTruthy();
  expect(savedWarlock?.mysticArcanum?.[8]).toBeTruthy();
  if (pickedArc6) expect(savedWarlock?.mysticArcanum?.[6]).toBe(pickedArc6);
  if (pickedArc7) expect(savedWarlock?.mysticArcanum?.[7]).toBe(pickedArc7);
  if (pickedArc8) expect(savedWarlock?.mysticArcanum?.[8]).toBe(pickedArc8);

  // Switch to Fighter L16 and verify all 6 feat slots (4, 6, 8, 12, 14, 16) + PB +5.
  await tapOrClick(page.locator('[data-creator-tab="class"]'), mobile);
  await tapOrClick(page.locator('[data-creator-class="fighter"]'), mobile);
  await tapOrClick(page.locator('[data-creator-level-pick="16"]'), mobile);
  await expect(page.locator('[data-creator-stat="pb"] b')).toHaveText('+5');

  const fighterName = `Kaelen ${suffix}`;
  await page.locator('[data-creator-name]').fill(fighterName);
  await page.locator('[data-creator-name]').blur();

  for (const lvl of [4, 6, 8, 12, 14, 16] as const) {
    await expect(page.locator(`[data-creator-feat-slot="${lvl}"]`)).toBeVisible();
  }
  const slot16 = page.locator('[data-creator-feat-slot="16"]');
  await tapOrClick(slot16, mobile);
  await expect(slot16).toHaveAttribute('aria-pressed', 'true');
  const asiCard = page.locator('[data-creator-feat="asi"]');
  await tapOrClick(asiCard, mobile);
  await expect(asiCard).toHaveAttribute('aria-pressed', 'true');

  await setCreatorSheetOpen(page, true, mobile);
  await expect(page.locator('[data-creator-errors="0"]')).toBeVisible();
  await setCreatorSheetOpen(page, false, mobile);
  await tapOrClick(page.locator('[data-creator-save]'), mobile);
  await expect(page.locator('[data-creator-toast="ok"]')).toBeVisible();

  const savedFighter = await page.evaluate(
    ({ key, name }) => {
      const raw = window.localStorage.getItem(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { version?: number; roster?: SavedDraft[] };
      if (parsed.version !== 1 || !Array.isArray(parsed.roster)) return null;
      return parsed.roster.find((d) => d.name === name) ?? null;
    },
    { key: ROSTER_KEY, name: fighterName },
  );
  expect(savedFighter?.classId).toBe('fighter');
  expect(savedFighter?.level).toBe(16);
  for (const lvl of ['6', '8', '12', '14', '16'] as const) {
    expect(savedFighter?.extraFeats?.[lvl]?.featId).toBeTruthy();
  }

  expect(errors).toEqual([]);
}

async function runLobbyBattleL16Flow(page: Page, opts: { mobile: boolean; seed: string }): Promise<void> {
  const { mobile, seed } = opts;
  const errors = attachErrorListeners(page);

  await page.goto('/');
  await tapOrClick(page.locator('[data-menu-simulator]'), mobile);
  await expect(page).toHaveURL(/page=battle/);
  await expect(page.locator('[data-battle-lobby]')).toBeVisible();

  await tapOrClick(page.locator('[data-battle-mode="pve"]'), mobile);

  const alphaRemoves = page.locator('[data-team="alpha"] [data-slot-remove]');
  while ((await alphaRemoves.count()) > 0) await tapOrClick(alphaRemoves.first(), mobile);

  await tapOrClick(page.locator('[data-team="alpha"] .bl-recruit[aria-expanded="false"]'), mobile);
  await tapOrClick(page.locator('[data-alpha-tab="archetypes"]'), mobile);
  await expect(page.locator('[data-archetype-level]')).toHaveCount(LEVEL_CAP);
  await tapOrClick(page.locator('[data-archetype-level="16"]'), mobile);

  await tapOrClick(page.locator('[data-lang-btn="en"]').first(), mobile);
  await expect(page.locator('[data-archetype-level="16"]')).toHaveAttribute('aria-pressed', 'true');
  await tapOrClick(page.locator('[data-lang-btn="ru"]').first(), mobile);

  await tapOrClick(page.locator('[data-pick-archetype="classFighter"]'), mobile);
  await tapOrClick(page.locator('[data-pick-archetype="classWizard"]'), mobile);
  await tapOrClick(page.locator('[data-pick-archetype="classWarlock"]'), mobile);

  // Verify Wave 2D encounter presets and CR 15–16 bosses, then select abyssalBalorOverlord (CR 16, no Counterspell).
  await tapOrClick(page.locator('[data-team="beta"] .bl-recruit'), mobile);
  await tapOrClick(page.locator('[data-beta-tab="encounters"]'), mobile);
  for (const presetId of L16_ENCOUNTER_PRESETS) {
    await expect(page.locator(`[data-encounter-preset="${presetId}"]`)).toBeVisible();
  }

  await tapOrClick(page.locator('[data-beta-tab="bestiary"]'), mobile);
  for (const bossId of B16_BOSS_IDS) {
    await expect(page.locator(`[data-bestiary-enemy="${bossId}"]`)).toBeVisible();
  }
  const bossCard = page.locator(`[data-bestiary-enemy="${PREFERRED_BOSS_ID}"]`);
  await expect(bossCard.locator('.bl-badge--gold')).toContainText(/(?:^|\D)16(?:\D|$)/);

  const betaRemoves = page.locator('[data-team="beta"] [data-slot-remove]');
  while ((await betaRemoves.count()) > 0) await tapOrClick(betaRemoves.first(), mobile);
  await tapOrClick(bossCard, mobile);

  await page.locator('[data-battle-seed]').fill(seed);
  await expect(page.locator('[data-battle-start]')).toBeEnabled();
  await tapOrClick(page.locator('[data-battle-start]'), mobile);

  await page.waitForSelector('[data-ready="1"]', { timeout: 60000 });
  await waitReady(page);
  await expect(page.locator('.lp-initiative__roundlabel')).toBeVisible({ timeout: 30000 });

  const actors = await page.evaluate(
    ({ preferredSpells }) => {
      const win = window as DebugWindow;
      const lp = win.__luprodo;
      if (!lp) throw new Error('__luprodo is unavailable');
      lp.session.setAutoAi?.(false);
      const events: RecordedEvent[] = [];
      win.__l16Events = events;
      lp.session.onEvents((batch) => {
        for (const ev of batch) events.push(ev);
      });

      const state = lp.session.getState();
      const entities = Object.values(state.entities);
      const fighter = entities.find((c) => c.faction === 'party' && c.classes.some((cl) => cl.classId === 'fighter'));
      const wizard = entities.find((c) => c.faction === 'party' && c.classes.some((cl) => cl.classId === 'wizard'));
      const warlock = entities.find((c) => c.faction === 'party' && c.classes.some((cl) => cl.classId === 'warlock'));
      const boss = entities.find((c) => c.faction === 'hostile' && !c.summon);
      if (!fighter || !wizard || !warlock || !boss) {
        throw new Error('Expected L16 fighter, wizard, warlock, and abyssalBalorOverlord entities');
      }

      const l8Actions = wizard.actions.filter((id) => lp.session.content.actions[id]?.spell?.level === 8);
      const chosenSpell = preferredSpells.find((id) => l8Actions.includes(id)) ?? l8Actions[0] ?? '';

      return {
        fighterId: fighter.id,
        fighterFeatures: fighter.features,
        wizardId: wizard.id,
        wizardL8Slots: wizard.resources.spellSlot?.byLevel?.[7] ?? 0,
        l8SpellId: chosenSpell,
        warlockId: warlock.id,
        warlockArc8: warlock.mysticArcanum?.[8] ?? '',
        warlockArc8Charges: warlock.resources.mysticArcanum8?.current ?? 0,
        warlockPactSlots: warlock.resources.spellSlot?.byLevel?.[4] ?? 0,
        bossId: boss.id,
        bossTemplateId: boss.templateId,
      };
    },
    { preferredSpells: PREFERRED_L8_SPELLS },
  );

  expect(actors.bossTemplateId).toBe(PREFERRED_BOSS_ID);
  expect(actors.fighterFeatures).toContain('extraAttack');
  expect(actors.fighterFeatures).toContain('twoExtraAttacks');
  expect(actors.wizardL8Slots).toBeGreaterThanOrEqual(1);
  expect(actors.l8SpellId, 'Wizard L16 must know/prepare an 8th-level spell').toBeTruthy();
  expect(actors.warlockArc8, 'Warlock L16 must hold Mystic Arcanum VIII').toBeTruthy();
  expect(actors.warlockArc8Charges).toBe(1);
  expect(actors.warlockPactSlots).toBe(3);

  let fighterDone = false;
  let wizardDone = false;
  let warlockDone = false;

  for (let step = 0; step < 18 && (!fighterDone || !wizardDone || !warlockDone); step++) {
    await resolvePendingReaction(page);
    const snap = await readGameSnapshot(page);
    if (snap.mode !== 'combat' || !snap.combat) break;
    const activeId = snap.combat.turn.actorId;

    if (activeId === actors.bossId) {
      await endActiveTurn(page, actors.bossId, mobile);
      continue;
    }

    if (activeId === actors.fighterId) {
      if (fighterDone) {
        await endActiveTurn(page, actors.fighterId, mobile);
        continue;
      }
      let dist = await edgeDistance(page, actors.fighterId, actors.bossId);
      if (dist > 1.35) dist = await moveActorCloser(page, actors.fighterId, actors.bossId, 1.3);
      const afterMove = await readGameSnapshot(page);
      if (
        dist <= 1.35 &&
        afterMove.combat?.turn.actorId === actors.fighterId &&
        afterMove.combat.turn.actionUsed === 0
      ) {
        const meleeMeta = await readHotbarSlotMeta(page, actors.fighterId, 'meleeAttack');
        expect(meleeMeta.found).toBe(true);
        const beforeEvents = await readEvents(page);
        const beforeDeclared = beforeEvents.filter(
          (e) => e.t === 'actionDeclared' && e.actor === actors.fighterId && e.action === 'meleeAttack',
        ).length;
        const attackCounter = page.locator('.lp-crystal--attacks, .lp-economy__attacks').first();
        for (let strike = 1; strike <= 3; strike++) {
          await findAndClickHotbarButton(page, meleeMeta, TAB_COMMON_RE, mobile);
          await confirmOrTargetPortrait(page, actors.bossId, false, mobile);
          const curSnap = await readGameSnapshot(page);
          if (curSnap.mode !== 'combat') break;
          if (strike < 3) {
            expect(curSnap.combat?.turn.attacksLeft).toBe(3 - strike);
            if (!mobile || (await attackCounter.isVisible().catch(() => false))) {
              await expect(attackCounter).toContainText(`${3 - strike}/3`);
            }
          }
        }
        const afterEvents = await readEvents(page);
        const declaredDelta =
          afterEvents.filter(
            (e) => e.t === 'actionDeclared' && e.actor === actors.fighterId && e.action === 'meleeAttack',
          ).length - beforeDeclared;
        expect(declaredDelta).toBe(3);
        fighterDone = true;
      }
      await endActiveTurn(page, actors.fighterId, mobile);
      continue;
    }

    if (activeId === actors.wizardId) {
      if (wizardDone) {
        await endActiveTurn(page, actors.wizardId, mobile);
        continue;
      }
      const spellMeta = await readHotbarSlotMeta(page, actors.wizardId, actors.l8SpellId);
      expect(spellMeta.found, `Wizard slot for ${actors.l8SpellId} must exist`).toBe(true);
      const isSelfSpell = spellMeta.targeting === 'self' || spellMeta.aoeShape === 'emanation';
      if (!isSelfSpell && !spellMeta.targetAlly) {
        const maxRange = Math.max(2, (spellMeta.range ?? 18) - 0.5);
        const dist = await edgeDistance(page, actors.wizardId, actors.bossId);
        if (dist > maxRange) await moveActorCloser(page, actors.wizardId, actors.bossId, maxRange);
      }
      const afterMove = await readGameSnapshot(page);
      const slotsBefore = afterMove.entities[actors.wizardId]?.resources.spellSlot?.byLevel?.[7] ?? 0;
      const distAfter = await edgeDistance(page, actors.wizardId, actors.bossId);
      const canReach = isSelfSpell || spellMeta.targetAlly || distAfter <= (spellMeta.range ?? 18) - 0.1;
      if (canReach && afterMove.combat?.turn.actorId === actors.wizardId && afterMove.combat.turn.actionUsed === 0) {
        const beforeEvents = await readEvents(page);
        const beforeCastCount = beforeEvents.filter(
          (e) => e.t === 'actionDeclared' && e.actor === actors.wizardId && e.action === actors.l8SpellId,
        ).length;
        await findAndClickHotbarButton(page, spellMeta, TAB_SPELLS_RE, mobile, 'VIII');
        const targetId = spellMeta.targetAlly ? actors.wizardId : actors.bossId;
        await confirmOrTargetPortrait(page, targetId, isSelfSpell, mobile);
        const afterCast = await readGameSnapshot(page);
        expect(afterCast.entities[actors.wizardId]?.resources.spellSlot?.byLevel?.[7] ?? 0).toBe(slotsBefore - 1);
        const afterEvents = await readEvents(page);
        const castDelta =
          afterEvents.filter(
            (e) => e.t === 'actionDeclared' && e.actor === actors.wizardId && e.action === actors.l8SpellId,
          ).length - beforeCastCount;
        expect(castDelta).toBe(1);
        wizardDone = true;
      }
      await endActiveTurn(page, actors.wizardId, mobile);
      continue;
    }

    if (activeId === actors.warlockId) {
      if (warlockDone) {
        await endActiveTurn(page, actors.warlockId, mobile);
        continue;
      }
      const arcMeta = await readHotbarSlotMeta(page, actors.warlockId, actors.warlockArc8);
      expect(arcMeta.found, `Warlock slot for ${actors.warlockArc8} must exist`).toBe(true);
      const isSelfSpell = arcMeta.targeting === 'self' || arcMeta.aoeShape === 'emanation';
      if (!isSelfSpell && !arcMeta.targetAlly) {
        const maxRange = Math.max(2, (arcMeta.range ?? 18) - 0.5);
        const dist = await edgeDistance(page, actors.warlockId, actors.bossId);
        if (dist > maxRange) await moveActorCloser(page, actors.warlockId, actors.bossId, maxRange);
      }
      const afterMove = await readGameSnapshot(page);
      const pactBefore = afterMove.entities[actors.warlockId]?.resources.spellSlot?.byLevel?.[4] ?? 0;
      const distAfter = await edgeDistance(page, actors.warlockId, actors.bossId);
      const canReach = isSelfSpell || arcMeta.targetAlly || distAfter <= (arcMeta.range ?? 18) - 0.1;
      if (canReach && afterMove.combat?.turn.actorId === actors.warlockId && afterMove.combat.turn.actionUsed === 0) {
        await findAndClickHotbarButton(page, arcMeta, TAB_SPELLS_RE, mobile, 'VIII');
        const targetId = arcMeta.targetAlly ? actors.warlockId : actors.bossId;
        await confirmOrTargetPortrait(page, targetId, isSelfSpell, mobile);
        const afterCast = await readGameSnapshot(page);
        expect(afterCast.entities[actors.warlockId]?.resources.mysticArcanum8?.current).toBe(0);
        expect(afterCast.entities[actors.warlockId]?.resources.spellSlot?.byLevel?.[4]).toBe(pactBefore);
        warlockDone = true;
      }
      await endActiveTurn(page, actors.warlockId, mobile);
      continue;
    }

    await endActiveTurn(page, activeId, mobile);
  }

  expect(fighterDone, 'Fighter L16 must execute 3 real melee strikes').toBe(true);
  expect(wizardDone, `Wizard L16 must cast circle VIII spell (${actors.l8SpellId})`).toBe(true);
  expect(
    warlockDone,
    `Warlock L16 must cast Mystic Arcanum VIII (${actors.warlockArc8}) without spending Pact slots`,
  ).toBe(true);

  const logLines = page.locator('.lp-log__list .lp-log__line');
  expect(await logLines.count()).toBeGreaterThanOrEqual(4);

  expect(errors).toEqual([]);
}

test('Creator L16 (desktop): PB +5, Warlock Mystic Arcanum VI + VII + VIII, Fighter 6 feats (RU+EN)', async ({
  page,
}) => {
  test.setTimeout(120000);
  page.setDefaultTimeout(10000);
  await runCreatorL16Flow(page, false);
});

test('Battle Lobby L16 (desktop): Fighter, Wizard (circle VIII) and Warlock (Arcanum VIII) fight abyssalBalorOverlord', async ({
  page,
}) => {
  test.setTimeout(180000);
  page.setDefaultTimeout(10000);
  await runLobbyBattleL16Flow(page, { mobile: false, seed: 'l16-e2e-balor-desktop' });
});

test.describe('Mobile L16', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('Creator L16 (mobile): PB +5, Warlock Mystic Arcanum VI + VII + VIII, Fighter 6 feats (RU+EN)', async ({
    page,
  }) => {
    test.setTimeout(120000);
    page.setDefaultTimeout(10000);
    await runCreatorL16Flow(page, true);
  });

  test('Battle Lobby L16 (mobile): Fighter, Wizard (circle VIII) and Warlock (Arcanum VIII) fight abyssalBalorOverlord', async ({
    page,
  }) => {
    test.setTimeout(180000);
    page.setDefaultTimeout(10000);
    await runLobbyBattleL16Flow(page, { mobile: true, seed: 'l16-e2e-balor-mobile' });
  });
});
