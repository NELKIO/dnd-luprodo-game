import { CHECKPOINT_IDS, createMockSession, type GameSession } from '@luprodo/game';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GameUI } from '../src/App';
import type { ReactionPrompt } from '../src/gameTypes';
import { HOVER_PAD, placeHover } from '../src/slots/HoverPreview';
import { computeOrbRing } from '../src/slots/ResourceBar';
import { SLOT_NAMES, UI_LAYOUT_IDS, type UiOverrides, type UiWindows } from '../src/types';

const render = (props: Parameters<typeof GameUI>[0]) => renderToString(createElement(GameUI, props));

describe('GameUI: все контрольные точки во всех раскладках', () => {
  for (const layout of UI_LAYOUT_IDS)
    for (const cp of CHECKPOINT_IDS)
      it(`${layout} · ${cp}`, () => {
        const html = render({ session: createMockSession(cp), layout });
        expect(html).toContain(`lp-ui--${layout}`);
        expect(html).not.toMatch(/\bui\.[a-zA-Z]+\.[a-zA-Z.]+/); // нет непереведённых ключей кита
        if (cp === 'combat') {
          expect(html).toContain('lp-hotbar');
          expect(html).not.toContain('lp-hud__controls" inert');
        }
        if (cp === 'dialogue' || cp === 'roll' || cp === 'end') expect(html).toContain('lp-hud__controls" inert');
        if (cp === 'dialogue') expect(html).toContain('lp-dlg');
        if (cp === 'roll') expect(html).toContain('lp-d20');
        if (cp === 'end') expect(html).toContain('lp-end');
      });
});

describe('GameUI: окна и сцены', () => {
  const cases: [string, UiWindows, string][] = [
    ['лист персонажа', { sheet: 'pim' }, 'lp-sheet'],
    ['инвентарь с куклой', { inventory: { owner: 'kairen' } }, 'lp-doll'],
    ['повышение уровня', { levelUp: 'kairen' }, 'lp-levelup'],
    ['пауза', { pause: true }, 'lp-pause'],
    ['настройки с домашними правилами', { pause: true, settings: true }, 'lp-settings'],
    ['главное меню', { mainMenu: true }, 'lp-mainmenu'],
  ];
  for (const [name, windows, cls] of cases)
    it(name, () => {
      const html = render({
        session: createMockSession('combat'),
        layout: 'bg3',
        initialWindows: windows,
        settings: { lang: 'en' },
      });
      expect(html).toContain(cls);
      expect(html).not.toMatch(/\bui\.[a-zA-Z]+\.[a-zA-Z.]+/);
    });

  it('shows independent free-cast counters for action and reaction signatures', () => {
    const session = createMockSession('combat');
    const actor = session.input.actor ?? session.vm.party().members[0]?.id;
    const hero = actor && session.getState().entities[actor];
    const action = session.content.actions.fireBolt;
    const reaction = session.content.reactions.shield;
    if (!hero || !action || !reaction) throw Error('Missing mock spellcaster');
    hero.signatureSpells = [action.id, reaction.id];
    hero.usage = { 'shortRest|signature:shield': 1 };
    const html = render({ session, layout: 'bg3', settings: { lang: 'en' } });
    expect(html).toMatch(/data-resource="signature:fireBolt"[^>]*1\/1 · Recharges on a Short Rest/);
    expect(html).toMatch(/data-resource="signature:shield" data-empty="true"[^>]*0\/1 · Recharges on a Short Rest/);
  });

  it('окно реакции с объяснением (UX-5)', () => {
    const base = createMockSession('combat');
    const prompt = {
      id: 'p',
      who: 'pim',
      reaction: 'shield',
      window: 'afterRoll',
      trigger: { actor: 'corvin', target: 'pim' },
      options: ['1'],
    } as ReactionPrompt;
    const session = { ...base, getState: () => ({ ...base.getState(), pendingReaction: prompt }) };
    const html = render({ session, layout: 'diablo' });
    expect(html).toMatch(/<section role="dialog" aria-modal="true" tabindex="-1" class="lp-reaction lp-frame"/i);
    expect(html).toMatch(/КД \d+ → \d+/);
  });

  it('окна — диалоги для вспомогательных технологий: role="dialog", aria-modal и подпись', () => {
    for (const windows of [{ sheet: 'pim' }, { inventory: { owner: 'kairen' } }, { pause: true }] as UiWindows[]) {
      const html = render({ session: createMockSession('combat'), layout: 'bg3', initialWindows: windows });
      expect(html).toMatch(/role="dialog"[^>]*aria-modal="true"|aria-modal="true"[^>]*role="dialog"/);
      expect(html).toMatch(/<[^>]+role="dialog"[^>]*aria-label(ledby)?="[^"]+"/);
    }
  });

  it('подписи aria-label переведены: в ru и en разные, «сырых» английских нет', () => {
    const labels = (lang: 'ru' | 'en') =>
      [
        ...render({ session: createMockSession('combat'), layout: 'bg3', settings: { lang } }).matchAll(
          /aria-label="([^"]*)"/g,
        ),
      ].map((m) => m[1]);
    const ru = labels('ru');
    expect(ru).not.toContain('party');
    expect(ru.filter((l) => /^[a-z]+$/.test(l ?? ''))).toEqual([]);
    expect(labels('en')).not.toEqual(ru);
  });

  it('слот можно заменить через overrides', () => {
    const overrides: Partial<UiOverrides> = { Hotbar: () => createElement('div', { className: 'my-hotbar' }) };
    const html = render({ session: createMockSession('combat'), layout: 'pixel', overrides: overrides as UiOverrides });
    expect(html).toContain('my-hotbar');
    expect(html).not.toContain('lp-hotbar__grid');
    expect(SLOT_NAMES).toContain('Hotbar');
  });

  it('колокольчик полностью удалён из HUD и 3D-маркера хода', () => {
    const html = render({
      session: createMockSession('combat'),
      layout: 'bg3',
      worldToScreen: () => ({ x: 400, y: 300, visible: true }),
    });
    expect(html).not.toContain('lp-bell');
    expect(html).not.toContain('lp-turnmark');
    expect(html).toContain('lp-turn-badge');
  });

  it('тактическая сфера HP + кольцо движения + кристаллы экономии и отсутствие буквенных монограмм в хотбаре', () => {
    for (const layout of ['bg3', 'diablo'] as const) {
      const html = render({ session: createMockSession('combat'), layout });
      expect(html).toContain('data-tactical-orb');
      expect(html).toContain('lp-tactical-orb__ring');
      expect(html).toContain('lp-eco-crystals');
      // В иконках ресурсов и хотбара не должно быть буквенных монограмм.
      expect(html).not.toContain('lp-icon--fallback"><span class="lp-monogram"');
    }
  });

  it('preset передаёт data-preset на корень (sakura по умолчанию, twilight по пропсу)', () => {
    expect(render({ session: createMockSession('combat'), layout: 'bg3' })).toContain('data-preset="sakura"');
    expect(render({ session: createMockSession('combat'), layout: 'bg3', preset: 'twilight' })).toContain(
      'data-preset="twilight"',
    );
  });

  it('компактный HoverPreview: пилюля движения, боевой бейдж и багровая пилюля без «Как исправить»', () => {
    const base = createMockSession('combat');
    const withHover = (info: ReturnType<typeof base.vm.hoverInfo>) => ({
      ...base,
      vm: { ...base.vm, hoverInfo: () => info },
    });

    const moveHtml = render({
      session: withHover({
        mode: 'move',
        target: { point: { x: 2, y: 0, z: 2 } },
        path: { length: 4.5, cost: 4.5, remaining: 4.5, reachable: true },
        cover: 'none',
        highGround: false,
        modifiers: [],
        warnings: [],
        reasons: [],
        valid: true,
        preview: [{ text: 'Пройти 4,5 м' }],
        cursor: 'move',
      }),
      layout: 'bg3',
    });
    expect(moveHtml).toContain('data-hover-mode="move"');
    expect(moveHtml).toContain('4,5 м');
    expect(moveHtml).not.toContain('T — закрепить');

    const invalidHtml = render({
      session: withHover({
        mode: 'targeting',
        target: { entity: 'corvin' },
        cover: 'none',
        highGround: false,
        modifiers: [],
        warnings: [],
        reasons: [{ code: 'outOfRange' }],
        valid: false,
        preview: [],
        cursor: 'invalid',
      }),
      layout: 'bg3',
    });
    expect(invalidHtml).toContain('data-hover-mode="invalid"');
    expect(invalidHtml).not.toContain('Как исправить');
    expect(invalidHtml).not.toContain('How to fix');

    const combatHtml = render({
      session: withHover({
        mode: 'targeting',
        target: { entity: 'corvin' },
        title: { text: 'Корвин' },
        action: { choice: { action: 'meleeAttack' }, name: { text: 'Удар' } },
        hitChance: 0.75,
        expectedDamage: { dice: '1d8+3', type: 'slashing', min: 4, max: 11, avg: 7.5, expected: 5.8 },
        cover: 'half',
        highGround: true,
        modifiers: [],
        warnings: [],
        reasons: [],
        valid: true,
        preview: [],
        cursor: 'attack',
      }),
      layout: 'bg3',
    });
    expect(combatHtml).toContain('data-hover-mode="combat"');
    expect(combatHtml).toContain('75');
    expect(combatHtml).toContain('1d8+3');
    expect(combatHtml).not.toContain('T — закрепить');
  });

  it('HoverPreview зажимает координаты в границах холста HUD и переворачивается у правого края', () => {
    const view = { w: 1600, h: 900 };
    const size = { w: 260, h: 96 };
    const right = placeHover({ x: 1590, y: 450 }, size, view);
    expect(right.flipLeft).toBe(true);
    expect(right.x).toBeGreaterThanOrEqual(HOVER_PAD);
    expect(right.x + size.w).toBeLessThanOrEqual(view.w - HOVER_PAD);

    const topLeft = placeHover({ x: 0, y: 0 }, size, view);
    expect(topLeft.x).toBeGreaterThanOrEqual(HOVER_PAD);
    expect(topLeft.y).toBe(HOVER_PAD);

    const bottomRight = placeHover({ x: 1600, y: 900 }, size, view);
    expect(bottomRight.x + size.w).toBeLessThanOrEqual(view.w - HOVER_PAD);
    expect(bottomRight.y + size.h).toBe(view.h - HOVER_PAD);

    const base = createMockSession('combat');
    const session = {
      ...base,
      vm: {
        ...base.vm,
        hoverInfo: () => ({
          mode: 'targeting' as const,
          target: { point: { x: 2, y: 0, z: 2 } },
          title: { text: 'Цель' },
          action: { choice: { action: 'meleeAttack' }, name: { text: 'Удар' } },
          hitChance: 0.7,
          cover: 'none' as const,
          highGround: false,
          modifiers: [],
          warnings: [],
          reasons: [],
          valid: true,
          preview: [],
          cursor: 'attack' as const,
        }),
      },
    };
    const html = render({
      session,
      layout: 'bg3',
      worldToScreen: () => ({ x: 1595, y: 895, visible: true }),
    });
    const offset = /translate3d\(([\d.]+)px,([\d.]+)px,0\)/.exec(html);
    expect(offset).not.toBeNull();
    expect(Number(offset?.[1])).toBeLessThan(1595);
    expect(Number(offset?.[2])).toBeLessThan(895);
  });

  it('классический DialogueView получает inert при активном броске и a11y-атрибуты истории и реплики', () => {
    const base = createMockSession('dialogue');
    const baseDlg = base.vm.dialogue();
    if (!baseDlg) throw new Error('expected dialogue fixture');
    const dlg = {
      ...baseDlg,
      line: { text: 'Текущая реплика' },
      history: [
        { speaker: { text: 'Страж' }, text: { text: 'Предыдущая реплика' } },
        { speaker: { text: 'Пим' }, text: { text: 'Ответ' } },
      ],
    };
    const sessionNormal = {
      ...base,
      vm: { ...base.vm, dialogue: () => dlg, pendingRoll: () => null },
    };
    const normalHtml = render({ session: sessionNormal, layout: 'bg3' });
    expect(normalHtml).not.toMatch(/lp-dlg-wrap[^>]*inert/);
    expect(normalHtml).toMatch(/lp-vn__text[^>]*aria-live="polite"/);
    const ctrl = /aria-controls="([^"]+)"/.exec(normalHtml)?.[1];
    expect(ctrl).toBeTruthy();
    expect(normalHtml).toContain(`id="${ctrl}"`);
    expect(normalHtml).toMatch(/<ol[^>]*class="lp-vn__history"[^>]*aria-label="[^"]+"/);

    const roll = createMockSession('roll').vm.pendingRoll();
    expect(roll).not.toBeNull();
    const sessionRolling = {
      ...base,
      vm: {
        ...base.vm,
        dialogue: () => dlg,
        pendingRoll: () => roll,
      },
    };
    const rollingHtml = render({ session: sessionRolling, layout: 'bg3' });
    expect(rollingHtml).toMatch(/class="lp-dlg-wrap lp-vn-wrap is-behind"[^>]*inert/);
  });

  it('TacticalOrb: Рывок не перекручивает кольцо > 360°, temp HP отображается и при 100% HP', () => {
    const dash = computeOrbRing(18, 9, 0);
    expect(dash.keepFrac).toBe(1);
    expect(dash.planFrac).toBe(0);
    const dashPlan = computeOrbRing(18, 9, 4.5);
    expect(dashPlan.keepFrac).toBeCloseTo(0.75);
    expect(dashPlan.planFrac).toBeCloseTo(0.25);
    expect(dashPlan.keepFrac + dashPlan.planFrac).toBeLessThanOrEqual(1);
    expect(dashPlan.keepMove).toBe(13.5);
    expect(computeOrbRing(0, 0, 5)).toEqual({ planMove: 0, keepMove: 0, keepFrac: 0, planFrac: 0 });
    expect(computeOrbRing(9, 9, Number.NaN)).toEqual({ planMove: 0, keepMove: 9, keepFrac: 1, planFrac: 0 });

    const base = createMockSession('combat');
    const actor = base.input.actor ?? base.vm.party().members[0]?.id;
    if (!actor) throw new Error('expected actor fixture');
    const baseRes = base.vm.resources(actor);
    const basePort = base.vm.portrait(actor);
    if (!baseRes || !basePort) throw new Error('expected resources and portrait fixture');
    const session = {
      ...base,
      vm: {
        ...base.vm,
        resources: (id: string) =>
          id === actor ? { ...baseRes, movement: { left: 18, max: 9 } } : base.vm.resources(id),
        portrait: (id: string) =>
          id === actor
            ? { ...basePort, hp: { ...basePort.hp, current: basePort.hp.max, shown: basePort.hp.max, temp: 7 } }
            : base.vm.portrait(id),
      },
    };
    const html = render({ session, layout: 'bg3' });
    expect(html).toContain('18 м');
    expect(html).toContain('has-temp');
    expect(html).toContain('lp-tactical-orb__temp');
    expect(html).toMatch(/lp-tactical-orb__temptag[^>]*>\+(?:<!-- -->)?7</);
  });

  it('3D RollView: рендерит canvas-икосаэдр без отладочного ID и без спойлера исхода во время броска', () => {
    const session = createMockSession('roll');
    const rollingHtml = render({ session, layout: 'bg3', settings: { reducedMotion: false } });
    expect(rollingHtml).toContain('data-d20-canvas=""');
    expect(rollingHtml).toContain('class="lp-d20__canvas"');
    expect(rollingHtml).toContain('data-roll-state="rolling"');
    expect(rollingHtml).toContain('lp-rollview__outcome lp-title is-rolling');
    expect(rollingHtml).not.toContain('lp-rollview__id');
    // Во время вращения журнал скрыт, чтобы не просвечивал за диалогом/броском.
    expect(rollingHtml).not.toContain('lp-area--log');

    const settledHtml = render({ session, layout: 'bg3', settings: { reducedMotion: true } });
    expect(settledHtml).not.toContain('data-roll-state="rolling"');
    expect(settledHtml).toContain('lp-d20__sr');

    // Преимущество: две 3D-кости.
    const baseRoll = session.vm.pendingRoll();
    if (!baseRoll) throw new Error('expected roll fixture');
    const dualSession = {
      ...session,
      vm: {
        ...session.vm,
        pendingRoll: () => ({
          ...baseRoll,
          mode: 'advantage' as const,
          roll: { ...baseRoll.roll, mode: 'advantage' as const, d20: [7, 18], kept: 18 },
        }),
      },
    };
    const dualHtml = render({ session: dualSession, layout: 'bg3', settings: { reducedMotion: true } });
    expect(dualHtml).toContain('lp-rollview__dice is-dual');
    expect(dualHtml.match(/class="lp-d20__canvas"/g)?.length).toBe(2);
  });

  it('мировые полосы HP над юнитами, маяк фокуса и двусторонняя подсветка в InitiativeBar и TopBar', () => {
    const combat = createMockSession('combat');
    const init = combat.vm.initiative();
    const enemy = init.entries.find((e) => e.faction === 'hostile');
    if (!enemy) throw new Error('expected hostile entry in combat fixture');
    const combatInspected = {
      ...combat,
      input: {
        ...combat.input,
        snapshot: () => ({ ...combat.input.snapshot(), inspected: enemy.entityId }),
      },
    };
    const combatHtml = render({
      session: combatInspected,
      layout: 'bg3',
      worldToScreen: () => ({ x: 520, y: 310, visible: true }),
    });
    expect(combatHtml).toContain(`data-world-hp="${enemy.entityId}"`);
    expect(combatHtml).toContain(`data-focus-beacon="${enemy.entityId}"`);
    expect(combatHtml).toContain(`data-init-entity="${enemy.entityId}"`);
    expect(combatHtml).toContain('data-inspected="1"');
    expect(combatHtml).toContain('lp-init__hp');

    // Вне боя осмотренное существо отображается компактной карточкой в TopBar.
    const explore = createMockSession('start');
    const anyEntity =
      Object.values(explore.getState().entities).find((e) => e.faction !== 'party') ??
      Object.values(explore.getState().entities)[0];
    if (!anyEntity) throw new Error('expected entity in exploration fixture');
    const exploreInspected = {
      ...explore,
      input: {
        ...explore.input,
        snapshot: () => ({ ...explore.input.snapshot(), inspected: anyEntity.id }),
      },
    };
    const exploreHtml = render({ session: exploreInspected, layout: 'bg3' });
    expect(exploreHtml).toContain(`data-inspected-card="${anyEntity.id}"`);
  });

  it('AoE-таргетинг без якоря не дублирует два баннера заклинания одновременно', () => {
    const aoe = createMockSession('aoe');
    const html = render({ session: aoe, layout: 'bg3' });
    expect(html).toContain('lp-targeting');
    expect(html).not.toContain('data-hover-mode="combat"');
    expect(html).toContain('lp-targeting__circle');
  });

  it('2-уровневый хотбар (Primary + Utility), компактный TopBar без Атмосферы/Журнала и self-action Confirm', () => {
    const combat = createMockSession('combat');
    const html = render({
      session: combat,
      layout: 'bg3',
      hub: { onNextSkin: () => {} },
    });
    expect(html).toContain('lp-hotbar__primary');
    expect(html).toContain('data-hud-tab="all" aria-selected="true"');
    expect(html).toContain('data-hud-tab="core" aria-selected="false"');
    expect(html).toContain('lp-topbar__row');
    const topbarHtml =
      /<div class="lp-topbar">[\s\S]*?<\/div><\/div><div class="lp-area lp-area--party">/.exec(html)?.[0] ?? '';
    expect(topbarHtml).not.toContain('Атмосфера');
    expect(topbarHtml).not.toContain('title="Журнал"');
    expect((html.match(/class="lp-topbtn /g) ?? []).length).toBe(3);
    expect(html).toContain('data-dock-atmosphere');
    expect(html).toContain('data-dock-npc-speed');
    expect(html).toContain('Персонаж');
    expect(html).toContain('Инвентарь');
    expect(html).toContain('Меню');

    // Вооружение self-действия (Рывок) показывает TargetingChip с кнопкой «Применить».
    combat.input.beginAction({ action: 'dash' });
    const dashHtml = render({ session: combat, layout: 'bg3' });
    expect(dashHtml).toContain('lp-targeting');
    expect(dashHtml).toContain('lp-targeting__confirm');
    expect(dashHtml).toContain('Применить');
  });

  it('исследование скрывает боевой бюджет движения и показывает спокойное кольцо с ∞', () => {
    const base = createMockSession('start');
    const session = {
      ...base,
      vm: {
        ...base.vm,
        hoverInfo: () => ({
          mode: 'select' as const,
          target: { point: { x: 4, y: 0, z: 4 } },
          path: { length: 5, cost: 5, remaining: 4, reachable: true },
          cover: 'none' as const,
          highGround: false,
          modifiers: [],
          warnings: [],
          reasons: [],
          valid: true,
          preview: [],
          cursor: 'move' as const,
        }),
      },
    };
    const html = render({ session, layout: 'bg3' });
    expect(html).toContain('lp-tactical-orb__ring-idle');
    expect(html).toContain('data-move-pill="explore"');
    expect(html).toContain('∞');
    expect(html).not.toContain('lp-tactical-orb__plan');
    expect(html).not.toContain('lp-tactical-orb__move"');
    expect(html).not.toContain('9 →');
  });

  it('PartyPanel показывает ПО 1/2 (RU) / CR 1/2 (EN) вместо Ур. 0 для монстров', () => {
    const base = createMockSession('combat');
    const baseParty = base.vm.party();
    const first = baseParty.members[0];
    if (!first) throw new Error('expected party member');
    const session = {
      ...base,
      vm: {
        ...base.vm,
        party: () => ({
          ...baseParty,
          members: [{ ...first, level: 0, cr: 0.5 }, ...baseParty.members.slice(1)],
        }),
      },
    };
    const ruHtml = render({ session, layout: 'bg3', settings: { lang: 'ru' } });
    const enHtml = render({ session, layout: 'bg3', settings: { lang: 'en' } });
    expect(ruHtml).toContain('ПО 1/2');
    expect(ruHtml).not.toContain('Ур. 0');
    expect(enHtml).toContain('CR 1/2');
    expect(enHtml).not.toContain('Lv 0');
  });

  it('RollView показывает кнопку Пропустить во время броска и яркую Продолжить после приземления', () => {
    const session = createMockSession('roll');
    const rollingRu = render({ session, layout: 'bg3', settings: { reducedMotion: false, lang: 'ru' } });
    const rollingEn = render({ session, layout: 'bg3', settings: { reducedMotion: false, lang: 'en' } });
    expect(rollingRu).toContain('lp-rollview__primary is-skipping');
    expect(rollingRu).toContain('Пропустить');
    expect(rollingEn).toContain('Skip');

    const settledRu = render({ session, layout: 'bg3', settings: { reducedMotion: true, lang: 'ru' } });
    const settledEn = render({ session, layout: 'bg3', settings: { reducedMotion: true, lang: 'en' } });
    expect(settledRu).toContain('lp-rollview__primary is-continue');
    expect(settledRu).toContain('Продолжить');
    expect(settledEn).toContain('Continue');
  });

  it('реакция Щит рендерит тёплую золотисто-бронзовую SVG-иконку вместо холодного растра', () => {
    const base = createMockSession('combat');
    const prompt = {
      id: 'p',
      who: 'pim',
      reaction: 'shield',
      window: 'afterRoll',
      trigger: { actor: 'corvin', target: 'pim' },
      options: ['1'],
    } as ReactionPrompt;
    const session = { ...base, getState: () => ({ ...base.getState(), pendingReaction: prompt }) };
    const html = render({ session, layout: 'bg3' });
    expect(html).toContain('data-icon-tone="defense"');
    expect(html).not.toContain('icon-shield-spell');
  });

  it.each(['ru', 'en'] as const)('provides distinct compact resource names and keeps full labels (%s)', (lang) => {
    const base = createMockSession('combat');
    const ids = [
      'arcaneRecovery',
      'heroicInspiration',
      'legendaryResistance',
      'legendaryActions',
      'channelDivinity',
      'divineIntervention',
      'divineSense',
    ];
    const session: GameSession = {
      ...base,
      vm: {
        ...base.vm,
        resources: (actor) => ({
          ...base.vm.resources(actor),
          pools: ids.map((id) => ({
            id,
            name: { text: `Full ${id}` },
            max: 3,
            current: 2,
            tooltip: { kind: 'feature', id },
          })),
        }),
      },
    };
    const html = render({ session, layout: 'bg3', settings: { lang } });
    const compact = Array.from(html.matchAll(/class="lp-pool__short">([^<]+)</g), (match) => match[1]);
    expect(new Set(compact).size).toBe(ids.length);
    expect(compact).toContain(lang === 'ru' ? 'Бож. канал' : 'Ch. Divinity');
    for (const id of ids) expect(html).toContain(`title="Full ${id} · 2/3"`);
  });

  it('InitiativeBar и PartyPanel показывают совместный ход (inTurnGroup / canSwitchTurn / turnDone)', () => {
    const base = createMockSession('combat');
    const init = base.vm.initiative();
    const party = base.vm.party();
    const partyIds = init.entries.filter((e) => e.faction === 'party').map((e) => e.entityId);
    const activeId = partyIds[0];
    const switchableId = partyIds[1];
    const doneId = partyIds[2];
    const patchedInit = {
      ...init,
      entries: init.entries.map((e) => {
        if (e.entityId === activeId) return { ...e, current: true, inTurnGroup: true };
        if (e.entityId === switchableId) return { ...e, current: false, inTurnGroup: true, canSwitchTurn: true };
        if (e.entityId === doneId) return { ...e, current: false, inTurnGroup: true, turnDone: true };
        return e;
      }),
    };
    const patchedParty = {
      ...party,
      members: party.members.map((m) => {
        if (m.id === activeId) return { ...m, isTurn: true, inTurnGroup: true };
        if (m.id === switchableId) return { ...m, isTurn: false, inTurnGroup: true, canSwitchTurn: true };
        if (m.id === doneId) return { ...m, isTurn: false, inTurnGroup: true, turnDone: true };
        return m;
      }),
    };
    const session = {
      ...base,
      vm: {
        ...base.vm,
        initiative: () => patchedInit,
        party: () => patchedParty,
      },
    };
    const ruHtml = render({ session, layout: 'bg3', settings: { lang: 'ru' } });
    const enHtml = render({ session, layout: 'bg3', settings: { lang: 'en' } });
    expect(ruHtml).toContain('is-turn-group');
    expect(ruHtml).toContain('is-turn-switchable');
    expect(ruHtml).toContain('lp-member__turnready');
    expect(enHtml).toContain('class="lp-member__profile" aria-label="Open profile');
    expect(enHtml).toMatch(
      new RegExp(`data-party-profile="${switchableId}"[^>]+aria-label="[^"]*Click to switch turn`),
    );
    expect(ruHtml).toContain('Клик — переключить ход на этого героя');
    expect(enHtml).toContain('Click to switch turn to this hero');
    expect(ruHtml).not.toContain('ui.initiative.switchTurn');
    expect(enHtml).not.toContain('ui.initiative.switchTurn');
    if (doneId) expect(ruHtml).toContain('is-turn-done');
  });

  it('ReactionPrompt рендерит кости из scaleTables для выбранного круга hellishRebuke', () => {
    const base = createMockSession('combat');
    const prompt = {
      id: 'p-hr-render',
      who: 'pim',
      reaction: 'hellishRebuke',
      window: 'afterDamage',
      trigger: { actor: 'corvin', target: 'pim' },
      options: ['2', '3'],
    } as ReactionPrompt;
    const hellish = {
      id: 'hellishRebuke',
      name: 'ui.reaction.title',
      description: 'ui.reaction.title',
      window: 'afterDamage' as const,
      scope: 'self' as const,
      if: { p: 'relation' as const, a: 'self' as const, b: 'attacker' as const, is: 'enemy' as const },
      minSlotLevel: 1,
      cost: [{ res: 'reaction', amount: 1 }],
      prompt: 'ask' as const,
      source: 'SRD 5.2.1',
      license: 'CC-BY-4.0' as const,
      do: [
        {
          e: 'save' as const,
          who: 'attacker' as const,
          ability: 'dex' as const,
          dc: 12,
          onFail: [
            {
              e: 'damage' as const,
              to: 'attacker' as const,
              amount: { table: 'hellishRebukeDice', by: 'slotLevel' as const },
              type: 'fire' as const,
            },
          ],
          onSuccess: [
            {
              e: 'damage' as const,
              to: 'attacker' as const,
              amount: { half: { table: 'hellishRebukeDice', by: 'slotLevel' as const } },
              type: 'fire' as const,
            },
          ],
        },
      ],
    };
    const session = {
      ...base,
      content: {
        ...base.content,
        reactions: { ...base.content.reactions, hellishRebuke: hellish },
        scaleTables: {
          ...base.content.scaleTables,
          hellishRebukeDice: {
            id: 'hellishRebukeDice',
            points: [
              { at: 0, value: '2d10' },
              { at: 2, value: '3d10' },
              { at: 3, value: '4d10' },
            ],
          },
        },
      },
      getState: () => ({ ...base.getState(), pendingReaction: prompt }),
    };
    const html = render({ session, layout: 'bg3' });
    expect(html).toContain('3d10');
    expect(html).not.toContain('hellishRebukeDice');
  });
});
