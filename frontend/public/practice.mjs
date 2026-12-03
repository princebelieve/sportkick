import { goalBounds } from './kick-geometry.mjs';

﻿export const goalZones = ['Top left', 'Top centre', 'Top right', 'Low left', 'Low centre', 'Low right'];

export function startPractice() {
  return { kick: 0, player: 0, computer: 0, last: '' };
}

export function playPracticeKick(state, zone, opponentZone = Math.floor(Math.random() * goalZones.length), goal = zone !== opponentZone) {
  if (state.kick >= 10 || !Number.isInteger(zone) || !goalZones[zone]) return state;
  const playerShoots = state.kick % 2 === 0;
  return {
    kick: state.kick + 1,
    player: state.player + Number(playerShoots && goal),
    computer: state.computer + Number(!playerShoots && goal),
    last: playerShoots ? (goal ? 'You scored' : 'Computer saved') : (goal ? 'Computer scored' : 'You saved'),
  };
}

function clampPoint(point) {
  return {
    x: Math.max(goalBounds.left, Math.min(goalBounds.right, point.x)),
    y: Math.max(goalBounds.top, Math.min(goalBounds.bottom, point.y)),
  };
}

export function computerDive(target, random = Math.random) {
  if (random() < .58) {
    return clampPoint({ x: target.x + (random() - .5) * .23, y: target.y + (random() - .5) * .23 });
  }
  return { x: .22 + random() * .57, y: .38 + random() * .38 };
}

export function computerShot(random = Math.random) {
  const onTarget = random() < .87;
  if (!onTarget) return random() < .5 ? { x: .28 + random() * .44, y: .22 } : { x: random() < .5 ? .06 : .94, y: .43 + random() * .32 };
  return { x: .20 + random() * .60, y: .37 + random() * .40 };
}

export const keepingDrillShots = [
  { x: .26, y: .43 },
  { x: .75, y: .68 },
  { x: .50, y: .52 },
  { x: .77, y: .41 },
  { x: .28, y: .73 },
];
