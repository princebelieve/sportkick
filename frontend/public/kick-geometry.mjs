export const goalBounds = Object.freeze({ left: .12, right: .89, top: .31, bottom: .84 });
export const placementBounds = Object.freeze({ left: .08, right: .92, top: .88, bottom: .95 });

export function inside(point, { left, right, top, bottom }) {
  return Boolean(point && Number.isFinite(point.x) && Number.isFinite(point.y) &&
    point.x >= left && point.x <= right && point.y >= top && point.y <= bottom);
}

export function goalZone(point) {
  const { left, right } = goalBounds;
  const span = (right - left) / 3;
  const column = point.x < left + span ? 0 : point.x > right - span ? 2 : 1;
  return (point.y < .56 ? 0 : 3) + column;
}

export function zoneCenter(zone) {
  return { x: [.25, .505, .76][zone % 3], y: zone < 3 ? .44 : .70 };
}

// At the goal plane, the keeper can reach an ellipse around their committed aim.
export function keeperReaches(shot, dive) {
  return ((shot.x - dive.x) / .09) ** 2 + ((shot.y - dive.y) / .115) ** 2 <= 1;
}

export function resolveKick(shot, keeper) {
  if (!shot.aim && !keeper.aim) return shot.spot !== keeper.spot;
  return !keeperReaches(shot.aim ?? zoneCenter(shot.spot), keeper.aim ?? zoneCenter(keeper.spot));
}
