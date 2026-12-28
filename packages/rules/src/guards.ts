/**
 * Структурная проверка `GameState` без zod (фикстуры, сохранения): верхний уровень и обязательные поля
 * каждого существа. Глубокая проверка контента — в `@luprodo/content`.
 */
import { eligible, hasField20, matchesFieldOwner, planAdvance } from './combat/fieldClock';
import { ABILITIES } from './math/abilities';
import type { ResumeRecord } from './pipeline/session';
import type { ContentBundle } from './types/content';
import { type FieldState, WEATHER_IDS } from './types/encounterField';
import type { GameState } from './types/state';
import { BOON_ENERGIES } from './world/choices';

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
  const { abilities, hp, proficiencies: prof, life, summon, spellbook } = x;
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
    x.classes.every((cl) => isObj(cl) && id(cl.classId) && natural(cl.level) && cl.level >= 1 && cl.level <= 20) &&
    x.classes.reduce((total, cl) => total + cl.level, 0) <= 20 &&
    (x.usage === undefined || (isObj(x.usage) && Object.values(x.usage).every(natural))) &&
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
    (spellbook === undefined || (isArr(spellbook) && spellbook.every(id))) &&
    (x.mysticArcanum === undefined ||
      (isObj(x.mysticArcanum) &&
        Object.entries(x.mysticArcanum).every(([circle, spell]) => oneOf(circle, ['6', '7', '8', '9']) && id(spell)) &&
        new Set(Object.values(x.mysticArcanum)).size === Object.keys(x.mysticArcanum).length)) &&
    (x.epicBoonIds === undefined ||
      (isArr(x.epicBoonIds) && x.epicBoonIds.every(id) && new Set(x.epicBoonIds).size === x.epicBoonIds.length)) &&
    (x.irresistibleAbility === undefined || oneOf(x.irresistibleAbility, ['str', 'dex'])) &&
    (x.energyResistances === undefined ||
      (isArr(x.energyResistances) &&
        x.energyResistances.length === 2 &&
        new Set(x.energyResistances).size === 2 &&
        x.energyResistances.every((t) => oneOf(t, BOON_ENERGIES)))) &&
    (x.signatureSpells === undefined ||
      (isArr(x.signatureSpells) &&
        x.signatureSpells.length === 2 &&
        x.signatureSpells.every(id) &&
        x.classes.some((cl) => cl.classId === 'wizard' && cl.level === 20) &&
        isArr(spellbook) &&
        x.signatureSpells.every((spell) => spellbook.includes(spell)) &&
        new Set(x.signatureSpells).size === 2)) &&
    (x.wishLost === undefined || typeof x.wishLost === 'boolean') &&
    (x.wishStress === undefined ||
      (isObj(x.wishStress) &&
        typeof x.wishStress.backlash === 'boolean' &&
        natural(x.wishStress.strengthDays) &&
        x.wishStress.strengthDays <= 8)) &&
    (x.divineInterventionCooldown === undefined ||
      (natural(x.divineInterventionCooldown) && x.divineInterventionCooldown <= 8)) &&
    (x.spellMastery === undefined ||
      (isObj(x.spellMastery) &&
        Object.keys(x.spellMastery).length === 2 &&
        id(x.spellMastery[1]) &&
        id(x.spellMastery[2]) &&
        x.spellMastery[1] !== x.spellMastery[2])) &&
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
    (life.deadRounds === undefined || natural(life.deadRounds)) &&
    isObj(life.deathSaves) &&
    isNum(life.deathSaves.s) &&
    isNum(life.deathSaves.f) &&
    isObj(x.reactionPolicy) &&
    isStr(x.modelKey)
  );
}

const id = (v: unknown): v is string => isStr(v) && v.length > 0;
const natural = (v: unknown): v is number => isNum(v) && Number.isSafeInteger(v) && v >= 0;
const only = (v: Obj, keys: string[]) => Object.keys(v).every((k) => keys.includes(k));

function fieldState(v: unknown, round: number): v is FieldState {
  if (
    !isObj(v) ||
    !only(v, ['weather', 'owner', 'last20', 'warnings', 'lastPattern', 'usedRound']) ||
    !natural(round) ||
    round < 1 ||
    !oneOf(v.weather, WEATHER_IDS) ||
    (v.owner !== undefined && !id(v.owner)) ||
    !natural(v.last20) ||
    v.last20 > round ||
    ((v.owner !== undefined || v.weather === 'storm' || v.weather === 'sakura') && v.last20 < round - 1) ||
    (v.lastPattern !== undefined && !id(v.lastPattern)) ||
    !isObj(v.usedRound) ||
    !Object.entries(v.usedRound).every(([key, n]) => id(key) && natural(n) && n > 0 && n <= round) ||
    !isArr(v.warnings) ||
    v.warnings.length > 4
  )
    return false;
  const ids = new Set<string>();
  for (const w of v.warnings) {
    if (
      !isObj(w) ||
      !only(w, ['id', 'kind', 'owner', 'pattern', 'action', 'anchor', 'at', 'dueRound']) ||
      !id(w.id) ||
      ids.has(w.id) ||
      !id(w.pattern) ||
      !id(w.action) ||
      !id(w.anchor) ||
      !isVec3(w.at) ||
      !natural(w.dueRound) ||
      w.dueRound < round ||
      w.dueRound > round + 1 ||
      !(w.kind === 'storm'
        ? v.weather === 'storm' && w.owner === undefined
        : w.kind === 'lair' && id(v.owner) && w.owner === v.owner)
    )
      return false;
    ids.add(w.id);
  }
  return true;
}

/** Validate the extension even for callers that parse a replay directly, without a game session. */
export function validResumeExtension(value: unknown): boolean {
  if (!isObj(value)) return true;
  const { op, snapshot, decisions, seq } = value;
  const hasField = isObj(snapshot) && isObj(snapshot.combat) && snapshot.combat.field !== undefined;
  if (!isObj(op)) return !hasField;
  const init = op.t === 'initiative' && (op.field !== undefined || op.encounterId !== undefined);
  if (!hasField && !init && op.t !== 'field20' && op.t !== 'device') return true;
  if (
    !isObj(snapshot) ||
    snapshot.pendingReaction !== undefined ||
    !isGameState(snapshot) ||
    !natural(seq) ||
    seq <= snapshot.seq ||
    !isArr(decisions) ||
    !decisions.every(
      (d) =>
        isObj(d) &&
        id(d.promptId) &&
        typeof d.accept === 'boolean' &&
        (d.option === undefined || isStr(d.option)) &&
        (d.nextPolicy === undefined || oneOf(d.nextPolicy, ['ask', 'auto', 'off'])),
    )
  )
    return false;
  if (init)
    return (
      !snapshot.combat &&
      isStrArr(op.participants) &&
      (op.surprised === undefined || isStrArr(op.surprised)) &&
      (op.encounterId === undefined || id(op.encounterId)) &&
      (op.field === undefined ||
        (isObj(op.field) &&
          only(op.field, ['weather', 'owner']) &&
          (op.field.weather === undefined || oneOf(op.field.weather, WEATHER_IDS)) &&
          (op.field.owner === undefined || id(op.field.owner))))
    );
  const b = snapshot.combat;
  if (!b?.field) return false;
  if (op.t === 'device')
    return (
      only(op, ['t', 'actor', 'prop']) &&
      id(op.prop) &&
      op.actor === b.turn.actorId &&
      eligible(snapshot, b.turn.actorId)
    );
  if (op.t !== 'field20') return oneOf(op.t, ['useAction', 'move', 'window', 'turnStart', 'turnEnd', 'storyCheck']);
  const c = op.continuation;
  if (
    !only(op, ['t', 'round', 'continuation']) ||
    !hasField20(b.field) ||
    op.round !== b.round ||
    b.field.last20 !== b.round - 1 ||
    !isObj(c) ||
    !only(c, ['round', 'phase', 'next', 'hops']) ||
    c.round !== b.round ||
    !natural(c.hops) ||
    c.hops > b.order.length ||
    !oneOf(c.next, ['low', 'wrap'])
  )
    return false;
  if (c.phase === 'beforeFirst')
    return (
      c.next === 'low' &&
      b.index === b.order.findIndex((e) => eligible(snapshot, e.entityId)) &&
      (b.order[b.index]?.initiative ?? Infinity) < 20
    );
  return (
    c.phase === 'afterHigh' &&
    (b.order[b.index]?.initiative ?? -Infinity) >= 20 &&
    planAdvance(snapshot)?.field20 === c.next
  );
}

function validFieldCatalog(s: GameState, content: ContentBundle): boolean {
  const b = s.combat;
  const f = b?.field;
  const def = content.maps[s.mapId]?.field;
  if (b?.encounterId !== undefined) {
    const sc = s.scenarioId && content.scenarios[s.scenarioId];
    if (!sc || sc.mapId !== s.mapId || !Object.hasOwn(sc.encounters, b.encounterId)) return false;
    const opts = sc.encounters[b.encounterId]?.field;
    if (opts && (!f || f.weather !== (opts.weather ?? def?.weather) || f.owner !== opts.owner)) return false;
  }
  if (!f || !b) return true;
  if (
    !def?.allowed.includes(f.weather) ||
    !Object.keys(f.usedRound).every((prop) => def.devices.some((d) => d.prop === prop))
  )
    return false;
  if (f.owner !== undefined) {
    if (!matchesFieldOwner(s, content, f.owner) || !b.order.some((e) => e.entityId === f.owner)) return false;
  }
  if (f.lastPattern !== undefined && !def.lair?.patterns.some((p) => p.id === f.lastPattern)) return false;
  return f.warnings.every((w) => {
    const at = def.anchors.find((a) => a.id === w.anchor)?.at;
    if (!at || at.x !== w.at.x || at.y !== w.at.y || at.z !== w.at.z || !Object.hasOwn(content.actions, w.action))
      return false;
    if (w.kind === 'storm') return def.stormAction === w.action;
    return def.lair?.patterns.some((p) => p.id === w.pattern && p.action === w.action && p.anchors.includes(w.anchor));
  });
}

/** After isGameState: bind replay and displayed state to the same authoritative catalog. */
export function validEncounterState(s: GameState, content: ContentBundle): boolean {
  if (!validFieldCatalog(s, content)) return false;
  const value = s.pendingReaction?.resume;
  if (!isObj(value)) return !s.combat?.field || !s.pendingReaction;
  if (!validResumeExtension(value)) return false;
  const { snapshot, op, seq } = value as unknown as ResumeRecord;
  if (!s.combat?.field && !snapshot?.combat?.field && !(op?.t === 'initiative' && (op.field || op.encounterId)))
    return true;
  if (
    !snapshot ||
    !op ||
    seq !== s.seq ||
    s.pendingReaction?.id !== `rp${seq}` ||
    snapshot.mapId !== s.mapId ||
    snapshot.scenarioId !== s.scenarioId ||
    !validFieldCatalog(snapshot, content)
  )
    return false;
  const def = content.maps[s.mapId]?.field;
  if (op.t === 'initiative') {
    if (
      op.field &&
      (!def?.allowed.includes(op.field.weather ?? def.weather) ||
        (op.field.owner !== undefined &&
          (!matchesFieldOwner(snapshot, content, op.field.owner) ||
            !op.participants.includes(op.field.owner) ||
            !eligible(snapshot, op.field.owner) ||
            snapshot.entities[op.field.owner]?.life.state !== 'alive' ||
            snapshot.entities[op.field.owner]?.controller !== 'ai' ||
            snapshot.entities[op.field.owner]?.faction !== 'hostile')))
    )
      return false;
    if (op.encounterId !== undefined) {
      const sc = s.scenarioId ? content.scenarios[s.scenarioId] : undefined;
      const enc = sc?.encounters[op.encounterId];
      if (
        !sc ||
        sc.mapId !== s.mapId ||
        !enc ||
        enc.field?.owner !== op.field?.owner ||
        enc.field?.weather !== op.field?.weather
      )
        return false;
    }
    return !s.combat;
  }
  const f = s.combat?.field,
    before = snapshot.combat?.field;
  if (
    !before ||
    !f ||
    f.weather !== before.weather ||
    f.owner !== before.owner ||
    s.combat?.round !== snapshot.combat?.round ||
    s.combat?.encounterId !== snapshot.combat?.encounterId
  )
    return false;
  if (op.t === 'field20') return f.last20 === op.round;
  if (f.last20 !== before.last20) return false;
  return (
    op.t !== 'device' ||
    !!def?.devices.some(
      (d) =>
        d.prop === op.prop && content.maps[s.mapId]?.props.some((p) => p.id === op.prop && p.interact?.includes('use')),
    )
  );
}

const MAX_RESUME_DEPTH = 64;

function biasedSnapshot(value: unknown, seen = new Set<unknown>(), depth = 0): boolean {
  if (!isObj(value)) return false;
  if (depth > MAX_RESUME_DEPTH) return true;
  if (seen.has(value)) return false;
  seen.add(value);
  if (!validResumeExtension(value)) return true;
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
    (turn.deviceUsed === undefined || typeof turn.deviceUsed === 'boolean') &&
    isObj(turn.reactionUsed) &&
    Object.values(turn.reactionUsed).every((v) => typeof v === 'boolean') &&
    isNum(turn.attacksLeft) &&
    typeof turn.spellSlotSpentThisTurn === 'boolean'
  );
}

function isCombatState(x: unknown): boolean {
  if (!isObj(x)) return false;
  const { order, turn } = x;
  const extraSlots = new Set<string>();
  const validExtraSlot = (entityId: string) => {
    if (extraSlots.has(entityId)) return false;
    extraSlots.add(entityId);
    return true;
  };
  return (
    natural(x.round) &&
    (x.encounterId === undefined || id(x.encounterId)) &&
    (x.field === undefined || fieldState(x.field, x.round)) &&
    isArr(order) &&
    order.every(
      (e) =>
        isObj(e) &&
        isStr(e.entityId) &&
        isNum(e.initiative) &&
        isNum(e.tiebreak) &&
        (e.thiefReflexesSlot === undefined ||
          (e.thiefReflexesSlot === true &&
            x.round === 1 &&
            validExtraSlot(e.entityId) &&
            order.some(
              (base) =>
                isObj(base) &&
                !base.thiefReflexesSlot &&
                base.entityId === e.entityId &&
                base.initiative === Number(e.initiative) + 10,
            ))),
    ) &&
    isNum(x.index) &&
    (x.field === undefined || (natural(x.index) && x.index < order.length)) &&
    isTurnState(turn) &&
    (x.extraTurns === undefined ||
      (isObj(x.extraTurns) &&
        isObj(turn) &&
        x.extraTurns.actorId === turn.actorId &&
        (x.extraTurns.origin === undefined || isVec3(x.extraTurns.origin)) &&
        natural(x.extraTurns.remaining))) &&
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
    x.hazards.every(
      (h) =>
        isObj(h) &&
        (h.stage === undefined || natural(h.stage)) &&
        (h.ownerShadowSight === undefined || typeof h.ownerShadowSight === 'boolean'),
    ) &&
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
