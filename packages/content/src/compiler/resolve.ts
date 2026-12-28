/**
 * Обход записей: ссылки на другие записи, строки костей и ключи локализации — с путём поля внутри записи.
 * Работает только с записями, прошедшими zod (форма гарантирована).
 */
import type {
  ActionDef,
  ActionOutcomes,
  BackgroundDef,
  ClassDef,
  ClassLevel,
  Condition,
  ConditionDef,
  CreatureTemplate,
  DialogueDef,
  Effect,
  FeatureDef,
  HazardDef,
  HouseRuleDef,
  ItemDef,
  MapDef,
  Modifier,
  PropDef,
  ReactionDef,
  ResourceDef,
  ScaleTable,
  ScenarioDef,
  SpeciesDef,
  StatusDef,
  SubclassDef,
  Targeting,
  Trigger,
  ValueExpr,
} from '@luprodo/rules';
import type { Section } from '../schemas';

/** Куда ведёт ссылка: раздел бандла или особая цель. */
export type RefKind =
  | Section
  /** Имя состояния (`ConditionName`) — статус с этим id. */
  | 'condition'
  /** Статус или состояние (`conditionImmunity`). */
  | 'statusOrCondition'
  /** Заклинание в списке: действие или реакция (Shield). */
  | 'spell'
  /** Вид оружия (`WeaponInfo.kind`). */
  | 'weaponKind'
  /** Навык 2024. */
  | 'skill'
  /** Экземпляр объекта карты (`MapProp.id`) — ключи. */
  | 'mapProp';

export interface Ref {
  kind: RefKind;
  id: string;
  field: string;
}

export interface Collected {
  refs: Ref[];
  dice: { expr: string; field: string }[];
  locKeys: { key: string; field: string }[];
}

/** Встроенные ресурсы хода — без записи `ResourceDef` (`CombatState.turn`): реакция и действие (Action Surge). */
export const BUILTIN_RESOURCES: ReadonlySet<string> = new Set(['reaction', 'action', 'attack', 'bonusAction']);

const BUILTIN_WEAPONS = new Set(['main', 'off', 'unarmed', 'rangedSudden']);

class Collector implements Collected {
  refs: Ref[] = [];
  dice: { expr: string; field: string }[] = [];
  locKeys: { key: string; field: string }[] = [];

  ref(kind: RefKind, id: string, field: string): void {
    if (kind === 'resources' && BUILTIN_RESOURCES.has(id)) return;
    this.refs.push({ kind, id, field });
  }

  loc(key: string | undefined, field: string): void {
    if (key !== undefined) this.locKeys.push({ key, field });
  }

  value(v: ValueExpr | undefined, f: string): void {
    if (v === undefined || typeof v === 'number') return;
    if ('dice' in v) this.dice.push({ expr: v.dice, field: f });
    else if ('table' in v) {
      this.ref('scaleTables', v.table, `${f}.table`);
      if (typeof v.by === 'object' && 'classLevel' in v.by) this.ref('classes', v.by.classLevel, `${f}.by.classLevel`);
    } else if ('level' in v) {
      if (typeof v.level === 'object') this.ref('classes', v.level.class, `${f}.level.class`);
    } else if ('resourceDie' in v) this.ref('resources', v.resourceDie, `${f}.resourceDie`);
    else if ('sum' in v)
      v.sum.forEach((x, i) => {
        this.value(x, `${f}.sum.${i}`);
      });
    else if ('max' in v)
      v.max.forEach((x, i) => {
        this.value(x, `${f}.max.${i}`);
      });
    else if ('min' in v)
      v.min.forEach((x, i) => {
        this.value(x, `${f}.min.${i}`);
      });
    else if ('mul' in v) this.value(v.mul[0], `${f}.mul.0`);
    else if ('half' in v) this.value(v.half, `${f}.half`);
  }

  cond(c: Condition | undefined, f: string): void {
    if (c === undefined) return;
    if ('all' in c)
      c.all.forEach((x, i) => {
        this.cond(x, `${f}.all.${i}`);
      });
    else if ('any' in c)
      c.any.forEach((x, i) => {
        this.cond(x, `${f}.any.${i}`);
      });
    else if ('not' in c) this.cond(c.not, `${f}.not`);
    else if ('ref' in c) this.ref('conditionDefs', c.ref, `${f}.ref`);
    else
      switch (c.p) {
        case 'hasStatus':
          if (typeof c.status === 'string') this.ref('statuses', c.status, `${f}.status`);
          break;
        case 'hasCondition':
          this.ref('condition', c.condition, `${f}.condition`);
          break;
        case 'hasFeature':
          this.ref('features', c.feature, `${f}.feature`);
          break;
        case 'hp':
          if (typeof c.value === 'number' || !('percent' in c.value)) this.value(c.value, `${f}.value`);
          break;
        case 'wielding':
          c.weapon?.kinds?.forEach((k, i) => {
            this.ref('weaponKind', k, `${f}.weapon.kinds.${i}`);
          });
          break;
        case 'action':
          // The source of a save can be an action or a reaction (e.g. Moonlight Blaze).
          if (c.id !== undefined) this.ref('spell', c.id, `${f}.id`);
          break;
        case 'resource':
          this.ref('resources', c.res, `${f}.res`);
          break;
        case 'inHazard':
          if (typeof c.hazard === 'string') this.ref('hazards', c.hazard, `${f}.hazard`);
          break;
        default:
          break;
      }
  }

  effects(list: readonly Effect[] | undefined, f: string): void {
    list?.forEach((e, i) => {
      this.effect(e, `${f}.${i}`);
    });
  }

  effect(e: Effect, f: string): void {
    switch (e.e) {
      case 'damage':
      case 'heal':
      case 'revive':
      case 'tempHp':
      case 'extraTurns':
        this.value(e.amount, `${f}.amount`);
        break;
      case 'applyStatus':
        this.ref('statuses', e.status, `${f}.status`);
        break;
      case 'removeStatus':
        if (typeof e.status === 'string') this.ref('statuses', e.status, `${f}.status`);
        break;
      case 'save':
        this.effects(e.onFail, `${f}.onFail`);
        this.effects(e.onSuccess, `${f}.onSuccess`);
        break;
      case 'move':
        this.effects(e.onMove, `${f}.onMove`);
        break;
      case 'modifyWindow':
        this.value(e.amount, `${f}.amount`);
        break;
      case 'adjustRoll':
        this.value(e.add, `${f}.add`);
        break;
      case 'attack':
        if (!BUILTIN_WEAPONS.has(e.with)) this.ref('actions', e.with, `${f}.with`);
        this.value(e.extraDamage, `${f}.extraDamage`);
        break;
      case 'useAction':
        this.ref('actions', e.action, `${f}.action`);
        break;
      case 'resource':
        this.ref('resources', e.res, `${f}.res`);
        this.value(e.delta, `${f}.delta`);
        break;
      case 'hazard':
        if (e.op === 'create') this.ref('hazards', e.hazard, `${f}.hazard`);
        break;
      case 'summon':
        this.ref('creatures', e.creature, `${f}.creature`);
        this.value(e.count, `${f}.count`);
        break;
      case 'grantAction':
        this.ref('actions', e.action, `${f}.action`);
        break;
      case 'if':
        this.cond(e.cond, `${f}.cond`);
        this.effects(e.then, `${f}.then`);
        this.effects(e.else, `${f}.else`);
        break;
      case 'chance':
        this.effects(e.then, `${f}.then`);
        break;
      default:
        break;
    }
  }

  modifiers(list: readonly Modifier[] | undefined, f: string): void {
    list?.forEach((m, i) => {
      this.modifier(m, `${f}.${i}`);
    });
  }

  modifier(m: Modifier, f: string): void {
    this.cond(m.when, `${f}.when`);
    switch (m.m) {
      case 'rollBonus':
      case 'damageBonus':
        this.value(m.value, `${f}.value`);
        break;
      case 'ac':
        this.value(m.add, `${f}.add`);
        break;
      case 'hpMax':
        this.value(m.add, `${f}.add`);
        break;
      case 'resourceMax':
        this.ref('resources', m.res, `${f}.res`);
        this.value(m.add, `${f}.add`);
        break;
      case 'conditionImmunity':
        m.conditions.forEach((c, i) => {
          if (typeof c === 'string') this.ref('statusOrCondition', c, `${f}.conditions.${i}`);
        });
        break;
      case 'grant':
        m.actions?.forEach((a, i) => {
          this.ref('actions', a, `${f}.actions.${i}`);
        });
        m.reactions?.forEach((r, i) => {
          this.ref('reactions', r, `${f}.reactions.${i}`);
        });
        m.features?.forEach((x, i) => {
          this.ref('features', x, `${f}.features.${i}`);
        });
        break;
      default:
        break;
    }
  }

  triggers(list: readonly Trigger[] | undefined, f: string): void {
    list?.forEach((t, i) => {
      const p = `${f}.${i}`;
      this.cond(t.if, `${p}.if`);
      this.effects(t.do, `${p}.do`);
      t.cost?.forEach((c, j) => {
        this.ref('resources', c.res, `${p}.cost.${j}.res`);
      });
    });
  }

  targeting(t: Targeting | undefined, f: string): void {
    if (!t) return;
    if (t.type === 'creature') {
      this.value(t.count, `${f}.count`);
      this.cond(t.filter, `${f}.filter`);
    } else if (t.type === 'area') this.cond(t.filter, `${f}.filter`);
  }

  outcomes(o: Partial<ActionOutcomes> | undefined, f: string): void {
    if (!o) return;
    for (const [k, list] of Object.entries(o)) if (Array.isArray(list)) this.effects(list as Effect[], `${f}.${k}`);
  }

  action(a: Partial<ActionDef>, f: string): void {
    const p = (s: string) => (f ? `${f}.${s}` : s);
    if (f === '') {
      this.loc(a.name, 'name');
      this.loc(a.description, 'description');
    }
    a.costs?.forEach((c, i) => {
      this.ref('resources', c.res, p(`costs.${i}.res`));
    });
    this.cond(a.requires, p('requires'));
    this.targeting(a.targeting, p('targeting'));
    this.outcomes(a.outcomes, p('outcomes'));
    if (a.spell?.cantripScaling?.damageDice)
      this.dice.push({ expr: a.spell.cantripScaling.damageDice, field: p('spell.cantripScaling') });
    const dd = a.spell?.upcast?.perSlotAbove.damageDice;
    if (typeof dd === 'string') this.dice.push({ expr: dd, field: p('spell.upcast.perSlotAbove.damageDice') });
    a.variants?.forEach((v, i) => {
      this.loc(v.name, `variants.${i}.name`);
      this.action(v.patch, `variants.${i}.patch`);
    });
  }

  classLevels(levels: readonly ClassLevel[], f: string): void {
    levels.forEach((lv, i) => {
      const p = `${f}.${i}`;
      lv.grants?.forEach((g, j) => {
        const q = `${p}.grants.${j}`;
        if ('feature' in g) this.ref('features', g.feature, `${q}.feature`);
        else if ('resource' in g) {
          this.ref('resources', g.resource, `${q}.resource`);
          this.value(g.max, `${q}.max`);
        } else if ('action' in g) this.ref('actions', g.action, `${q}.action`);
        else this.modifier(g.modifier, `${q}.modifier`);
      });
      lv.choices?.forEach((c, j) => {
        const q = `${p}.choices.${j}`;
        if (c.c === 'weaponMastery') {
          this.value(c.count, `${q}.count`);
          c.kinds.kinds?.forEach((k, n) => {
            this.ref('weaponKind', k, `${q}.kinds.kinds.${n}`);
          });
        } else if ('from' in c && c.from !== undefined) this.ref('lists', c.from, `${q}.from`);
      });
    });
  }
}

/** Ссылки, кости и ключи локализации записи раздела `section`. */
export function collect(section: Section, rec: unknown): Collected {
  const c = new Collector();
  switch (section) {
    case 'actions': {
      const a = rec as ActionDef;
      if (a.extends !== undefined) c.ref('actions', a.extends, 'extends');
      c.action(a, '');
      break;
    }
    case 'statuses': {
      const s = rec as StatusDef;
      c.loc(s.name, 'name');
      c.loc(s.description, 'description');
      s.implies?.forEach((x, i) => {
        c.ref('condition', x, `implies.${i}`);
      });
      c.modifiers(s.modifiers, 'modifiers');
      c.triggers(s.triggers, 'triggers');
      s.endsOn?.forEach((e, i) => {
        if ('event' in e) c.cond(e.if, `endsOn.${i}.if`);
        else c.effects(e.onFail, `endsOn.${i}.onFail`);
      });
      c.effects(s.levels?.onMax, 'levels.onMax');
      s.auras?.forEach((a, i) => {
        c.cond(a.when, `auras.${i}.when`);
        c.modifiers(a.modifiers, `auras.${i}.modifiers`);
        for (const phase of ['onEnter', 'onTurnStart', 'onTurnEnd'] as const)
          c.effects(a[phase], `auras.${i}.${phase}`);
      });
      break;
    }
    case 'features': {
      const x = rec as FeatureDef;
      c.loc(x.name, 'name');
      c.loc(x.description, 'description');
      c.modifiers(x.modifiers, 'modifiers');
      c.triggers(x.triggers, 'triggers');
      x.grants?.actions?.forEach((a, i) => {
        c.ref('actions', a, `grants.actions.${i}`);
      });
      x.grants?.reactions?.forEach((r, i) => {
        c.ref('reactions', r, `grants.reactions.${i}`);
      });
      x.grants?.resources?.forEach((r, i) => {
        c.ref('resources', r.res, `grants.resources.${i}.res`);
        c.value(r.max, `grants.resources.${i}.max`);
      });
      break;
    }
    case 'reactions': {
      const r = rec as ReactionDef;
      c.loc(r.name, 'name');
      c.loc(r.description, 'description');
      c.cond(r.if, 'if');
      r.cost.forEach((x, i) => {
        c.ref('resources', x.res, `cost.${i}.res`);
      });
      c.effects(r.do, 'do');
      break;
    }
    case 'resources': {
      const r = rec as ResourceDef;
      c.loc(r.name, 'name');
      c.loc(r.description, 'description');
      c.value(r.max, 'max');
      if (typeof r.die === 'string') c.dice.push({ expr: r.die, field: 'die' });
      else if (r.die) c.ref('scaleTables', r.die.table, 'die.table');
      if (typeof r.recharge === 'object' && 'roll' in r.recharge)
        c.dice.push({ expr: r.recharge.roll, field: 'recharge.roll' });
      break;
    }
    case 'classes': {
      const x = rec as ClassDef;
      c.loc(x.name, 'name');
      c.loc(x.description, 'description');
      c.ref('lists', x.proficiencies.skills.from, 'proficiencies.skills.from');
      c.classLevels(x.levels, 'levels');
      c.cond(x.multiclass?.requires, 'multiclass.requires');
      break;
    }
    case 'subclasses': {
      const x = rec as SubclassDef;
      c.loc(x.name, 'name');
      c.loc(x.description, 'description');
      c.ref('classes', x.classId, 'classId');
      c.classLevels(x.levels, 'levels');
      break;
    }
    case 'backgrounds': {
      const x = rec as BackgroundDef;
      c.loc(x.name, 'name');
      c.ref('features', x.originFeat, 'originFeat');
      x.skills.forEach((s, i) => {
        c.ref('skill', s, `skills.${i}`);
      });
      x.equipment.packages.forEach((l, i) => {
        c.ref('lists', l, `equipment.packages.${i}`);
      });
      break;
    }
    case 'species': {
      const x = rec as SpeciesDef;
      c.loc(x.name, 'name');
      x.traits.forEach((t, i) => {
        c.ref('features', t, `traits.${i}`);
      });
      if (x.lineage) c.ref('lists', x.lineage.from, 'lineage.from');
      break;
    }
    case 'items': {
      const x = rec as ItemDef;
      c.loc(x.name, 'name');
      c.loc(x.description, 'description');
      if (x.weapon) {
        c.dice.push({ expr: x.weapon.damage, field: 'weapon.damage' });
        if (x.weapon.versatile) c.dice.push({ expr: x.weapon.versatile, field: 'weapon.versatile' });
      }
      c.modifiers(x.modifiers, 'modifiers');
      if (x.use) {
        c.ref('actions', x.use.action, 'use.action');
        x.use.altActions?.forEach((a, i) => {
          c.ref('actions', a, `use.altActions.${i}`);
        });
      }
      if (x.charges?.recharge && typeof x.charges.recharge === 'object' && 'roll' in x.charges.recharge) {
        c.dice.push({ expr: x.charges.recharge.roll, field: 'charges.recharge.roll' });
      }
      x.key?.props.forEach((p, i) => {
        c.ref('mapProp', p, `key.props.${i}`);
      });
      break;
    }
    case 'creatures': {
      const x = rec as CreatureTemplate;
      c.loc(x.name, 'name');
      c.loc(x.description, 'description');
      c.loc(x.ac?.note, 'ac.note');
      x.conditionImmunities?.forEach((id, i) => {
        c.ref('statusOrCondition', id, `conditionImmunities.${i}`);
      });
      x.classes?.forEach((k, i) => {
        c.ref('classes', k.classId, `classes.${i}.classId`);
        if (k.subclassId !== undefined) c.ref('subclasses', k.subclassId, `classes.${i}.subclassId`);
      });
      if (x.species !== undefined) c.ref('species', x.species, 'species');
      if (x.background !== undefined) c.ref('backgrounds', x.background, 'background');
      x.weaponMasteries?.forEach((k, i) => {
        c.ref('weaponKind', k, `weaponMasteries.${i}`);
      });
      if (x.hp.dice) c.dice.push({ expr: x.hp.dice, field: 'hp.dice' });
      for (const s of Object.keys(x.proficiencies.skills)) c.ref('skill', s, `proficiencies.skills.${s}`);
      x.epicBoonIds?.forEach((id, i) => {
        c.ref('features', id, `epicBoonIds.${i}`);
      });
      x.signatureSpells?.forEach((id, i) => {
        c.ref('spell', id, `signatureSpells.${i}`);
      });
      x.features?.forEach((v, i) => {
        c.ref('features', v, `features.${i}`);
      });
      for (const field of ['mysticArcanum', 'spellMastery'] as const) {
        for (const [level, action] of Object.entries(x[field] ?? {})) c.ref('actions', action, `${field}.${level}`);
      }
      x.actions?.forEach((v, i) => {
        c.ref('actions', v, `actions.${i}`);
      });
      x.reactions?.forEach((v, i) => {
        c.ref('reactions', v, `reactions.${i}`);
      });
      for (const r of Object.keys(x.resources ?? {})) c.ref('resources', r, `resources.${r}`);
      for (const [slot, item] of Object.entries(x.equipment ?? {})) if (item) c.ref('items', item, `equipment.${slot}`);
      x.inventory?.forEach((v, i) => {
        c.ref('items', v, `inventory.${i}`);
      });
      break;
    }
    case 'hazards': {
      const x = rec as HazardDef;
      c.loc(x.name, 'name');
      c.loc(x.description, 'description');
      c.effects(x.onEnter, 'onEnter');
      c.effects(x.onTurnStart, 'onTurnStart');
      c.effects(x.onTurnEnd, 'onTurnEnd');
      x.ownerTurnStages?.forEach((effects, i) => {
        c.effects(effects, `ownerTurnStages.${i}`);
      });
      c.modifiers(x.modifiers, 'modifiers');
      for (const [k, v] of Object.entries(x.transforms ?? {}))
        if (typeof v === 'string') c.ref('hazards', v, `transforms.${k}`);
      break;
    }
    case 'scaleTables': {
      const x = rec as ScaleTable;
      x.points.forEach((p, i) => {
        if (typeof p.value === 'string') c.dice.push({ expr: p.value, field: `points.${i}.value` });
      });
      break;
    }
    case 'conditionDefs':
      c.cond((rec as ConditionDef).cond, 'cond');
      break;
    case 'dialogues': {
      const x = rec as DialogueDef;
      if (x.requiresPartyItem) c.ref('items', x.requiresPartyItem, 'requiresPartyItem');
      for (const [id, n] of Object.entries(x.nodes)) {
        const f = `nodes.${id}`;
        if (n.kind === 'line') c.loc(n.text, `${f}.text`);
        else if (n.kind === 'choice') {
          c.loc(n.text, `${f}.text`);
          n.options.forEach((o, i) => {
            c.loc(o.text, `${f}.options.${i}.text`);
            c.cond(o.if, `${f}.options.${i}.if`);
          });
        } else if (n.kind === 'check') {
          if (n.skill !== undefined) c.ref('skill', n.skill, `${f}.skill`);
        } else if (n.kind === 'effect' || n.kind === 'end') {
          n.effects?.forEach((e, i) => {
            if (e.e === 'giveItem') c.ref('items', e.item, `${f}.effects.${i}.item`);
          });
        }
      }
      break;
    }
    case 'maps': {
      const x = rec as MapDef;
      c.loc(x.name, 'name');
      x.props.forEach((p, i) => {
        c.ref('props', p.kind, `props.${i}.kind`);
        if (p.hazardOnBreak !== undefined) c.ref('hazards', p.hazardOnBreak, `props.${i}.hazardOnBreak`);
        if (p.lootTable !== undefined) c.ref('lists', p.lootTable, `props.${i}.lootTable`);
        p.state?.lootIds?.forEach((l, j) => {
          c.ref('items', l, `props.${i}.state.lootIds.${j}`);
        });
      });
      x.spawns.forEach((s, i) => {
        c.ref('creatures', s.entityTemplate, `spawns.${i}.entityTemplate`);
      });
      break;
    }
    case 'scenarios': {
      const x = rec as ScenarioDef;
      c.ref('maps', x.mapId, 'mapId');
      x.party.forEach((p, i) => {
        c.ref('creatures', p.templateId, `party.${i}.templateId`);
      });
      x.npcs.forEach((p, i) => {
        c.ref('creatures', p.templateId, `npcs.${i}.templateId`);
      });
      x.dialogues.forEach((d, i) => {
        c.ref('dialogues', d, `dialogues.${i}`);
      });
      if (x.startDialogue !== undefined) c.ref('dialogues', x.startDialogue, 'startDialogue');
      x.zoneTriggers?.forEach((z, i) => {
        c.ref('dialogues', z.dialogue, `zoneTriggers.${i}.dialogue`);
      });
      break;
    }
    case 'houseRules': {
      const x = rec as HouseRuleDef;
      c.loc(x.name, 'name');
      c.loc(x.description, 'description');
      x.swaps?.forEach((s, i) => {
        c.ref('actions', s.replace, `swaps.${i}.replace`);
        c.ref('actions', s.with, `swaps.${i}.with`);
      });
      break;
    }
    case 'props': {
      const x = rec as PropDef;
      c.loc(x.name, 'name');
      c.loc(x.description, 'description');
      if (x.breakable?.burst !== undefined) c.ref('actions', x.breakable.burst, 'breakable.burst');
      break;
    }
    case 'lists':
      break;
  }
  return c;
}
