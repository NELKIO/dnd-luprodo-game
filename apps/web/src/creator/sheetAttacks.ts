import { type CharacterDraft, compileDraftToUnit, relicActive, selectedRelics } from '@luprodo/game';
import {
  averageDice,
  type ContentBundle,
  compileMap,
  createInitialState,
  d20Test,
  evaluateValue,
  hasMartialArts,
  isMonkWeapon,
  martialArtsDie,
  queries,
  type ValueExpr,
} from '@luprodo/rules';
import type { SheetPreview } from './sheetSession';

export interface SheetAttack {
  id: string;
  name: string;
  bonus: number;
  dice: string;
  mod: number;
  relic?: string;
}

// A private, isolated rules context for equipped item instances and passive modifiers. Never rolls on the battle state.
const map = compileMap({
  id: 'sheet',
  name: 'sheet',
  size: { w: 2, d: 2 },
  cell: 0.5,
  brushes: [],
  props: [],
  zones: [],
  lighting: { timeOfDay: 'day', sunDir: { x: 0, y: 1, z: 0 } },
  spawns: [{ id: 'hero', entityTemplate: 'sheet', faction: 'party', pos: { x: 1, y: 0, z: 1 }, facing: 0 }],
});
export function sheetAttacks(bundle: ContentBundle, draft: CharacterDraft, preview: SheetPreview): SheetAttack[] {
  const { template, content } = compileDraftToUnit(draft, bundle);
  const state = createInitialState({
    seed: 'sheet',
    map,
    content,
    scenario: {
      id: 'sheet',
      mapId: 'sheet',
      party: [{ templateId: template.id, spawnId: 'hero', controller: 'p1' }],
      npcs: [],
      encounters: {},
      dialogues: [],
    },
  });
  const actor = state.entities.hero;
  if (!actor) return [];
  const attacks: SheetAttack[] = [];
  const relics = selectedRelics(draft.magicItems).filter((item) => relicActive(item, draft, bundle));
  const monk = hasMartialArts(state, actor, content);
  const martialDie = martialArtsDie(actor);
  for (const slot of ['mainHand', 'offHand', 'ranged', 'unarmed'] as const) {
    const itemId = slot === 'unarmed' ? undefined : actor.equipment[slot];
    const item = slot === 'unarmed' ? undefined : content.items[draft.equipment[slot] ?? ''];
    const weapon = item?.weapon;
    if (slot !== 'unarmed' && !weapon) continue;
    const kind =
      slot === 'unarmed'
        ? ('unarmed' as const)
        : slot === 'ranged'
          ? ('rangedWeapon' as const)
          : ('meleeWeapon' as const);
    const attack = { kind, ...(itemId ? { itemId } : {}) };
    const bonus = queries.attackBonus(state, 'hero', content, attack);
    const { ability } = d20Test(state, { who: 'hero', kind: 'attack', attack }, content);
    const mod = preview.mods[ability ?? 'str'];
    let dice =
      slot === 'mainHand' && !draft.equipment.offHand && weapon?.versatile ? weapon.versatile : (weapon?.damage ?? '1');
    if (monk && (slot === 'unarmed' || isMonkWeapon(weapon)) && averageDice(martialDie) > averageDice(dice))
      dice = martialDie;
    const relic = weapon && relics.find((r) => r.strike?.range === (slot === 'ranged' ? 'ranged' : 'melee'));
    const abilityDamage =
      slot === 'offHand' && !preview.features.includes('twoWeaponFighting') ? Math.min(mod, 0) : mod;
    attacks.push({
      id: slot,
      name: item?.name ?? content.actions.unarmedStrike?.name ?? 'ui.creator.actions',
      dice: relic?.strike?.dice ? `${dice}+${relic.strike.dice}` : dice,
      bonus,
      mod: abilityDamage + (relic?.strike?.bonus ?? 0),
      ...(relic ? { relic: relic.id } : {}),
    });
  }
  for (const id of preview.actions) {
    const action = content.actions[id];
    if (
      action?.resolution.kind !== 'attack' ||
      !['rangedSpell', 'meleeSpell'].includes(action.resolution.attack) ||
      preview.spellAttack === undefined
    )
      continue;
    const dice: string[] = [];
    let mod = id === 'eldritchBlast' && preview.features.includes('agonizingBlast') ? preview.mods.cha : 0;
    const collect = (amount: ValueExpr) => {
      if (typeof amount === 'object' && 'dice' in amount) dice.push(amount.dice);
      else if (typeof amount === 'object' && 'sum' in amount) amount.sum.forEach(collect);
      else mod += evaluateValue(amount, { state, content, roles: { self: 'hero' } });
    };
    for (const effect of action.outcomes.onHit ?? []) if (effect.e === 'damage') collect(effect.amount);
    const scaling = action.spell?.cantripScaling;
    if (scaling?.damageDice) for (const at of scaling.at) if (draft.level >= at) dice.push(scaling.damageDice);
    attacks.push({ id, name: action.name, bonus: preview.spellAttack, dice: dice.join('+'), mod });
  }
  return attacks;
}
