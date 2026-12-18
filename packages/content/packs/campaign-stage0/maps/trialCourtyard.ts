/**
 * «Старый двор испытаний» — карта среза этапа 0 (спецификация §4, план A6, `docs/design/stage0_characters.md`).
 * Руины внутреннего двора XII века 32 × 32 м: жёлтый известняк, плющ, обвалившаяся галерея, под плитами — оссуарий.
 *
 * Север — +Z, восток — +X (контракты §2). Браши и боксы `blocks` пропов выровнены по сетке 0,5 м (A3 `compileMap`),
 * пропы с `blocks` повёрнуты на углы, кратные 90° (точная ветка поворота). Точки декоративных пропов без `blocks`
 * (факелы, знамя, приставная лестница) стоят у граней стен и к сетке не привязаны.
 *
 * ```
 *  z=32 ┌──────────────────────── северная стена ─────────────────────────┐
 *       │░░ галерея +3 м (z 27,5–31,5) ░░░ бочка₃ ░ Сорока ░░░░░░░░░░░░░░░│
 *  27,5 │▲▲═══════════ ·обвал· ══════════════════════════════ ┆ ════════│  ═ парапет 0,6 м, ┆ приставная лестница
 *       │▲▲            :щебень:        [сундук]                ┆         │  ▲ каменная лестница вдоль западной стены
 *       │▲▲            :::::::   ┌──плиты оссуария──┐ ■блок            │
 *       │▲▲                      │ скелет₁  скелет₂ │                    │
 *       │▲▲   ●        бочка₁    └──────────────────┘ бочка₂     ●     │  ● колонны (6)
 *   20  │▲▲         бандит₁    ▐ Корвин  волк ▌  бандит₂ ▣ящик         │  ▐ ▌ опоры арки
 *       │                      ▐────арка─────▌                         │
 *       │        ┌───────────── зона-триггер «главарь» ────────┐       │
 *       │     ●  └─────────────────────────────────────────────┘ ●     │
 *       │                                                              │
 *       │     ●     ▣ящик                                       ●  :::│  ::: щебень
 *  3,5  └────── факел ─────────────┤ворота├────────── факел ───────────┘
 *       │  Хорвен Дол      Кайрен, Ильвера, Тамир, Пим  (подход за воротами)
 *  z=0  x=0                                                         x=32
 * ```
 *
 * Тактика: галерея даёт разведчику настоящую высоту (+3 м ≥ порога 2,5 м домашнего правила `highGroundAdvantage`)
 * и укрытие за парапетом; подняться можно по лестнице на западе (8 м подъёма), по приставной лестнице на востоке
 * (лазание ×2) или никак. С обвала галереи можно спрыгнуть на щебень (2,5 м, без урона от падения).
 * Колонны и опоры арки дают укрытие (геометрию решают лучи A3), бочки с маслом стоят у вражеских позиций.
 */
import type { MapBrush, MapDef, MapProp, MapSpawn, Vec3 } from '@luprodo/rules';

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** Юг (к воротам) — направление взгляда защитников двора; север — отряда, входящего в ворота. */
const FACE_NORTH = 0;
const FACE_EAST = Math.PI / 2;
const FACE_SOUTH = Math.PI;

/** Высота галереи над двором, м. */
export const GALLERY_HEIGHT = 3;
/**
 * Верх обломанной балюстрады (0,6 м над галереей): стрелку со двора разведчица за ней видна по пояс —
 * половинное укрытие; вблизи галереи (крутой угол) — три четверти.
 */
const PARAPET_TOP = GALLERY_HEIGHT + 0.6;

const LIMESTONE_WALL = 'limestone_wall';

const brushes: MapBrush[] = [
  // Пол двора и подход за воротами (z 0–3) — одна плита.
  {
    id: 'floor',
    kind: 'floor',
    min: v(0, -0.3, 0),
    max: v(32, 0, 32),
    material: 'limestone_flagstones',
    tags: ['ivy', 'cracked'],
  },
  // Плиты над старым оссуарием: под ними прячутся скелеты.
  {
    id: 'crypt_slabs',
    kind: 'floor',
    min: v(13, -0.3, 22),
    max: v(19, 0, 25.5),
    material: 'crypt_slabs',
    tags: ['ossuary'],
  },

  // Стены двора, 0,5 м толщиной. Южная — с проёмом ворот x 14,5–17,5.
  { id: 'wall_w', kind: 'wall', min: v(0, 0, 3), max: v(0.5, 5, 32), material: LIMESTONE_WALL, tags: ['ivy'] },
  { id: 'wall_e', kind: 'wall', min: v(31.5, 0, 3), max: v(32, 5, 32), material: LIMESTONE_WALL, tags: ['ivy'] },
  { id: 'wall_n', kind: 'wall', min: v(0.5, 0, 31.5), max: v(31.5, 6.5, 32), material: LIMESTONE_WALL, tags: ['ivy'] },
  { id: 'wall_s_w', kind: 'wall', min: v(0, 0, 3), max: v(14.5, 4.5, 3.5), material: LIMESTONE_WALL, tags: ['ivy'] },
  { id: 'wall_s_e', kind: 'wall', min: v(17.5, 0, 3), max: v(32, 4.5, 3.5), material: LIMESTONE_WALL, tags: ['ivy'] },

  // Галерея вдоль севера: сплошной массив кладки, верх +3 м (под ней не пройти — карта 2.5D).
  {
    id: 'gallery',
    kind: 'platform',
    min: v(0.5, 0, 27.5),
    max: v(31.5, GALLERY_HEIGHT, 31.5),
    material: 'limestone_blocks',
    tags: ['gallery', 'ivy'],
  },
  // Парапет галереи 0,6 м: проходы у верха лестницы (x 0,5–2,5) и у приставной лестницы (x 27,5–29), обвал x 9–12.
  {
    id: 'parapet_w',
    kind: 'wall',
    min: v(2.5, GALLERY_HEIGHT, 27.5),
    max: v(9, PARAPET_TOP, 28),
    material: 'limestone_balustrade',
    tags: ['parapet'],
  },
  {
    id: 'parapet_c',
    kind: 'wall',
    min: v(12, GALLERY_HEIGHT, 27.5),
    max: v(27.5, PARAPET_TOP, 28),
    material: 'limestone_balustrade',
    tags: ['parapet'],
  },
  {
    id: 'parapet_e',
    kind: 'wall',
    min: v(29, GALLERY_HEIGHT, 27.5),
    max: v(31.5, PARAPET_TOP, 28),
    material: 'limestone_balustrade',
    tags: ['parapet'],
  },
  // Каменная лестница вдоль западной стены: подъём на север (rotY 0), 3 м на 8 м.
  {
    id: 'stairs_w',
    kind: 'stairs',
    min: v(0.5, 0, 19.5),
    max: v(2.5, GALLERY_HEIGHT, 27.5),
    rotY: 0,
    material: 'limestone_steps',
    tags: ['gallery_access'],
  },

  // Шесть колонн аркады (1 × 1 м), две из них обломаны. Укрытие от колонны решают лучи A3.
  {
    id: 'pillar_w1',
    kind: 'pillar',
    min: v(6.5, 0, 8.5),
    max: v(7.5, 5, 9.5),
    material: 'limestone_column',
    tags: ['ivy'],
  },
  { id: 'pillar_w2', kind: 'pillar', min: v(6.5, 0, 14), max: v(7.5, 5, 15), material: 'limestone_column' },
  {
    id: 'pillar_w3',
    kind: 'pillar',
    min: v(6.5, 0, 19.5),
    max: v(7.5, 2.5, 20.5),
    material: 'limestone_column',
    tags: ['broken'],
  },
  { id: 'pillar_e1', kind: 'pillar', min: v(24.5, 0, 8.5), max: v(25.5, 5, 9.5), material: 'limestone_column' },
  {
    id: 'pillar_e2',
    kind: 'pillar',
    min: v(24.5, 0, 14),
    max: v(25.5, 3.5, 15),
    material: 'limestone_column',
    tags: ['broken', 'ivy'],
  },
  { id: 'pillar_e3', kind: 'pillar', min: v(24.5, 0, 19.5), max: v(25.5, 5, 20.5), material: 'limestone_column' },

  // Отдельно стоящая арка к внутреннему двору: две опоры (перемычку рисует проп `arch_inner` — карта 2.5D).
  {
    id: 'arch_pier_w',
    kind: 'wall',
    min: v(12.5, 0, 17.5),
    max: v(13.5, 4.5, 18.5),
    material: 'limestone_blocks',
    tags: ['arch', 'ivy'],
  },
  {
    id: 'arch_pier_e',
    kind: 'wall',
    min: v(18.5, 0, 17.5),
    max: v(19.5, 4.5, 18.5),
    material: 'limestone_blocks',
    tags: ['arch'],
  },

  // Щебень обвала галереи (трудная местность, +0,5 м) и обвал стены в юго-восточном углу.
  {
    id: 'rubble_gallery',
    kind: 'rubble',
    min: v(8.5, 0, 25.5),
    max: v(12.5, 0.5, 27.5),
    material: 'limestone_rubble',
    tags: ['difficult'],
  },
  {
    id: 'rubble_se',
    kind: 'rubble',
    min: v(26, 0, 4),
    max: v(29, 0.5, 6.5),
    material: 'limestone_rubble',
    tags: ['difficult'],
  },
  // Рухнувший блок кладки (1 м): на него не взойти, за ним — укрытие.
  {
    id: 'fallen_block',
    kind: 'block',
    min: v(20, 0, 23),
    max: v(21.5, 1, 24),
    material: 'limestone_blocks',
    tags: ['fallen'],
  },
];

/** Бочка 0,5 м (одна клетка): локальный бокс относительно `pos`; `pos` — центр клетки. */
const BARREL_BOX = { min: v(-0.25, 0, -0.25), max: v(0.25, 1, 0.25) };
/** Ящик 1 × 1 м: `pos` — угол четырёх клеток. */
const CRATE_BOX = { min: v(-0.5, 0, -0.5), max: v(0.5, 0.9, 0.5) };

const props: MapProp[] = [
  // Ворота, через которые входит отряд (открыты — не мешают ходьбе и обзору).
  {
    id: 'gate_south',
    kind: 'gate',
    pos: v(16, 0, 3.25),
    rotY: FACE_NORTH,
    blocks: { min: v(-1.5, 0, -0.25), max: v(1.5, 3.5, 0.25) },
    interact: ['open'],
    state: { open: true },
  },
  // Перемычка внутренней арки над проходом x 13,5–18,5 (только визуал).
  { id: 'arch_inner', kind: 'arch', pos: v(16, 0, 18), rotY: FACE_NORTH },

  // Три бочки с маслом у вражеских позиций: у обоих бандитов и на галерее рядом с разведчиком.
  {
    id: 'barrel_oil_w',
    kind: 'barrel_oil',
    pos: v(11.25, 0, 22.25),
    rotY: 0,
    blocks: BARREL_BOX,
    hazardOnBreak: 'fire',
  },
  {
    id: 'barrel_oil_e',
    kind: 'barrel_oil',
    pos: v(22.75, 0, 22.25),
    rotY: 0,
    blocks: BARREL_BOX,
    hazardOnBreak: 'fire',
  },
  {
    id: 'barrel_oil_gallery',
    kind: 'barrel_oil',
    pos: v(18.25, GALLERY_HEIGHT, 30.25),
    rotY: 0,
    blocks: BARREL_BOX,
    hazardOnBreak: 'fire',
  },

  // Четыре факела: у ворот изнутри и на северной стене над галереей.
  { id: 'torch_gate_w', kind: 'torch', pos: v(14, 2.2, 3.6), rotY: FACE_NORTH, interact: ['use'] },
  { id: 'torch_gate_e', kind: 'torch', pos: v(18, 2.2, 3.6), rotY: FACE_NORTH, interact: ['use'] },
  { id: 'torch_gallery_w', kind: 'torch', pos: v(8, 5, 31.4), rotY: FACE_SOUTH, interact: ['use'] },
  { id: 'torch_gallery_e', kind: 'torch', pos: v(24, 5, 31.4), rotY: FACE_SOUTH, interact: ['use'] },

  // Запертый сундук с печатью испытания (Ловкость рук Сл 13 с воровскими инструментами или ключ Корвина).
  {
    id: 'chest_trial',
    kind: 'chest',
    pos: v(16, 0, 26.5),
    rotY: FACE_SOUTH,
    blocks: { min: v(-0.5, 0, -0.5), max: v(0.5, 0.7, 0.5) },
    interact: ['open', 'pickLock', 'loot'],
    state: { locked: true, open: false },
    lockDc: 13,
    lootTable: 'trialChest',
  },
  // Приставная лестница на восточный край галереи (см. `climbLinks`).
  { id: 'ladder_e', kind: 'ladder', pos: v(28.25, 0, 27.4), rotY: FACE_SOUTH, interact: ['climb'] },

  // Ящики: лагерь бандитов у арки и укрытие у ворот.
  { id: 'crate_camp', kind: 'crate', pos: v(21.5, 0, 19.5), rotY: 0, blocks: CRATE_BOX },
  { id: 'crate_gate', kind: 'crate', pos: v(11.5, 0, 6), rotY: FACE_EAST, blocks: CRATE_BOX },

  // Декор без влияния на правила.
  { id: 'banner_gallery', kind: 'banner', pos: v(16, 5.5, 31.45), rotY: FACE_SOUTH },
  { id: 'debris_gallery', kind: 'debris', pos: v(13, 0, 26.75), rotY: FACE_EAST },
  { id: 'debris_se', kind: 'debris', pos: v(25.5, 0, 5.25), rotY: FACE_SOUTH },
];

const spawns: MapSpawn[] = [
  // Отряд у ворот снаружи (пролог с экзаменатором), строй «ромбом» лицом к воротам.
  { id: 'kairen', entityTemplate: 'kairen', pos: v(16.25, 0, 2.25), facing: FACE_NORTH, faction: 'party' },
  { id: 'ilvera', entityTemplate: 'ilvera', pos: v(15.25, 0, 1.25), facing: FACE_NORTH, faction: 'party' },
  { id: 'tamir', entityTemplate: 'tamir', pos: v(17.25, 0, 1.25), facing: FACE_NORTH, faction: 'party' },
  { id: 'pim', entityTemplate: 'pim', pos: v(16.25, 0, 0.75), facing: FACE_NORTH, faction: 'party' },
  // Экзаменатор за воротами, лицом к отряду.
  { id: 'horven', entityTemplate: 'horvenDol', pos: v(13.25, 0, 1.75), facing: FACE_EAST, faction: 'neutral' },
  // «Отчисленные» у арки: главарь в проходе, бандиты по флангам, волк у ноги главаря.
  { id: 'corvin', entityTemplate: 'corvinGast', pos: v(16.25, 0, 20.25), facing: FACE_SOUTH, faction: 'hostile' },
  { id: 'bandit1', entityTemplate: 'bandit', pos: v(10.75, 0, 20.25), facing: FACE_SOUTH, faction: 'hostile' },
  { id: 'bandit2', entityTemplate: 'bandit', pos: v(21.75, 0, 20.75), facing: FACE_SOUTH, faction: 'hostile' },
  { id: 'wolf', entityTemplate: 'wolf', pos: v(17.75, 0, 20.75), facing: FACE_SOUTH, faction: 'hostile' },
  // Разведчица на галерее за парапетом.
  {
    id: 'lissa',
    entityTemplate: 'lissaMagpie',
    pos: v(16.25, GALLERY_HEIGHT, 28.75),
    facing: FACE_SOUTH,
    faction: 'hostile',
  },
  // Скелеты под плитами оссуария (появляются из засады).
  {
    id: 'skeleton1',
    entityTemplate: 'skeleton',
    pos: v(14.75, 0, 23.75),
    facing: FACE_SOUTH,
    faction: 'hostile',
    hidden: true,
  },
  {
    id: 'skeleton2',
    entityTemplate: 'skeleton',
    pos: v(17.75, 0, 23.75),
    facing: FACE_SOUTH,
    faction: 'hostile',
    hidden: true,
  },
];

export const trialCourtyard: MapDef = {
  id: 'trialCourtyard',
  name: 'content.campaign-stage0.map.trialCourtyard.name',
  size: { w: 32, d: 32 },
  cell: 0.5,
  brushes,
  props,
  spawns,
  zones: [
    // Перед аркой: кто из отряда войдёт — главарь выходит навстречу (диалог `deserter_leader`).
    {
      id: 'leaderConfrontation',
      kind: 'trigger',
      poly: [
        { x: 9, z: 13 },
        { x: 23, z: 13 },
        { x: 23, z: 16.5 },
        { x: 9, z: 16.5 },
      ],
    },
    // Обратно за ворота к экзаменатору.
    {
      id: 'gateExit',
      kind: 'exit',
      poly: [
        { x: 10, z: 0 },
        { x: 22, z: 0 },
        { x: 22, z: 0.5 },
        { x: 10, z: 0.5 },
      ],
    },
    {
      id: 'camera',
      kind: 'cameraBounds',
      poly: [
        { x: 0, z: 0 },
        { x: 32, z: 0 },
        { x: 32, z: 32 },
        { x: 0, z: 32 },
      ],
    },
  ],
  // Предзакатный вечер: тёплое низкое солнце с запада-юго-запада (~12° над горизонтом), длинные тени на восток.
  // `sunDir` — единичный вектор от сцены к солнцу.
  lighting: { timeOfDay: 'dusk', sunDir: v(-0.85, 0.21, -0.48), fog: 0.015, mood: 'warm-low-sun' },
  climbLinks: [
    // Приставная лестница: двор ↔ галерея (в обе стороны, лазание ×2).
    { from: v(28.25, 0, 26.75), to: v(28.25, GALLERY_HEIGHT, 28.25), kind: 'ladder' },
    // Спрыгнуть с обвала галереи на щебень (только вниз).
    { from: v(10.25, GALLERY_HEIGHT, 28.25), to: v(10.25, 0.5, 26.75), kind: 'jump' },
  ],
};
