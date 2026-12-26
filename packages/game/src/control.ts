import type { Command, Creature, GameState, PlayerId } from '@luprodo/rules';

/** Match sides are permanent; input permissions below follow current control instead. */
export function matchSide(c: Creature) {
  const original = c.statuses.find((s) => typeof s.params?.origFaction === 'string')?.params;
  return {
    faction: original?.origFaction ?? c.faction,
    controller: original?.origController ?? c.controller,
  };
}

export function controllable(c: Creature | undefined, player?: PlayerId, state?: GameState): boolean {
  if (!c || c.controller === 'ai') return false;
  if (player === undefined || c.controller === player) return true;
  const owner = c.summon?.ownerId ? state?.entities[c.summon.ownerId] : undefined;
  return !!owner && owner.controller !== 'ai' && owner.controller === player;
}

/** Combat commands are owned by the turn actor, except for interrupting reactions. */
export function ownsCommand(state: GameState, cmd: Command, player: PlayerId): boolean {
  if (state.pendingReaction || cmd.t === 'reaction') {
    const prompt = state.pendingReaction;
    return (
      !!prompt &&
      cmd.t === 'reaction' &&
      prompt.id === cmd.promptId &&
      controllable(state.entities[prompt.who], player, state)
    );
  }
  if (cmd.t === 'transferItem') {
    // Loot can go to the active hero. Giving an item requires control of its owner.
    const corpse =
      typeof cmd.from === 'string' &&
      !state.party.members.includes(cmd.from) &&
      state.entities[cmd.from]?.life.state === 'dead';
    const owner = typeof cmd.from === 'string' && !corpse ? cmd.from : cmd.to;
    return (!state.combat || state.combat.turn.actorId === owner) && controllable(state.entities[owner], player, state);
  }
  if (!('actor' in cmd) || typeof cmd.actor !== 'string' || !controllable(state.entities[cmd.actor], player, state))
    return false;
  if (cmd.t === 'switchTurnActor') {
    return !!state.combat && controllable(state.entities[state.combat.turn.actorId], player, state);
  }
  return (
    cmd.t === 'setReactionPolicy' ||
    !state.combat ||
    (state.combat.turn.actorId === cmd.actor &&
      ['useAction', 'moveTo', 'endTurn', 'interact', 'equip', 'unequip'].includes(cmd.t))
  );
}
