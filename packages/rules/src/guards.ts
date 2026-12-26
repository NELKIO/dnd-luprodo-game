/**
 * Структурная проверка `GameState` без zod (фикстуры, сохранения): верхний уровень и обязательные поля
 * каждого существа. Глубокая проверка контента — в `@luprodo/content`.
 */
import { ABILITIES } from './math/abilities';
import type { GameState } from './types/state';

type Obj = Record<string, unknown>;

const MODES = ['exploration', 'combat', 'dialogue', 'ended'];
const FACTIONS = ['party', 'hostile', 'neutral'];
const SIZES = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'];
const LIFE = ['alive', 'downed', 'stable', 'dead'];
const HOUSE_RULES = [
  'highGroundAdvantage',
  'bonusActionPotions',
  'shoveAsBonusAction',
  'jumpAsBonusAction',
  'helpRevivesDowned',
  'karmicDice',
  'nat20AutoSuccessChecks',
];

const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isStr = (x: unknown): x is string => typeof x === 'string';
const isArr = Array.isArray;
const isStrArr = (x: unknown): boolean => isArr(x) && x.every(isStr);
const oneOf = (x: unknown, values: readonly string[]): boolean => isStr(x) && values.includes(x);
const isVec3 = (x: unknown): boolean => isObj(x) && isNum(x.x) && isNum(x.y) && isNum(x.z);

function isCreature(x: unknown, key: string): boolean {
  if (!isObj(x) || x.id !== key) return false;
  const { abilities, hp, proficiencies: prof, life, summon } = x;
  if (
    summon !== undefined &&
    (!isObj(summon) ||
      !isStr(summon.ownerId) ||
      !isStr(summon.sourceAction) ||
      (summon.concentrationOf !== undefined && !isStr(summon.concentrationOf)) ||
      (summon.ephemeral !== undefined && typeof summon.ephemeral !== 'boolean') ||
      ['slotLevel', 'spellMod', 'proficiency', 'expiresAtRound'].some(
        (k) => summon[k] !== undefined && !isNum(summon[k]),
      ))
  )
    return false;
  return (
    isStr(x.templateId) &&
    (isStr(x.name) || (isObj(x.name) && isStr(x.name.text))) &&
    oneOf(x.faction, FACTIONS) &&
    isStr(x.controller) &&
    isVec3(x.pos) &&
    isNum(x.facing) &&
    oneOf(x.size, SIZES) &&
    isObj(abilities) &&
    ABILITIES.every((a) => isNum(abilities[a])) &&
    isArr(x.classes) &&
    x.classes.every((cl) => isObj(cl) && isStr(cl.classId) && isNum(cl.level)) &&
    isObj(hp) &&
    isNum(hp.current) &&
    isNum(hp.max) &&
    isNum(hp.temp) &&
    isObj(x.resources) &&
    isArr(x.statuses) &&
    x.statuses.every((s) => isObj(s) && isStr(s.id) && isStr(s.statusId)) &&
    isStrArr(x.features) &&
    isStrArr(x.actions) &&
    isStrArr(x.reactions) &&
    (x.resilientAbility === undefined || oneOf(x.resilientAbility, ABILITIES)) &&
    (x.telekineticAbility === undefined || oneOf(x.telekineticAbility, ['int', 'wis', 'cha'])) &&
    (x.spellbook === undefined || isStrArr(x.spellbook)) &&
    (x.mysticArcanum === undefined ||
      (isObj(x.mysticArcanum) &&
        Object.entries(x.mysticArcanum).every(([circle, id]) => oneOf(circle, ['6', '7', '8']) && isStr(id)))) &&
    (x.preparedSpells === undefined || isStrArr(x.preparedSpells)) &&
    isObj(prof) &&
    isArr(prof.saves) &&
    isObj(prof.skills) &&
    isStrArr(prof.weapons) &&
    isStrArr(prof.armor) &&
    isObj(x.equipment) &&
    isStrArr(x.inventory) &&
    isObj(life) &&
    oneOf(life.state, LIFE) &&
    isObj(life.deathSaves) &&
    isNum(life.deathSaves.s) &&
    isNum(life.deathSaves.f) &&
    isObj(x.reactionPolicy) &&
    isStr(x.modelKey)
  );
}

const MAX_RESUME_DEPTH = 64;

function biasedSnapshot(value: unknown, seen = new Set<unknown>(), depth = 0): boolean {
  if (!isObj(value)) return false;
  if (depth > MAX_RESUME_DEPTH) return true;
  if (seen.has(value)) return false;
  seen.add(value);
  const snap = value.snapshot;
  if (!isObj(snap)) return false;
  if (isObj(snap.rng) && 'bias' in snap.rng) return true;
  return isObj(snap.pendingReaction) && biasedSnapshot(snap.pendingReaction.resume, seen, depth + 1);
}

function isTurnState(turn: unknown): boolean {
  return (
    isObj(turn) &&
    isStr(turn.actorId) &&
    isNum(turn.movementLeft) &&
    isNum(turn.actionUsed) &&
    typeof turn.bonusUsed === 'boolean' &&
    isObj(turn.reactionUsed) &&
    Object.values(turn.reactionUsed).every((v) => typeof v === 'boolean') &&
    isNum(turn.attacksLeft) &&
    typeof turn.spellSlotSpentThisTurn === 'boolean'
  );
}

function isCombatState(x: unknown): boolean {
  if (!isObj(x)) return false;
  const { order, turn } = x;
  return (
    isNum(x.round) &&
    isArr(order) &&
    order.every((e) => isObj(e) && isStr(e.entityId) && isNum(e.initiative) && isNum(e.tiebreak)) &&
    isNum(x.index) &&
    isTurnState(turn) &&
    (x.groupTurns === undefined || (isObj(x.groupTurns) && Object.values(x.groupTurns).every(isTurnState))) &&
    (x.groupDone === undefined || isStrArr(x.groupDone))
  );
}

function isDialogueState(x: unknown): boolean {
  return isObj(x) && isStr(x.dialogueId) && isStr(x.nodeId) && isStr(x.actor) && (x.npc === undefined || isStr(x.npc));
}

function isPendingReaction(x: unknown): boolean {
  return (
    isObj(x) &&
    isStr(x.id) &&
    isStr(x.who) &&
    isStr(x.reaction) &&
    isStr(x.window) &&
    isObj(x.trigger) &&
    !biasedSnapshot(x.resume)
  );
}

export function isGameState(x: unknown): x is GameState {
  if (!isObj(x) || x.version !== 1) return false;
  const { rng, houseRules, entities, party } = x;
  return (
    isObj(rng) &&
    !('bias' in rng) &&
    isStr(rng.seed) &&
    isArr(rng.s) &&
    rng.s.length === 4 &&
    rng.s.every(isNum) &&
    isNum(x.seq) &&
    oneOf(x.mode, MODES) &&
    isObj(houseRules) &&
    HOUSE_RULES.every((k) => typeof houseRules[k] === 'boolean') &&
    isStr(x.mapId) &&
    isObj(x.props) &&
    Object.values(x.props).every(isObj) &&
    isArr(x.hazards) &&
    x.hazards.every(isObj) &&
    isObj(entities) &&
    Object.entries(entities).every(([key, c]) => isCreature(c, key)) &&
    isObj(party) &&
    (party.gold === undefined || isNum(party.gold)) &&
    isStrArr(party.members) &&
    isStr(party.leader) &&
    isArr(party.groups) &&
    party.groups.every(isStrArr) &&
    (x.combat === undefined || isCombatState(x.combat)) &&
    (x.dialogue === undefined || isDialogueState(x.dialogue)) &&
    (x.pendingReaction === undefined || isPendingReaction(x.pendingReaction)) &&
    isObj(x.items) &&
    Object.values(x.items).every(isObj) &&
    isObj(x.flags) &&
    isNum(x.xp)
  );
}
