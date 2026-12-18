# Этап 0, план A: фундамент (монорепо, ядро правил, контент, игровой слой)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Headless-ядро игры (D&D 2024), на котором вертикальный срез «Вступительное испытание» проходится целиком командами в тестах, без рендера.

**Architecture:** pnpm-монорепо на TypeScript. `@luprodo/rules` — детерминированный runtime (команда → валидация → события,
seeded RNG в состоянии, способности как данные). `@luprodo/content` — паки данных с zod-схемами и компилятором.
`@luprodo/game` — клиентская логика без рендера (сессия, ввод, ViewModels, ИИ, сценарий).

**Tech Stack:** TypeScript 7.1, pnpm 12, Vitest 5.1, zod 4.6, Biome 2.6, Node 26.

**Spec:** `docs/superpowers/specs/2026-12-18-stage0-mvp-design.md` + **нормативные контракты**
`docs/superpowers/specs/2026-12-18-stage0-contracts.md` + схема правил
`docs/research/bg3/data-architecture/11_recommendations_for_our_engine.md` (§3–§10). Правила D&D 2024:
`docs/research/rules/01–07*.md`, `03_conditions.md`, `06_equipment.md` (Weapon Mastery).

**Как читать план.** Тесты в шагах **нормативны**: они фиксируют поведение по правилам 2024 и контрактам.
Реализация остаётся за исполнителем, но имена, типы и сигнатуры — строго по контрактам и блокам
**Interfaces**. Если тест противоречит SRD 5.2.1 — сначала свериться с `docs/research/rules/`, затем
сообщить главному агенту (не менять контракт молча).

## Global Constraints

- TypeScript `strict: true`, ESM, `"type": "module"`. Никаких `any` в публичных API.
- `@luprodo/rules` не импортирует DOM, `three`, React. `@luprodo/game` не импортирует `three` и React.
- Детерминизм: весь случайный выбор — только через RNG из `GameState.rng` (sfc32). `Math.random` и `Date.now` в `rules` запрещены (Biome-правило + тест-грeп).
- Единицы — метры. 1,5 м = 5 фт. В данных разрешено `{ ft }`, компилятор переводит в метры (`ft * 0.3`).
- Ни одной пользовательской строки в коде: только i18n-ключи `ui.* | rules.* | content.<pack>.<kind>.<id>.name|desc | story.*`, словари `ru` и `en` обязательны.
- Тексты описаний контента — своими словами, не копировать книги (D3). Каждая запись контента имеет `source` и `license`.
- Пакеты контента: `core-srd521`, `original`, `homerules-bg3style`, `extended-2024`, `campaign-stage0`.
- Зависимости закреплены точными версиями: `typescript@7.1.2`, `vitest@5.1.2`, `zod@4.6.7`, `@biomejs/biome@2.6.11`. Новые зависимости — только с согласия главного агента.
- Коммиты локальные, сообщения на русском в стиле `feat(rules): …`, **без** Co-authored-by и упоминаний ИИ.
- Работать только в файлах своей задачи. Общие файлы (`package.json` корня, `pnpm-workspace.yaml`, `tsconfig.base.json`) правит только задача A0 или главный агент.

---

## Карта файлов (фиксирует декомпозицию)

```
package.json, pnpm-workspace.yaml, tsconfig.base.json, biome.json, vitest.workspace.ts
packages/rules/src/
  index.ts                 публичный экспорт
  types/                   core.ts (Id, Ability, DamageType, Distance, Subject, ValueExpr, DcExpr) · state.ts (GameState, Creature…)
                           commands.ts · events.ts · content.ts (ActionDef, StatusDef, Modifier, Effect, Condition, Trigger,
                           ReactionDef, ResourceDef, FeatureDef, ClassDef, ItemDef, CreatureTemplate, DialogueDef, MapDef)
  rng/sfc32.ts · rng/dice.ts                    RNG и кости («2d6+3», «1d8»)
  math/abilities.ts                             модификаторы, бонус мастерства
  modifiers/index.ts · modifiers/collect.ts     сбор модификаторов со статусов, фич, предметов
  queries/                                      ac.ts, attack.ts (бонус, шанс), save.ts, speed.ts, dc.ts, hitChance.ts
  conditions/evaluate.ts · conditions/predicates.ts
  effects/execute.ts · effects/handlers/*.ts    по файлу на вид эффекта
  statuses/apply.ts · statuses/tick.ts · statuses/concentration.ts
  spatial/compileMap.ts · spatial/nav.ts · spatial/los.ts · spatial/cover.ts · spatial/aoe.ts · spatial/height.ts
  pipeline/declare.ts · pipeline/resolve.ts · pipeline/windows.ts · pipeline/reactions.ts · pipeline/mastery.ts
  combat/initiative.ts · combat/turns.ts · combat/death.ts · combat/hazards.ts
  world/exploration.ts · world/interact.ts · world/items.ts
  story/dialogue.ts · story/storyEffects.ts
  engine.ts                                     applyCommand(state, cmd, content, map): CommandResult
packages/rules/test/  …по зеркалу src + scenarios/*.test.ts
packages/content/src/  schemas/*.ts · compiler/*.ts · loc.ts · index.ts (loadBundle)
packages/content/packs/<packId>/  pack.json · actions/ · statuses/ · features/ · classes/ · items/ · creatures/ · resources/ · loc/ru.json · loc/en.json
packages/content/packs/campaign-stage0/  maps/trialCourtyard.ts · dialogues/*.json · encounters.json · party.json · loot.json
packages/game/src/  session.ts · transport/local.ts · live.ts · presentation.ts · input/controller.ts · input/overlay.ts
                    vm/*.ts · ai/brain.ts · ai/score.ts · scenario/checkpoints.ts · debug.ts · index.ts
```

---

### Task A0: Монорепо и инструменты

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `biome.json`, `vitest.workspace.ts`, `.nvmrc` (`26`)
- Create: `packages/{rules,content,game,ui,render-core,scene3d}/package.json` + `tsconfig.json` + `src/index.ts`
- Create: `packages/skins/{s1-painted-iso,s2-stylized-3d,s3-manhwa,s4-pixel-3d,s5-tabletop}/package.json` + `src/index.ts`
- Create: `apps/web/package.json`, `apps/web/index.html`, `apps/web/src/main.tsx`, `apps/web/vite.config.ts`
- Test: `packages/rules/test/smoke.test.ts`

**Interfaces:**
- Produces: скрипты корня `pnpm test` (vitest run), `pnpm typecheck` (`tsc -b`), `pnpm lint` (biome check), `pnpm dev` (vite apps/web), `pnpm build`.
  Имена пакетов `@luprodo/rules|content|game|ui|render-core|scene3d|skin-s1…s5`, `apps/web` = `@luprodo/web`.

- [ ] **Step 1: Корень.** `package.json`:
```json
{
  "name": "luprodo", "private": true, "type": "module", "packageManager": "pnpm@12.29.0",
  "scripts": { "test": "vitest run", "typecheck": "tsc -b", "lint": "biome check .", "dev": "pnpm --filter @luprodo/web dev", "build": "pnpm -r build" },
  "devDependencies": { "typescript": "7.1.2", "vitest": "5.1.2", "@biomejs/biome": "2.6.11" }
}
```
`pnpm-workspace.yaml`: `packages: ["packages/*", "packages/skins/*", "apps/*"]`.
`tsconfig.base.json`: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes: false`, `module/moduleResolution: "NodeNext"|"Bundler"` (Bundler для пакетов, которые собирает Vite), `composite: true`, `declaration: true`, `target: "ES2023"`.
`biome.json`: formatter 2 пробела, lineWidth 120, правило `noRestrictedGlobals` для `Math.random`/`Date` в `packages/rules/**`.

- [ ] **Step 2: Пакеты-скелеты.** Каждый `package.json`: `"name"`, `"type":"module"`, `"main":"src/index.ts"`, `"types":"src/index.ts"` (исходники напрямую, без сборки внутри монорепо), зависимости по графу контрактов §1 через `"workspace:*"`. Зависимости рантайма на этом шаге: `content` → `zod@4.6.7`; `ui` → `react@19.3.1`, `react-dom@19.3.1`; `render-core`/`scene3d`/скины → `three@0.187.0`, `postprocessing@6.39.6`; `apps/web` → `vite@8.4.4`, `@vitejs/plugin-react@6.3.1`; dev: `@types/react@19.3.4`, `@types/three@0.187.0`.

- [ ] **Step 3: Смоук-тест.**
```ts
// packages/rules/test/smoke.test.ts
import { describe, it, expect } from 'vitest';
import * as rules from '../src/index';
describe('smoke', () => { it('пакет импортируется', () => { expect(rules).toBeTypeOf('object'); }); });
```
- [ ] **Step 4:** `pnpm install && pnpm typecheck && pnpm test && pnpm lint` — всё зелёное. `pnpm dev` открывает пустую страницу «LUPRODO — stage 0».
- [ ] **Step 5: Commit** `chore: монорепо этапа 0 (pnpm, TS, vitest, biome, скелеты пакетов)`

---

### Task A1: Ядро — типы, RNG, кости, d20-тесты, модификаторы, запросы

**Files:**
- Create: `packages/rules/src/types/*.ts` (все типы из контрактов §3–§4 и документа 11 §3–§9 с правками контрактов §9)
- Create: `rng/sfc32.ts`, `rng/dice.ts`, `math/abilities.ts`, `modifiers/*.ts`, `queries/*.ts`
- Test: `packages/rules/test/{rng,dice,abilities,modifiers,queries}.test.ts`

**Interfaces:**
- Produces:
```ts
export function createRng(seed: string): GameState['rng'];
export function nextU32(rng: GameState['rng']): number;          // мутирует rng.s (вызывать только на черновике состояния)
export function rollDie(rng, sides: number): number;
export function parseDice(expr: string): { count: number; sides: number; bonus: number }[];
export function rollDice(rng, expr: string): { total: number; rolls: number[] };
export function abilityMod(score: number): number;               // floor((score-10)/2)
export function proficiencyBonus(totalLevel: number): number;    // 2 + floor((lvl-1)/4)
export function collectModifiers(state: GameState, who: EntityId, content: ContentBundle): ActiveModifier[];
export function d20Test(draft: GameState, p: D20TestParams, content: ContentBundle): RollBreakdown; // учитывает rollMode/rollBonus/autoResult
export const queries: { ac(...); attackBonus(...); saveBonus(...); spellSaveDc(...); speed(...); hitChance(...): number /*0..1*/ };
```
- [ ] **Step 1: Тесты (пишем первыми).**
```ts
import { createRng, nextU32, rollDice, parseDice, abilityMod, proficiencyBonus } from '../src';
it('sfc32 детерминирован', () => {
  const a = createRng('trial'); const b = createRng('trial');
  expect([nextU32(a), nextU32(a)]).toEqual([nextU32(b), nextU32(b)]);
});
it('кости в диапазоне и разбор выражения', () => {
  const r = createRng('x'); for (let i = 0; i < 1000; i++) { const { total } = rollDice(r, '2d6+3'); expect(total).toBeGreaterThanOrEqual(5); expect(total).toBeLessThanOrEqual(15); }
  expect(parseDice('1d8+2')).toEqual([{ count: 1, sides: 8, bonus: 2 }]);
});
it('модификаторы и мастерство по 2024', () => {
  expect([abilityMod(1), abilityMod(10), abilityMod(15), abilityMod(20)]).toEqual([-5, 0, 2, 5]);
  expect([1, 4, 5, 9, 13, 17, 20].map(proficiencyBonus)).toEqual([2, 2, 3, 4, 5, 6, 6]);
});
```
`d20Test`: (a) преимущество бросает 2 d20 и берёт большее, `d20.length === 2`; (b) преимущество + помеха = обычный бросок; (c) `autoResult: 'fail'` (Paralyzed, спасбросок Str) → `outcome: 'failure'` без учёта total; (d) натуральная 20 на атаке → `critSuccess`, натуральная 1 → `critFailure`; на проверках навыков nat 20/1 **не** автоуспех, если `houseRules.nat20AutoSuccessChecks === false`.
`queries.ac`: кольчуга (16) + щит (+2) = 18; кожаный доспех 11 + Ловкость 16 (+3) = 14; средний доспех ограничивает Ловкость +2. Bless `rollBonus {dice:'1d4'}` попадает в `mods` атаки.
- [ ] **Step 2:** `pnpm vitest run packages/rules` — тесты падают (нет реализации).
- [ ] **Step 3:** Реализация по контрактам. ModifierIndex: сбор с `statuses` → `StatusDef.modifiers`, `features` → `FeatureDef.modifiers`, экипировки → `ItemDef.modifiers`; фильтр `when` через `evaluateCondition` (заглушка, возвращающая `ok: true`, допускается до A2, но с TODO-тестом в A2).
- [ ] **Step 4:** Тесты зелёные, `pnpm typecheck` зелёный.
- [ ] **Step 5: Commit** `feat(rules): типы, RNG, кости, d20-тесты, модификаторы, запросы`

---

### Task A2: Условия, эффекты, статусы, концентрация

**Files:**
- Create: `conditions/evaluate.ts`, `conditions/predicates.ts`, `effects/execute.ts`, `effects/handlers/{damage,heal,tempHp,applyStatus,removeStatus,save,move,attack,resource,hazard,grantAction,endConcentration,setFlag,if,chance}.ts`, `statuses/{apply,tick,concentration}.ts`
- Test: `packages/rules/test/{conditions,effects,statuses,concentration}.test.ts`

**Interfaces:**
- Consumes: типы и запросы A1.
- Produces:
```ts
export function evaluateCondition(c: Condition, ctx: EvalContext, mode: 'fast' | 'explain'): CondResult;
export function executeEffects(draft: GameState, effects: Effect[], ctx: EffectContext, content: ContentBundle, out: GameEvent[]): void;
export function applyStatus(draft, target: EntityId, statusId: StatusId, opts: { sourceId?: EntityId; duration?: DurationSpec; concentrationOf?: EntityId }, content, out): void;
export function tickStatuses(draft, at: { phase: 'turnStart' | 'turnEnd'; actor: EntityId }, content, out): void;
export function concentrationCheck(draft, who: EntityId, damage: number, content, out): void; // DC = max(10, floor(dmg/2)), max 30
```
- [ ] **Step 1: Тесты.**
  - `explain` собирает **все** причины: `{all:[{p:'distance',…,d:{m:1.5}}, {p:'resource',…}]}` при двух нарушениях → `reasons.length === 2`, коды `'tooFar'`, `'noResource'`.
  - `damage` с сопротивлением огню: 11 урона → 5; иммунитет → 0; уязвимость → 22. Временные хиты поглощают урон первыми.
  - `damage` до 0 хитов у персонажа отряда → `life.state = 'downed'`, у монстра → `'dead'`. Урон в состоянии `downed` = провал спасброска от смерти (крит = 2 провала).
  - `applyStatus` с `stacking.policy='refresh'` не дублирует экземпляр; `'stackInstances'` — дублирует.
  - Prone (2024): атаки по цели в пределах 1,5 м — с преимуществом, дальше — с помехой; свои атаки — с помехой.
  - `endsOn.saveAt: 'endOfTurn'` (Hold Person-подобный статус) — спасбросок в конце хода цели снимает статус при успехе.
  - Концентрация: урон 22 → Сл 11; урон 70 → Сл 35 ограничивается 30; провал снимает все `statusIds` концентрации и шлёт событие `concentration{op:'end'}`. Новое заклинание с концентрацией снимает старое.
- [ ] **Step 2–4:** провал → реализация → зелёные тесты + typecheck.
- [ ] **Step 5: Commit** `feat(rules): условия с объяснениями, эффекты, статусы, концентрация`

---

### Task A3: Пространство — карта, навигация, LOS, укрытия, AoE, высота

**Files:**
- Create: `spatial/{compileMap,nav,los,cover,aoe,height}.ts`
- Test: `packages/rules/test/spatial/*.test.ts` + фикстура `test/fixtures/miniMap.ts` (12×12 м: пол, платформа 3 м с лестницей, 2 колонны, стена)

**Interfaces:**
- Produces:
```ts
export function compileMap(def: MapDef): CompiledMap;                                   // heightfield, walkable, blockers
export function findPath(map: CompiledMap, from: Vec3, to: Vec3, opts?: { blockedBy?: Vec3[]; radius?: number }): { points: Vec3[]; length: number } | null;
export function pathCost(map: CompiledMap, points: Vec3[], mods: { difficult?: (p: Vec3) => boolean }): number; // трудная местность ×2
export function hasLineOfSight(map: CompiledMap, from: Vec3, to: Vec3): boolean;        // от «глаз» (y + 1.5 м) до центра цели (y + 0.9 м)
export function coverBetween(map: CompiledMap, from: Vec3, to: Vec3): 'none' | 'half' | 'threeQuarters' | 'full'; // +2 / +5 к КД и спасброскам Ловкости
export function inArea(shape: AoeShape, origin: Vec3, dir: Vec3 | undefined, size: number, width: number | undefined, p: Vec3): boolean;
export function heightDelta(a: Vec3, b: Vec3): number;                                  // для houseRules.highGroundAdvantage (порог 2,5 м)
```
- [ ] **Step 1: Тесты.** Путь вокруг колонны длиннее прямой, но существует. На платформу можно попасть только через лестницу (кратчайший путь проходит через неё). `findPath` к недостижимой точке (внутри стены) → `null`. Полное укрытие: стена между точками → LOS `false`. Колонна высотой 3 м частично перекрывает → `'half'` (правило: доля из 5 лучей к углам цели, 1–2 перекрыто → half, 3–4 → threeQuarters, 5 → full). Конус 4,5 м (15 фт) — точка на оси на 4 м внутри, на 5 м — снаружи, точка под углом 60° от оси — снаружи (конус 2024: ширина в конце равна длине → полуугол ≈ 26,57°). Сфера радиуса 6 м (20 фт) по центру точки — граница включительна.
- [ ] **Step 2–4:** провал → реализация (A* 8-направлений по сетке 0,5 м, сглаживание string pulling, высотный перепад > 0,6 м между соседями не проходим, кроме лестниц/рамп и `climbLinks`) → зелёные тесты.
- [ ] **Step 5: Commit** `feat(rules): карта, навигация, LOS, укрытия, шаблоны AoE`

---

### Task A4: Конвейер действий, реакции, атаки по возможности, мастерство оружия

**Files:**
- Create: `pipeline/{declare,resolve,windows,reactions,mastery}.ts`, `combat/death.ts`, `combat/hazards.ts`
- Test: `packages/rules/test/pipeline/*.test.ts`, `test/fixtures/duel.ts` (бойцы и монстры с фиксированными статами, без контента пакетов)

**Interfaces:**
- Consumes: A1–A3.
- Produces:
```ts
export function validateAction(state: GameState, actor: EntityId, action: ActionId, targets: TargetSpec, opts: { slotLevel?: number; variant?: string }, content, map): CondResult;
export function resolveAction(draft: GameState, cmd: Extract<Command, { t: 'useAction' }>, content, map, out: GameEvent[]): void;
export function openWindow(draft, window: PipelineWindow, ctx: WindowContext, content, out): 'continue' | 'paused'; // paused → pendingReaction
export function resumeAfterReaction(draft, decision: Extract<Command, { t: 'reaction' }>, content, map, out): void;
export function leavingReachProvokes(state, mover: EntityId, path: Vec3[], content): { at: Vec3; by: EntityId }[];
```
- [ ] **Step 1: Тесты (по SRD 5.2.1).**
  - Атака оружием: d20 + мод (Сила или Ловкость для фехтовального) + БМ против КД; урон — кость оружия + мод. Крит удваивает **кости** урона (не модификатор).
  - Два действия «Атака» не разрешены без Action Surge. После Action Surge (`resource actionSurge −1`) доступно второе действие.
  - Spell slot: «Magic Missile» с ячейкой 2-го уровня даёт 4 дротика (`upcast.perSlotAbove.targets = 1`), каждый 1d4+1 урона силовым полем, без броска атаки.
  - Спасбросок с `onSaveSuccess: 'half'` (Burning Hands, Сл 13): успех → половина, округление вниз.
  - Окно `afterRoll`: реакция «Shield» (+5 КД до начала следующего хода) превращает попадание 17 против КД 14 в промах. Реакция предлагается только при `usefulness:'changesOutcome'`, то есть при КД 14 и броске 20 (крит) — не предлагается.
  - `reactionPolicy: 'ask'` у игрока → `pendingReaction` и событие `reactionPrompt`; команда `reaction{accept:false}` продолжает конвейер.
  - Атака по возможности: выход из досягаемости врага провоцирует атаку реакцией. Отход (Disengage) — не провоцирует. Принудительное перемещение (Push) — не провоцирует.
  - Мастерство оружия 2024 (по одному тесту на каждое): Sap (помеха на следующую атаку цели), Vex (преимущество на следующую атаку по цели), Topple (спасбросок Тел. со Сл 8 + мод + БМ, иначе Prone), Push (до 3 м от атакующего, цель Large и меньше), Slow (−3 м скорости до начала вашего хода), Graze (при промахе урон = мод характеристики), Cleave (раз в ход дополнительная атака по другому врагу в 1,5 м от первой цели, урон без мода), Nick (дополнительная атака лёгким оружием в рамках действия «Атака»).
  - Sneak Attack: раз в ход, 2d6 на 3-м уровне, при преимуществе **или** союзнике в 1,5 м от цели и без помехи.
  - «При смерти»: спасбросок от смерти в начале хода: 10+ успех, nat 20 → 1 хит, nat 1 → 2 провала; 3 успеха → `stable`, 3 провала → `dead`. Help (домашнее правило `helpRevivesDowned`) поднимает с 1 хитом; без флага — только стабилизация (проверка Медицины Сл 10 или действие 2024 «Help» → стабилизация).
  - Поверхности: Grease создаёт `hazard grease` радиусом 1,5 м (10 фт квадрат → круг радиуса 1,5 м); огонь по grease → `transform ignite` → горящая поверхность (урон огнём 1d4 при входе и в начале хода). Бочка с маслом при уроне огнём или ≥ 5 любого урона взрывается: 3d6 огнём, спасбросок Ловкости Сл 13, радиус 3 м.
  - Высота (`houseRules.highGroundAdvantage`): атакующий выше цели на ≥ 2,5 м → `+2` к броску атаки дальнобойным оружием (в духе BG3), ниже → `−2`; флаг выключен → без модификатора.
- [ ] **Step 2–4:** провал → реализация конвейера по разделу «Конвейер действия» документа 11 → тесты зелёные.
- [ ] **Step 5: Commit** `feat(rules): конвейер действий, реакции, OA, мастерство оружия, смерть, поверхности`

---

### Task A5: Поток боя, исследование, предметы, диалоги, движок команд

**Files:**
- Create: `combat/{initiative,turns}.ts`, `world/{exploration,interact,items}.ts`, `story/{dialogue,storyEffects}.ts`, `engine.ts`
- Test: `packages/rules/test/{combat,exploration,items,dialogue,engine}.test.ts`

**Interfaces:**
- Produces:
```ts
export function applyCommand(state: GameState, cmd: Command, content: ContentBundle, map: CompiledMap): CommandResult; // чистая: клонирует state (structuredClone), события с seq
export function startCombat(draft, opts: { participants: EntityId[]; surprised?: EntityId[] }, content, out): void;
export function createInitialState(params: { seed: string; scenario: ScenarioDef; content: ContentBundle; map: CompiledMap; houseRules?: Partial<HouseRules> }): GameState;
```
`applyCommand` возвращает **новое** состояние в `result.state` (расширение контракта: `{ ok: true; state: GameState; events: GameEvent[] }`).

- [ ] **Step 1: Тесты.**
  - Инициатива 2024: d20 + мод Ловкости. Застигнутые врасплох (surprised) бросают с помехой. Порядок по убыванию, ничья — по Ловкости, затем детерминированно по RNG.
  - Ход: сброс `movementLeft = speed`, действие, бонус, реакция восстанавливается в начале собственного хода. `endTurn` не своим персонажем → `ok:false, reasons:[{code:'notYourTurn'}]`.
  - Длительности `{rounds: 1}` истекают в правильный момент (тест с Bless 10 раундов + концентрация).
  - Бой заканчивается, когда у `hostile` все `dead` или `fled` → `combatEnded{result:'victory'}`, `mode='exploration'`, XP начисляется по CR (таблица 2024: CR 1/8 = 25, 1/4 = 50, 1/2 = 100, 1 = 200, 2 = 450).
  - Исследование: `moveTo` с `group:true` ставит ведомых в строй позади лидера (смещения 1,5 м, без пересечений). `stop` с точкой не на пути → отказ `'notOnPath'`. Расцепленный персонаж не следует.
  - `interact pickLock`: проверка Ловкости (Ловкость рук) против `lockDc`; успех → `prop{locked:false}`. Ключ в инвентаре → открытие без проверки.
  - `equip` щита меняет КД (запрос `queries.ac`), двуручное оружие освобождает `offHand`.
  - Диалог: узел `check` бросает проверку навыка; `useInspiration` перебрасывает один раз и тратит героическое вдохновение; результат `checkResult`. `StoryEffect startCombat{encounter, ambush:true}` → враги без застигнутости, отряд — с помехой на инициативу.
  - Детерминизм: один и тот же список из 40 команд с одним seed даёт побайтово одинаковые `state` и `events` (сравнение JSON).
- [ ] **Step 2–4:** провал → реализация → тесты зелёные.
- [ ] **Step 5: Commit** `feat(rules): бой, исследование, предметы, диалоги, applyCommand`

---

### Task A6: Контент — схемы, компилятор, паки среза

**Files:**
- Create: `packages/content/src/schemas/*.ts` (zod-схемы, зеркалящие типы `rules/types/content.ts`), `compiler/{load,resolve,validate,lint}.ts`, `loc.ts`, `index.ts`
- Create: паки `packages/content/packs/{core-srd521,original,homerules-bg3style,extended-2024,campaign-stage0}/…`
- Test: `packages/content/test/{schemas,compiler,packs}.test.ts`

**Interfaces:**
- Consumes: типы `@luprodo/rules`.
- Produces:
```ts
export function loadBundle(packIds: string[], opts?: { locale?: 'ru' | 'en' }): ContentBundle;  // синхронно, JSON импортируется статически (vite/node)
export function validateBundle(b: ContentBundle): { errors: ContentError[]; warnings: ContentError[] }; // path: pack/file/id/field
export function t(bundle: ContentBundle, key: string, params?: Record<string, string | number>, locale?: 'ru' | 'en'): string;
export const STAGE0_PACKS = ['core-srd521', 'original', 'homerules-bg3style', 'extended-2024', 'campaign-stage0'] as const;
```
Состав контента (минимум для среза; механика — по `docs/research/rules/`, текст — своими словами, RU+EN):
- **core-srd521**: 15 состояний 2024 как `StatusDef` (Blinded, Charmed, Deafened, Exhaustion (уровни 1–6: −2×ур к d20-тестам, −1,5 м×ур скорости), Frightened, Grappled, Incapacitated, Invisible, Paralyzed, Petrified, Poisoned, Prone, Restrained, Stunned, Unconscious); базовые действия (Attack, Dash, Disengage, Dodge, Help, Hide, Influence, Magic, Ready — только для ИИ-заглушки не нужен, Search, Study, Utilize, Shove/Grapple как варианты Unarmed Strike 2024), Jump/Throw/Drink Potion; оружие (Longsword, Shortsword, Mace, Shortbow, Light Crossbow, Dagger, Quarterstaff, Javelin, Scimitar) с мастерством; доспехи (Leather, Studded, Chain Shirt, Chain Mail, Shield); заклинания: Fire Bolt, Ray of Frost, Sacred Flame, Toll the Dead, Magic Missile, Burning Hands, Shield, Grease, Healing Word, Cure Wounds, Bless, Guiding Bolt, Scorching Ray, Misty Step, Spiritual Weapon, Hold Person; классы до 3-го уровня: Боец (Champion не нужен), Плут, Жрец (Life Domain), Волшебник (Evoker); монстры 2024: Bandit, Bandit Captain, Scout, Skeleton, Wolf; Potion of Healing (2d4+2).
- **extended-2024**: Fighter — Battle Master (кости превосходства d8 ×4, приёмы Trip Attack, Precision Attack, Riposte, Сл = 8 + БМ + мод Силы/Ловкости); Rogue — Assassin (Assassinate: преимущество против существ, ещё не ходивших в бою, + урон = уровень плута при попадании в первом раунде; Assassin's Tools).
- **homerules-bg3style**: флаги из спецификации §5 + действия Jump и Shove как бонусные действия (подменяют базовые при включённом флаге).
- **original**: ничего обязательного (место под оригинальный контент).
- **campaign-stage0**: карта `trialCourtyard` (32×32 м, галерея +3 м с лестницей и приставной лестницей, 6 колонн, ворота, 3 бочки с маслом, 4 факела, запертый сундук Сл 13), шаблоны 4 персонажей отряда (3-й уровень, стандартный массив характеристик, экипировка), экзаменатор (neutral), энкаунтер (полный и облегчённый), диалоги `proctor_intro` (Insight Сл 12 → флаг `ambushHint`) и `deserter_leader` (Persuasion Сл 15 / Intimidation Сл 14 / Deception Сл 13; успех → половина банды уходит), лут (необычный щит «Щит наставника» +1 КД, кольцо с +1 к спасброскам, 2 Potion of Healing, 45 зм), локализация RU/EN.
- [ ] **Step 1: Тесты.** `validateBundle(loadBundle(STAGE0_PACKS)).errors` пуст. Каждый `LocKey` имеет `ru` и `en`. Каждая ссылка (`ActionId`, `StatusId`, `FeatureId`, шаблоны) резолвится. `{ft:30}` → 9 м. Бандит 2024: КД 12, 11 хитов (2d8+2). Fire Bolt масштабируется на 5/11/17 уровнях. Нет записей без `source`/`license`. Линтер ловит запрещённые слова из стоп-листа товарных знаков (`docs/research/rules/00_legal_and_sources.md` §8).
- [ ] **Step 2–4:** провал → реализация → тесты зелёные.
- [ ] **Step 5: Commit** `feat(content): схемы, компилятор и паки этапа 0`

---

### Task A7: Игровой слой — сессия, ввод, ViewModels, ИИ, контрольные точки

**Files:**
- Create: `packages/game/src/{session,live,presentation,debug,index}.ts`, `transport/local.ts`, `input/{controller,overlay}.ts`, `vm/{party,hotbar,initiative,combatLog,tooltip,hoverInfo,characterSheet,inventory,dialogue,endScreen}.ts`, `ai/{brain,score}.ts`, `scenario/checkpoints.ts`
- Test: `packages/game/test/{session,controller,vm,ai,checkpoints,fullSlice}.test.ts` (с `FakeRenderer`, у которого `present()` резолвится сразу, а `pick()` возвращает заданные точки)

**Interfaces:**
- Consumes: `applyCommand`, `createInitialState`, запросы `rules`, `loadBundle`.
- Produces: `createSession(opts: { seed: string; skinRenderer?: Renderer; locale: 'ru' | 'en'; checkpoint?: CheckpointId }): GameSession` — строго по контрактам §5. `type CheckpointId = 'start' | 'dialogue' | 'roll' | 'combat' | 'aoe' | 'inventory' | 'end'`.
- [ ] **Step 1: Тесты.**
  - `vm.hotbar(actor)` для волшебника содержит Fire Bolt и Burning Hands; без ячеек 1-го уровня Burning Hands `enabled:false` с причиной `noSpellSlot`.
  - `vm.hoverInfo()` при наведении цели атаки даёт `hitChance` = (21 − (КД − бонус)) / 20 с учётом преимущества (1 − (1 − p)²), обрезка [0,05; 0,95].
  - Контроллер: клик по земле в режиме `select` → `moveTo`; выбор действия → режим `targeting`; Esc → `select`; при `targeting` для конуса `OverlayState.aoe.affected` содержит врагов в конусе.
  - `presentation`: ход ИИ не начинается, пока очередь не пуста.
  - ИИ: лучник на галерее не спускается и стреляет; бандит рядом с раненым волшебником атакует его (фокус на низких хитах); никто не тратит ход впустую, если есть доступная атака.
  - Контрольные точки: `createSession({ checkpoint: 'combat', seed: '42' })` даёт `mode === 'combat'`, а при `'aoe'` — волшебник в режиме таргетинга Burning Hands с двумя врагами в шаблоне.
  - **fullSlice**: скриптовое прохождение (диалог → провал проверки → бой → победа ИИ-автопилотом отряда → лут → экипировка → `sceneEnded`) завершается за ≤ 400 команд при seed `42` и `7`.
- [ ] **Step 2–4:** провал → реализация → тесты зелёные, `pnpm test` по всему репо зелёный.
- [ ] **Step 5: Commit** `feat(game): сессия, ввод, ViewModels, ИИ, контрольные точки`

---

## Порядок и параллелизм

A0 → (A1 ∥ A6-схемы) → A2 → A3 → A4 → A5 → (A6-паки ∥ A7). A6-паки можно писать параллельно A2–A5 по типам из A1.
Каждая задача проходит двухэтапное ревью (соответствие плану, затем качество) до перехода к следующей.
