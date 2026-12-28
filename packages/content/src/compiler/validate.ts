/**
 * Проверка бандла: форма (zod по `RECORD_SCHEMAS`) и смысл — ссылки, зависимости паков, кости, локализация,
 * диалоги, карты, сценарий, существа, домашние правила и юридический линтер. Ничего не бросает.
 */
import {
  type ActionDef,
  abilityMod,
  averageDice,
  type ClassDef,
  type CompiledMap,
  type ContentBundle,
  type CreatureTemplate,
  canLand,
  compileMap,
  DEFAULT_HOUSE_RULES,
  type DialogueDef,
  type DialogueNode,
  type HouseRuleDef,
  type HouseRules,
  type ItemDef,
  type MapDef,
  type PackId,
  parseDice,
  type ScaleTable,
  type ScenarioDef,
  SKILL_ABILITY,
  type Skill,
  signatureSpellOptions,
  type ValueExpr,
  type Vec3,
} from '@luprodo/rules';
import { PACK_DEPS } from '../packs';
import { CONDITION_NAMES, RECORD_SCHEMAS, SECTIONS, type Section, SKILLS } from '../schemas';
import {
  type BundleMeta,
  bundleMeta,
  type ContentError,
  contentPath,
  Diagnostics,
  type Locale,
  sectionOf,
} from './diagnostics';
import { lintLicenses, lintTrademarks } from './lint';
import { type Collected, collect, type Ref, type RefKind } from './resolve';

export interface ValidationResult {
  errors: ContentError[];
  warnings: ContentError[];
}

/** Предел цепочки `extends`: действие → база → база базы. */
export const MAX_EXTENDS_DEPTH = 2;

const RICH_KINDS: Readonly<Record<string, Section | 'rule'>> = {
  action: 'actions',
  status: 'statuses',
  feature: 'features',
  itemDef: 'items',
  resource: 'resources',
  reaction: 'reactions',
  rule: 'rule',
};
const RICH_REF = /\[\[([a-zA-Z]+):([^|\]]+)(?:\|[^\]]*)?\]\]/g;
const PLACEHOLDER = /\{([a-zA-Z0-9_]+)\}/g;
const LOC_PREFIXES = ['ui.', 'rules.', 'content.', 'story.'];

interface Ctx {
  b: ContentBundle;
  d: Diagnostics;
  meta: BundleMeta | undefined;
  locales: Locale[];
  /** Записи, прошедшие zod. */
  valid: Map<Section, Map<string, Record<string, unknown>>>;
  usedLoc: Set<string>;
  weaponKinds: Map<string, PackId | undefined>;
  mapProps: Map<string, PackId | undefined>;
}

const SKILL_SET: ReadonlySet<string> = new Set(SKILLS);
const CONDITION_SET: ReadonlySet<string> = new Set(CONDITION_NAMES);

function recPack(rec: Record<string, unknown>): PackId | undefined {
  return rec.pack as PackId | undefined;
}

/** Пак, отвечающий за поле записи: правка пака или сама запись. */
function fieldOwner(
  ctx: Ctx,
  section: Section,
  id: string,
  rec: Record<string, unknown>,
  field: string,
): PackId | undefined {
  const top = field.split('.')[0] ?? field;
  return ctx.meta?.fieldOwners.get(`${section}/${id}/${top}`) ?? recPack(rec);
}

/** Существует ли цель ссылки; пак цели — для проверки зависимостей. */
function target(ctx: Ctx, kind: RefKind, id: string): { ok: boolean; pack?: PackId | undefined } {
  const { b } = ctx;
  switch (kind) {
    case 'condition': {
      const s = b.statuses[id];
      return { ok: CONDITION_SET.has(id) && s !== undefined, pack: s?.pack };
    }
    case 'statusOrCondition': {
      const s = b.statuses[id];
      return { ok: s !== undefined, pack: s?.pack };
    }
    case 'spell': {
      const r = b.actions[id] ?? b.reactions[id];
      return { ok: r !== undefined, pack: r?.pack };
    }
    case 'weaponKind':
      return { ok: ctx.weaponKinds.has(id), pack: ctx.weaponKinds.get(id) };
    case 'skill':
      return { ok: SKILL_SET.has(id) };
    case 'mapProp':
      return { ok: ctx.mapProps.has(id), pack: ctx.mapProps.get(id) };
    default: {
      const r = sectionOf(b, kind)[id];
      return { ok: r !== undefined, pack: r ? recPack(r) : undefined };
    }
  }
}

function checkRef(ctx: Ctx, section: Section, id: string, rec: Record<string, unknown>, ref: Ref): void {
  const owner = fieldOwner(ctx, section, id, rec, ref.field);
  const path = contentPath(owner, section, id, ref.field);
  const t = target(ctx, ref.kind, ref.id);
  if (!t.ok) {
    // Вид объекта карты без `PropDef` — только предупреждение: объект декоративный, без имени в подсказке.
    if (section === 'maps' && ref.kind === 'props')
      ctx.d.warn('propDefMissing', path, `нет PropDef для вида "${ref.id}"`);
    else ctx.d.error('unresolvedRef', path, `ссылка на несуществующую запись ${ref.kind}/${ref.id}`);
    return;
  }
  if (owner && t.pack && !PACK_DEPS[owner].includes(t.pack)) {
    ctx.d.error('packDependency', path, `пак ${owner} не может ссылаться на ${ref.kind}/${ref.id} из пака ${t.pack}`);
  }
}

function checkDice(ctx: Ctx, section: Section, id: string, rec: Record<string, unknown>, col: Collected): void {
  for (const { expr, field } of col.dice) {
    try {
      parseDice(expr);
    } catch {
      ctx.d.error('dice', contentPath(recPack(rec), section, id, field), `некорректная формула костей "${expr}"`);
    }
  }
}

function checkLocKeys(ctx: Ctx, section: Section, id: string, rec: Record<string, unknown>, col: Collected): void {
  for (const { key, field } of col.locKeys) {
    ctx.usedLoc.add(key);
    const owner = fieldOwner(ctx, section, id, rec, field);
    const path = contentPath(owner, section, id, field);
    for (const l of ctx.locales) {
      if (!(key in ctx.b.loc[l])) ctx.d.error('missingLoc', `${path}@${l}`, `нет строки ${l} для ключа ${key}`);
    }
    const locPack = ctx.meta?.locOwners.get(key);
    if (owner && locPack && !PACK_DEPS[owner].includes(locPack)) {
      ctx.d.error('packDependency', path, `ключ ${key} принадлежит паку ${locPack}`);
    }
  }
}

/**
 * `{ ft }`, оставшийся после сборки: компилятор переводит футы в метры, поэтому такой узел — признак бандла,
 * собранного в обход `compileBundle` или испорченного после сборки (схема принимает обе формы расстояния).
 */
function checkUnconvertedDistances(ctx: Ctx, section: Section, id: string, rec: Record<string, unknown>): void {
  const walk = (v: unknown, field: string): void => {
    if (Array.isArray(v)) {
      v.forEach((x, i) => {
        walk(x, field ? `${field}.${i}` : String(i));
      });
      return;
    }
    if (v === null || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    const keys = Object.keys(o);
    if (keys.length === 1 && keys[0] === 'ft' && typeof o.ft === 'number') {
      ctx.d.error(
        'unconvertedDistance',
        contentPath(recPack(rec), section, id, field),
        `расстояние ${o.ft} фт не переведено в метры`,
      );
      return;
    }
    for (const k of keys) walk(o[k], field ? `${field}.${k}` : k);
  };
  walk(rec, '');
}

// ─── Разделы ────────────────────────────────────────────────────────────────

function checkActions(ctx: Ctx): void {
  const extendsOf = ctx.meta?.extendsOf ?? new Map<string, string>();
  const depth = (id: string, seen: Set<string>): number => {
    const base = extendsOf.get(id);
    if (base === undefined || seen.has(base)) return 0;
    seen.add(base);
    return 1 + depth(base, seen);
  };
  for (const [id, rec] of ctx.valid.get('actions') ?? []) {
    const a = rec as unknown as ActionDef;
    const path = (f?: string) => contentPath(a.pack, 'actions', id, f);
    const dp = depth(id, new Set([id]));
    if (dp > MAX_EXTENDS_DEPTH)
      ctx.d.error('extendsDepth', path('extends'), `цепочка extends глубиной ${dp} > ${MAX_EXTENDS_DEPTH}`);
    const o = a.outcomes;
    const r = a.resolution;
    if (r.kind === 'attack' && !o.onHit && !o.onCrit && !o.onMiss && !o.always) {
      ctx.d.warn('actionOutcomes', path('outcomes'), 'атака без исходов onHit/onMiss');
    }
    if (r.kind === 'save' && !o.onSaveFail && !o.onSaveSuccess && !(a.variants ?? []).length) {
      ctx.d.warn('actionOutcomes', path('outcomes'), 'спасбросок без исходов onSaveFail/onSaveSuccess');
    }
    if (r.kind === 'abilityCheck' && r.skill !== undefined && SKILL_ABILITY[r.skill as Skill] !== r.ability) {
      ctx.d.error('skillAbility', path('resolution.skill'), `навык ${r.skill} не от характеристики ${r.ability}`);
    }
    if (a.targeting.type === 'area' && a.targeting.maxPoints && a.targeting.origin !== 'point')
      ctx.d.error('areaPoints', path('targeting.maxPoints'), 'несколько центров требуют origin: point');
    if (a.spell) {
      if (!a.tags.includes('spell')) ctx.d.warn('spellTags', path('tags'), 'заклинание без тега spell');
      if ((a.spell.level === 0) !== a.tags.includes('cantrip')) {
        ctx.d.warn('spellTags', path('tags'), 'тег cantrip должен совпадать с кругом 0');
      }
      const slot =
        a.costs?.some((c) => c.res === 'spellSlot') ||
        a.variants?.some((v) => v.patch.costs?.some((c) => c.res === 'spellSlot'));
      if (a.spell.level > 0 && !slot && !(a.limits && 'per' in a.limits && a.limits.per === 'longRest'))
        ctx.d.warn('spellCost', path('costs'), 'заклинание круга 1+ без ячейки');
      if (a.spell.level === 0 && slot) ctx.d.error('spellCost', path('costs'), 'заговор тратит ячейку');
      if (a.spell.concentration && a.spell.duration === 'instant') {
        ctx.d.warn('spellDuration', path('spell.duration'), 'концентрация при мгновенной длительности');
      }
    }
    const ids = new Set<string>();
    for (const v of a.variants ?? []) {
      if (ids.has(v.id)) ctx.d.error('duplicateId', path(`variants.${v.id}`), `повтор варианта ${v.id}`);
      ids.add(v.id);
    }
  }
}

function checkScaleTables(ctx: Ctx): void {
  for (const [id, rec] of ctx.valid.get('scaleTables') ?? []) {
    const t = rec as unknown as ScaleTable;
    t.points.forEach((p, i) => {
      const prev = t.points[i - 1];
      if (prev && p.at <= prev.at) {
        ctx.d.error(
          'tableOrder',
          contentPath(recPack(rec), 'scaleTables', id, `points.${i}.at`),
          'ступени не по возрастанию',
        );
      }
    });
  }
}

function checkConditionCycles(ctx: Ctx): void {
  const defs = ctx.b.conditionDefs;
  const refsOf = (v: unknown, out: string[]): string[] => {
    if (Array.isArray(v)) for (const x of v) refsOf(x, out);
    else if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      if (typeof o.ref === 'string') out.push(o.ref);
      for (const x of Object.values(o)) refsOf(x, out);
    }
    return out;
  };
  const visit = (id: string, stack: string[]): void => {
    if (stack.includes(id)) {
      ctx.d.error(
        'conditionCycle',
        contentPath((defs[id] as { pack?: string } | undefined)?.pack, 'conditionDefs', id),
        `цикл: ${[...stack, id].join(' → ')}`,
      );
      return;
    }
    for (const r of refsOf(defs[id]?.cond, [])) if (defs[r]) visit(r, [...stack, id]);
  };
  for (const id of Object.keys(defs)) visit(id, []);
}

/** Списки проверяются по месту использования: выбор черт — фичи, заклинаний — действия и реакции и т.д. */
function checkListUsage(ctx: Ctx): void {
  const usage = new Map<string, { kind: RefKind; from: string }>();
  const use = (list: string, kind: RefKind, from: string) => {
    if (!usage.has(list)) usage.set(list, { kind, from });
  };
  for (const section of ['classes', 'subclasses'] as const) {
    for (const [id, rec] of ctx.valid.get(section) ?? []) {
      const levels = (rec as unknown as ClassDef).levels;
      const where = `${section}/${id}`;
      if (section === 'classes') use((rec as unknown as ClassDef).proficiencies.skills.from, 'skill', where);
      for (const lv of levels) {
        for (const c of lv.choices ?? []) {
          if (c.c === 'feature') use(c.from, 'features', where);
          else if (c.c === 'spells' || c.c === 'mysticArcanum' || c.c === 'spellMastery' || c.c === 'signatureSpells')
            use(c.from ?? 'wizardSpells', 'spell', where);
          else if (c.c === 'skills' || c.c === 'expertise') use(c.from, 'skill', where);
        }
      }
    }
  }
  for (const [id, rec] of ctx.valid.get('backgrounds') ?? []) {
    for (const l of (rec.equipment as { packages: string[] }).packages) use(l, 'items', `backgrounds/${id}`);
  }
  for (const [id, rec] of ctx.valid.get('maps') ?? []) {
    for (const p of (rec as unknown as MapDef).props) if (p.lootTable) use(p.lootTable, 'items', `maps/${id}`);
  }
  for (const [listId, { kind, from }] of usage) {
    const list = ctx.b.lists[listId];
    if (!list) continue;
    const listPack = (list as { pack?: PackId }).pack;
    list.items.forEach((item, i) => {
      const t = target(ctx, kind, item);
      const path = contentPath(listPack, 'lists', listId, `items.${i}`);
      if (!t.ok)
        ctx.d.error('unresolvedRef', path, `элемент "${item}" не найден как ${kind} (список используется в ${from})`);
      else if (listPack && t.pack && !PACK_DEPS[listPack].includes(t.pack)) {
        const owner = ctx.meta?.fieldOwners.get(`lists/${listId}/items`);
        if (!owner || !PACK_DEPS[owner].includes(t.pack)) {
          ctx.d.error('packDependency', path, `список пака ${listPack} ссылается на ${item} из пака ${t.pack}`);
        }
      }
    });
  }
}

function armorAc(item: ItemDef | undefined, dex: number): number | undefined {
  const a = item?.armor;
  if (!a) return undefined;
  const cap = a.maxDex ?? (a.category === 'light' ? Number.POSITIVE_INFINITY : a.category === 'medium' ? 2 : 0);
  return a.base + Math.min(abilityMod(dex), cap);
}

function checkCreatures(ctx: Ctx): void {
  const { b } = ctx;
  for (const [id, rec] of ctx.valid.get('creatures') ?? []) {
    const c = rec as unknown as CreatureTemplate;
    const path = (f: string) => contentPath(c.pack, 'creatures', id, f);
    for (const [slot, itemId] of Object.entries(c.equipment ?? {})) {
      const item = itemId ? b.items[itemId] : undefined;
      if (item && !(item.slots ?? []).includes(slot as never)) {
        ctx.d.error('equipSlot', path(`equipment.${slot}`), `${itemId} не надевается в слот ${slot}`);
      }
    }
    for (const [i, k] of (c.classes ?? []).entries()) {
      const sub = k.subclassId ? b.subclasses[k.subclassId] : undefined;
      if (sub && sub.classId !== k.classId) {
        ctx.d.error('subclassClass', path(`classes.${i}.subclassId`), `подкласс ${k.subclassId} — не для ${k.classId}`);
      }
    }
    const eligible = c.signatureSpells && signatureSpellOptions(b, c.spellbook ?? []);
    c.signatureSpells?.forEach((id, i) => {
      if (!eligible?.includes(id) || !c.classes?.some((cl) => cl.classId === 'wizard' && cl.level === 20))
        ctx.d.error('spellChoice', path(`signatureSpells.${i}`), `Not a third-level spell in the spellbook: ${id}`);
    });
    c.epicBoonIds?.forEach((id, i) => {
      if (b.features[id]?.category !== 'epicBoon' || (c.classes ?? []).reduce((n, k) => n + k.level, 0) < 19)
        ctx.d.error('featChoice', path(`epicBoonIds.${i}`), `Invalid Epic Boon: ${id}`);
    });
    for (const field of ['mysticArcanum', 'spellMastery'] as const) {
      for (const [circle, id] of Object.entries(c[field] ?? {})) {
        const action = b.actions[id];
        if (
          action &&
          (action.spell?.level !== Number(circle) || (field === 'spellMastery' && action.economy !== 'action'))
        )
          ctx.d.error('spellChoice', path(`${field}.${circle}`), `недопустимое заклинание ${id} для круга ${circle}`);
      }
    }
    // КД стат-блока совпадает с доспехом, Ловкостью и щитом.
    const bodyAc = armorAc(c.equipment?.body ? b.items[c.equipment.body] : undefined, c.abilities.dex);
    const shieldBonus = c.equipment?.offHand ? (b.items[c.equipment.offHand]?.shield?.bonus ?? 0) : 0;
    if (c.ac && bodyAc !== undefined && bodyAc + shieldBonus !== c.ac.value) {
      ctx.d.error(
        'acMismatch',
        path('ac.value'),
        `КД ${c.ac.value}, а доспех с Ловкостью и щитом даёт ${bodyAc + shieldBonus}`,
      );
    }
    if (c.hp.dice) {
      try {
        const avg = Math.floor(averageDice(c.hp.dice));
        if (avg !== c.hp.max)
          ctx.d.warn('hpDice', path('hp.max'), `хиты ${c.hp.max}, средние по ${c.hp.dice} — ${avg}`);
      } catch {
        // Некорректную формулу отмечает проверка костей.
      }
    }
    if (c.kind === 'character' && c.classes?.length) {
      const con = abilityMod(c.abilities.con);
      let expected = 0;
      let first = true;
      for (const k of c.classes) {
        const die = b.classes[k.classId]?.hitDie;
        if (!die) continue;
        for (let lv = 1; lv <= k.level; lv++) {
          expected += (first ? die : die / 2 + 1) + con;
          first = false;
        }
      }
      if (expected > 0 && expected !== c.hp.max) {
        ctx.d.warn('hpFormula', path('hp.max'), `хиты ${c.hp.max}, по костям хитов и Телосложению — ${expected}`);
      }
    }
    const kinds = new Set(['simple', 'martial', ...ctx.weaponKinds.keys()]);
    c.proficiencies.weapons.forEach((w, i) => {
      if (!kinds.has(w))
        ctx.d.warn('unknownProficiency', path(`proficiencies.weapons.${i}`), `неизвестное владение ${w}`);
    });
    c.proficiencies.armor.forEach((a, i) => {
      if (!['light', 'medium', 'heavy', 'shield'].includes(a)) {
        ctx.d.warn('unknownProficiency', path(`proficiencies.armor.${i}`), `неизвестное владение ${a}`);
      }
    });
  }
}

function dialogueEdges(n: DialogueNode): string[] {
  switch (n.kind) {
    case 'line':
    case 'effect':
      return [n.next];
    case 'choice':
      return n.options.map((o) => o.next);
    case 'check':
      return [n.onSuccess, n.onFail];
    case 'end':
      return [];
  }
}

function checkDialogues(ctx: Ctx): void {
  for (const [id, rec] of ctx.valid.get('dialogues') ?? []) {
    const dlg = rec as unknown as DialogueDef;
    const path = (f: string) => contentPath(dlg.pack, 'dialogues', id, f);
    if (!dlg.nodes[dlg.start]) ctx.d.error('dialogueEdge', path('start'), `нет узла ${dlg.start}`);
    for (const [nid, n] of Object.entries(dlg.nodes)) {
      for (const next of dialogueEdges(n)) {
        if (!dlg.nodes[next])
          ctx.d.error('dialogueEdge', path(`nodes.${nid}`), `переход в несуществующий узел ${next}`);
      }
      if (n.kind === 'check' && n.skill !== undefined && SKILL_ABILITY[n.skill as Skill] !== n.ability) {
        ctx.d.error('skillAbility', path(`nodes.${nid}.skill`), `навык ${n.skill} не от характеристики ${n.ability}`);
      }
    }
    const seen = new Set<string>();
    const queue = [dlg.start];
    while (queue.length) {
      const cur = queue.pop() as string;
      if (seen.has(cur)) continue;
      seen.add(cur);
      const n = dlg.nodes[cur];
      if (n) queue.push(...dialogueEdges(n));
    }
    for (const nid of Object.keys(dlg.nodes)) {
      if (!seen.has(nid)) ctx.d.warn('dialogueUnreachable', path(`nodes.${nid}`), 'узел недостижим из start');
    }
  }
}

/** Environment packets have no caster, equipment, slot or personal resources. */
function environmentalAmount(v: ValueExpr): boolean {
  if (typeof v === 'number' || 'dice' in v) return true;
  if ('mul' in v) return environmentalAmount(v.mul[0]);
  if ('half' in v) return environmentalAmount(v.half);
  if ('sum' in v) return v.sum.every(environmentalAmount);
  if ('max' in v) return v.max.every(environmentalAmount);
  if ('min' in v) return v.min.every(environmentalAmount);
  return false;
}

function fieldAction(a: ActionDef): boolean {
  const t = a.targeting;
  const fail = a.outcomes.onSaveFail;
  return (
    a.economy === 'free' &&
    !a.spell &&
    !a.tags.includes('spell') &&
    !a.costs?.length &&
    !a.requires &&
    !a.variants?.length &&
    !a.limits &&
    t.type === 'area' &&
    t.shape === 'sphere' &&
    t.origin === 'point' &&
    !t.filter &&
    a.resolution.kind === 'save' &&
    typeof a.resolution.dc === 'number' &&
    a.resolution.dc > 0 &&
    Object.entries(a.outcomes).every(
      ([k, v]) => k === 'onSaveFail' || (k === 'onSaveSuccess' && v === 'half') || !v?.length,
    ) &&
    !!fail?.length &&
    fail.every(
      (e) =>
        e.e === 'damage' &&
        (!e.to || e.to === 'target' || e.to === 'defender') &&
        e.type !== 'weapon' &&
        environmentalAmount(e.amount),
    )
  );
}

function checkField(ctx: Ctx, compiled: CompiledMap, rec: Record<string, unknown>): void {
  const map = compiled.def;
  const f = map.field;
  if (!f) return;
  const error = (key: string, msg: string) =>
    ctx.d.error('invalidField', contentPath(recPack(rec), 'maps', map.id, `field.${key}`), msg);
  const unique = (key: string, ids: string[]) => {
    if (new Set(ids).size !== ids.length) error(key, 'повтор идентификатора');
  };
  const point = (key: string, at: Vec3) => {
    if (!canLand(compiled, at, 0)) error(key, 'точка вне проходимой поверхности');
  };
  const action = (key: string, id: string) => {
    checkRef(ctx, 'maps', map.id, rec, { kind: 'actions', id, field: `field.${key}` });
    if (!ctx.valid.get('actions')?.has(id) || !fieldAction(ctx.b.actions[id] as ActionDef))
      error(key, 'нужна свободная сферическая область с фиксированной Сл и уроном без заклинателя');
  };
  unique('allowed', f.allowed);
  if (!f.allowed.includes(f.weather)) error('weather', 'погода не входит в allowed');
  unique(
    'patches',
    f.patches.map((p) => p.id),
  );
  unique(
    'anchors',
    f.anchors.map((a) => a.id),
  );
  unique(
    'devices',
    f.devices.map((d) => d.prop),
  );
  const anchors = new Set(f.anchors.map((a) => a.id));
  for (const p of f.patches) {
    if (
      !(p.x0 >= 0 && p.x0 < p.x1 && p.x1 <= map.size.w && p.z0 >= 0 && p.z0 < p.z1 && p.z1 <= map.size.d) ||
      ![p.x0, p.x1, p.z0, p.z1].every((n) => Number.isInteger(n / map.cell))
    )
      error(`patches.${p.id}`, 'нужен непустой прямоугольник по сетке внутри карты');
    if (p.disabledBy && !f.devices.some((d) => d.kind === 'drain' && d.prop === p.disabledBy))
      error(`patches.${p.id}.disabledBy`, 'нет шлюза');
  }
  for (const a of f.anchors) point(`anchors.${a.id}.at`, a.at);
  for (const d of f.devices) {
    const path = `devices.${d.prop}`;
    if (!map.props.some((p) => p.id === d.prop && p.interact?.includes('use'))) error(path, 'нет объекта с use');
    if (d.kind === 'drain' && !f.patches.some((p) => p.id === d.patch && (!p.disabledBy || p.disabledBy === d.prop)))
      error(path, 'нет подходящего пятна');
    if (d.kind === 'relay') point(`${path}.exit`, d.exit);
    if (d.kind === 'quench' && !anchors.has(d.anchor)) error(path, 'нет узла');
  }
  if (f.allowed.includes('storm') && (!f.stormAction || !anchors.size))
    error('stormAction', 'у грозы должны быть действие и узел');
  if (f.stormAction) action('stormAction', f.stormAction);
  if (!f.lair) return;
  checkRef(ctx, 'maps', map.id, rec, {
    kind: 'creatures',
    id: f.lair.ownerTemplate,
    field: 'field.lair.ownerTemplate',
  });
  unique(
    'lair.patterns',
    f.lair.patterns.map((p) => p.id),
  );
  for (const p of f.lair.patterns) {
    const path = `lair.patterns.${p.id}`;
    action(`${path}.action`, p.action);
    unique(`${path}.anchors`, p.anchors);
    if (!p.anchors.every((a) => anchors.has(a))) error(`${path}.anchors`, 'нет узла');
  }
}

function checkMaps(ctx: Ctx): void {
  for (const [id, rec] of ctx.valid.get('maps') ?? []) {
    const map = rec as unknown as MapDef;
    const path = (f: string) => contentPath(recPack(rec), 'maps', id, f);
    try {
      checkField(ctx, compileMap(map), rec);
    } catch (e) {
      ctx.d.error('mapCompile', path(''), `compileMap: ${e instanceof Error ? e.message : String(e)}`);
    }
    for (const [label, list] of [
      ['props', map.props],
      ['spawns', map.spawns],
      ['zones', map.zones],
      ['brushes', map.brushes],
    ] as const) {
      const ids = new Set<string>();
      for (const x of list) {
        if (ids.has(x.id)) ctx.d.error('duplicateId', path(`${label}.${x.id}`), `повтор id ${x.id}`);
        ids.add(x.id);
      }
    }
  }
}

function storyNodes(d: DialogueDef | undefined): [string, DialogueNode][] {
  return d ? Object.entries(d.nodes) : [];
}

function checkScenarios(ctx: Ctx): void {
  const { b } = ctx;
  for (const [id, rec] of ctx.valid.get('scenarios') ?? []) {
    const sc = rec as unknown as ScenarioDef;
    const path = (f: string) => contentPath(recPack(rec), 'scenarios', id, f);
    const map = b.maps[sc.mapId];
    if (!map) continue;
    const spawns = new Map(map.spawns.map((s) => [s.id, s]));
    const used = new Set<string>();
    const npcSpawns = new Set(sc.npcs.map((n) => n.spawnId));
    const placements = [
      ...sc.party.map((p, i) => ({ ...p, faction: 'party' as const, field: `party.${i}` })),
      ...sc.npcs.map((n, i) => ({ ...n, field: `npcs.${i}` })),
    ];
    for (const p of placements) {
      const s = spawns.get(p.spawnId);
      if (used.has(p.spawnId))
        ctx.d.error('duplicateSpawn', path(`${p.field}.spawnId`), `спаун ${p.spawnId} занят дважды`);
      used.add(p.spawnId);
      if (!s) {
        ctx.d.error('unresolvedRef', path(`${p.field}.spawnId`), `на карте ${sc.mapId} нет спауна ${p.spawnId}`);
        continue;
      }
      if (s.entityTemplate !== p.templateId) {
        ctx.d.error('spawnMismatch', path(`${p.field}.templateId`), `спаун ${p.spawnId} — шаблон ${s.entityTemplate}`);
      }
      if (s.faction !== p.faction) {
        ctx.d.error(
          'spawnMismatch',
          path(`${p.field}`),
          `фракция спауна ${p.spawnId} — ${s.faction}, в сценарии — ${p.faction}`,
        );
      }
    }
    for (const s of map.spawns) {
      if (!used.has(s.id)) ctx.d.warn('spawnUncovered', path('npcs'), `спаун карты ${s.id} не размещён сценарием`);
    }
    for (const [eid, enc] of Object.entries(sc.encounters)) {
      if (
        enc.afterVictory &&
        (!sc.dialogues.includes(enc.afterVictory.dialogue) || !Object.hasOwn(b.dialogues, enc.afterVictory.dialogue))
      )
        ctx.d.error('unresolvedRef', path(`encounters.${eid}.afterVictory.dialogue`), 'нет разрешённого диалога');
      if (enc.field && ctx.valid.get('maps')?.has(sc.mapId)) {
        const { owner, weather } = enc.field;
        if (!map.field || (weather && !map.field.allowed.includes(weather)))
          ctx.d.error('invalidField', path(`encounters.${eid}.field`), 'карта не поддерживает поле или погоду');
        if (owner !== undefined) {
          const spawn = spawns.get(owner);
          if (
            !map.field?.lair ||
            !enc.spawnIds.includes(owner) ||
            spawn?.faction !== 'hostile' ||
            spawn.entityTemplate !== map.field.lair.ownerTemplate
          )
            ctx.d.error(
              'spawnMismatch',
              path(`encounters.${eid}.field.owner`),
              'нужен вражеский участник с шаблоном хозяина',
            );
        }
      }
      enc.spawnIds.forEach((s, i) => {
        if (!npcSpawns.has(s))
          ctx.d.error('unresolvedRef', path(`encounters.${eid}.spawnIds.${i}`), `нет NPC на спауне ${s}`);
      });
      enc.ambushSpawnIds?.forEach((s, i) => {
        const f = path(`encounters.${eid}.ambushSpawnIds.${i}`);
        if (!npcSpawns.has(s)) ctx.d.error('unresolvedRef', f, `нет NPC на спауне ${s}`);
        else if (!spawns.get(s)?.hidden) ctx.d.warn('ambushVisible', f, `засада ${s} не скрыта на карте`);
      });
    }
    if (sc.startDialogue && !sc.dialogues.includes(sc.startDialogue)) {
      ctx.d.error('unresolvedRef', path('startDialogue'), `${sc.startDialogue} нет в dialogues сценария`);
    }
    const zones = new Map(map.zones.map((z) => [z.id, z]));
    sc.zoneTriggers?.forEach((zt, i) => {
      const z = zones.get(zt.zone);
      if (!z) ctx.d.error('unresolvedRef', path(`zoneTriggers.${i}.zone`), `на карте нет зоны ${zt.zone}`);
      else if (z.kind !== 'trigger')
        ctx.d.error('zoneKind', path(`zoneTriggers.${i}.zone`), `зона ${zt.zone} — не trigger`);
      if (!sc.dialogues.includes(zt.dialogue)) {
        ctx.d.error('unresolvedRef', path(`zoneTriggers.${i}.dialogue`), `${zt.dialogue} нет в dialogues сценария`);
      }
    });
    // Сюжетные эффекты диалогов сценария ссылаются на его стычки и спауны; говорящие — спауны или рассказчик.
    for (const did of sc.dialogues) {
      for (const [nid, n] of storyNodes(b.dialogues[did])) {
        const dpath = contentPath(b.dialogues[did]?.pack, 'dialogues', did, `nodes.${nid}`);
        if ((n.kind === 'line' || n.kind === 'choice') && n.speaker !== undefined) {
          if (n.speaker !== 'narrator' && !spawns.has(n.speaker)) {
            ctx.d.error('dialogueSpeaker', dpath, `говорящий ${n.speaker} — не спаун карты ${sc.mapId}`);
          }
        }
        if (n.kind !== 'effect' && n.kind !== 'end') continue;
        for (const e of n.effects ?? []) {
          if (e.e === 'startCombat' && !sc.encounters[e.encounter]) {
            ctx.d.error('unresolvedRef', dpath, `в сценарии ${id} нет стычки ${e.encounter}`);
          }
          if (e.e === 'removeEntity' && !spawns.has(e.entity)) {
            ctx.d.error('unresolvedRef', dpath, `на карте ${sc.mapId} нет спауна ${e.entity}`);
          }
        }
      }
    }
  }
}

function checkHouseRules(ctx: Ctx): void {
  const defs = ctx.b.houseRules ?? {};
  for (const [id, rec] of ctx.valid.get('houseRules') ?? []) {
    const h = rec as unknown as HouseRuleDef;
    if (h.default !== DEFAULT_HOUSE_RULES[h.id]) {
      ctx.d.error(
        'houseRuleDefault',
        contentPath(h.pack, 'houseRules', id, 'default'),
        `по умолчанию ${h.default}, а DEFAULT_HOUSE_RULES.${h.id} = ${DEFAULT_HOUSE_RULES[h.id]}`,
      );
    }
  }
  if (ctx.meta?.packs.includes('homerules-bg3style')) {
    for (const flag of Object.keys(DEFAULT_HOUSE_RULES) as (keyof HouseRules)[]) {
      if (!defs[flag]) ctx.d.warn('houseRuleMissing', `homerules-bg3style/houseRules/${flag}`, 'нет описания флага');
    }
  }
}

// ─── Локализация ────────────────────────────────────────────────────────────

function locPath(ctx: Ctx, locale: Locale, key: string): string {
  return `${ctx.meta?.locOwners.get(key) ?? 'base'}/loc.${locale}/${key}`;
}

function checkLocTables(ctx: Ctx): void {
  const { b, locales } = ctx;
  for (const l of locales) {
    for (const [key, text] of Object.entries(b.loc[l])) {
      const path = locPath(ctx, l, key);
      if (!LOC_PREFIXES.some((p) => key.startsWith(p)))
        ctx.d.error('locKeyFormat', path, 'ключ вне ui.* | rules.* | content.* | story.*');
      if (typeof text !== 'string' || text.trim() === '') {
        ctx.d.error('locEmpty', path, 'пустая строка');
        continue;
      }
      if ((text.match(/\[\[/g) ?? []).length !== (text.match(/\]\]/g) ?? []).length) {
        ctx.d.error('locRichText', path, 'несбалансированные [[ ]]');
      }
      for (const m of text.matchAll(RICH_REF)) {
        const [, kind = '', refId = ''] = m;
        const section = RICH_KINDS[kind];
        if (!section) ctx.d.error('locRichText', path, `неизвестный вид ссылки ${kind}`);
        else if (section === 'rule') {
          if (!(`rules.glossary.${refId}.name` in b.loc[l]))
            ctx.d.error('locRichText', path, `нет статьи глоссария ${refId}`);
        } else if (!sectionOf(b, section)[refId])
          ctx.d.error('locRichText', path, `ссылка на несуществующую запись ${kind}:${refId}`);
      }
    }
  }
  if (locales.length === 2) {
    const [ru, en] = [b.loc.ru, b.loc.en];
    for (const key of Object.keys(ru)) {
      if (!(key in en)) {
        ctx.d.error('locMismatch', locPath(ctx, 'en', key), 'ключ есть в ru, но нет в en');
        continue;
      }
      const params = (s: string) => [...new Set([...s.matchAll(PLACEHOLDER)].map((m) => m[1]))].sort().join(',');
      if (params(ru[key] ?? '') !== params(en[key] ?? '')) {
        ctx.d.error(
          'locParams',
          locPath(ctx, 'en', key),
          `параметры ru {${params(ru[key] ?? '')}} ≠ en {${params(en[key] ?? '')}}`,
        );
      }
    }
    for (const key of Object.keys(en))
      if (!(key in ru)) ctx.d.error('locMismatch', locPath(ctx, 'ru', key), 'ключ есть в en, но нет в ru');
  }
  const loaded = new Set(locales.flatMap((l) => Object.keys(b.loc[l])));
  for (const key of loaded) {
    const path = locPath(ctx, locales[0] ?? 'ru', key);
    if (key.startsWith('content.') && !ctx.usedLoc.has(key) && !ctx.meta?.replaced.has(key))
      ctx.d.warn('locUnused', path, 'ключ не используется записями');
    // Пак задаёт ключи только в своём пространстве `content.<pack>.*`.
    const owner = ctx.meta?.locOwners.get(key);
    if (owner && key.startsWith('content.') && !key.startsWith(`content.${owner}.`)) {
      ctx.d.warn('locNaming', path, `ключ пака ${owner} вне пространства content.${owner}.*`);
    }
    if (!owner && (key.startsWith('content.') || key.startsWith('story.'))) {
      ctx.d.warn('locNaming', path, 'общие строки (src/loc) — только ui.* и rules.*');
    }
  }
}

/** Проверка бандла: ошибки делают контент непригодным, предупреждения — к сведению. */
export function validateBundle(b: ContentBundle): ValidationResult {
  const meta = bundleMeta(b);
  const d = new Diagnostics();
  if (meta) d.list.push(...meta.load);
  const locales: Locale[] = meta?.locale ? [meta.locale] : ['ru', 'en'];

  const weaponKinds = new Map<string, PackId | undefined>();
  for (const item of Object.values(b.items))
    if (item.weapon && !weaponKinds.has(item.weapon.kind)) weaponKinds.set(item.weapon.kind, item.pack);
  const mapProps = new Map<string, PackId | undefined>();
  for (const map of Object.values(b.maps))
    for (const p of map.props) mapProps.set(p.id, (map as { pack?: PackId }).pack);

  const ctx: Ctx = { b, d, meta, locales, valid: new Map(), usedLoc: new Set(), weaponKinds, mapProps };

  for (const section of SECTIONS) {
    const valid = new Map<string, Record<string, unknown>>();
    ctx.valid.set(section, valid);
    for (const [key, rec] of Object.entries(sectionOf(b, section))) {
      const pack = recPack(rec);
      if (rec.id !== key)
        d.error('idMismatch', contentPath(pack, section, key, 'id'), `ключ ${key} ≠ id ${String(rec.id)}`);
      if (typeof rec.source !== 'string' || rec.source === '' || typeof rec.license !== 'string') {
        d.error('provenance', contentPath(pack, section, key), 'у записи нет source или license');
      }
      const parsed = RECORD_SCHEMAS[section].safeParse(rec);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          d.error('schema', contentPath(pack, section, key, issue.path.join('.')), issue.message);
        }
        continue;
      }
      valid.set(key, rec);
    }
  }

  for (const [section, records] of ctx.valid) {
    for (const [id, rec] of records) {
      const col = collect(section, rec);
      for (const ref of col.refs) checkRef(ctx, section, id, rec, ref);
      checkDice(ctx, section, id, rec, col);
      checkLocKeys(ctx, section, id, rec, col);
      checkUnconvertedDistances(ctx, section, id, rec);
    }
  }

  checkActions(ctx);
  checkScaleTables(ctx);
  checkConditionCycles(ctx);
  checkListUsage(ctx);
  checkCreatures(ctx);
  checkDialogues(ctx);
  checkMaps(ctx);
  checkScenarios(ctx);
  checkHouseRules(ctx);
  checkLocTables(ctx);
  lintTrademarks(b, d, meta?.locOwners ?? new Map());
  lintLicenses(b, d);

  return {
    errors: d.list.filter((e) => e.severity === 'error'),
    warnings: d.list.filter((e) => e.severity === 'warning'),
  };
}
