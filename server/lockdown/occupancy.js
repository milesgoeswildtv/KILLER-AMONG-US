import { canAct, standing } from './health.js';

export function hasRoomCapacity(state, player, room, board, config, visible = () => true) {
  const { maximum, casinoExempt, includeDowned } = config.roomCapacity;
  if (!room || (casinoExempt && room === 'casino') || (canAct(player) && board.roomAt(player.position) === room)) return true;
  return state.players.filter(other => other !== player && (includeDowned ? canAct(other) : standing(other)) &&
    board.roomAt(other.position) === room && visible(other)).length < maximum;
}
