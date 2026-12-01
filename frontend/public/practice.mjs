export const goalZones = ['Top left', 'Top centre', 'Top right', 'Low left', 'Low centre', 'Low right'];

export function startPractice() {
  return { kick: 0, player: 0, computer: 0, last: '' };
}

export function playPracticeKick(state, zone, opponentZone = Math.floor(Math.random() * goalZones.length)) {
  if (state.kick >= 10 || !Number.isInteger(zone) || !goalZones[zone]) return state;
  const playerShoots = state.kick % 2 === 0;
  const goal = zone !== opponentZone;
  return {
    kick: state.kick + 1,
    player: state.player + Number(playerShoots && goal),
    computer: state.computer + Number(!playerShoots && goal),
    last: playerShoots ? (goal ? 'You scored' : 'Computer saved') : (goal ? 'Computer scored' : 'You saved'),
  };
}
