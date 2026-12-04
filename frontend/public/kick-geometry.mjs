export const goalBounds = Object.freeze({ left: .12, right: .89, top: .31, bottom: .84 });
export const shotBounds = Object.freeze({ left: .025, right: .975, top: .17, bottom: .85 });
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

const BALL_RADIUS = { x: .007, y: .011 };

export function kickOutcome(shot, keeper) {
  if (!shot.aim && !keeper.aim) return shot.spot === keeper.spot ? 'saved' : 'goal';
  const target = shot.aim ?? zoneCenter(shot.spot);
  const dive = keeper.aim ?? zoneCenter(keeper.spot);
  const { left, right, top, bottom } = goalBounds;
  // At the goal plane the whole ball must fit between the posts and under the bar.
  if (target.y - BALL_RADIUS.y < top) return 'over';
  if (target.x - BALL_RADIUS.x < left || target.x + BALL_RADIUS.x > right || target.y > bottom) return 'wide';
  const distance = ((target.x - dive.x) / .11) ** 2 + ((target.y - dive.y) / .14) ** 2;
  return distance <= .30 ? 'caught' : distance <= 1 ? 'saved' : 'goal';
}

export function resolveKick(shot, keeper) {
  return kickOutcome(shot, keeper) === 'goal';
}

export const kickTimeline = Object.freeze({ contact: .46, arrival: .78, duration: 2700 });
export const readyGloves = { x: .505, y: .66 };
const reachTime = .275;
const groundAimY = .79;
const grassBallY = .825;

export function isGroundShot(aim) {
  return aim.y >= groundAimY && aim.y <= goalBounds.bottom;
}

export function kickArrival(aim, speed = 1) {
  const normalArrival = aim && isGroundShot(aim) ? .92 : kickTimeline.arrival;
  return Math.min(.98, kickTimeline.contact + (normalArrival - kickTimeline.contact) / speed);
}

export function isStandingReach(aim) {
  return Math.abs(aim.x - readyGloves.x) <= .07 && Math.abs(aim.y - readyGloves.y) <= .07;
}

export function ballAtPhase(start, target, phase, speed = 1) {
  const { contact } = kickTimeline;
  const arrival = kickArrival(target, speed);
  const grounded = isGroundShot(target);
  const progress = Math.max(0, Math.min(1, (phase - contact) / (arrival - contact)));
  return {
    x: start.x + (target.x - start.x) * progress,
    y: start.y + ((grounded ? grassBallY : target.y) - start.y) * progress
      - (grounded ? 0 : Math.sin(progress * Math.PI) * .085),
  };
}

export function diveProgress(diveAt, phase, force = 1, speed = 1) {
  const progress = Math.max(0, Math.min(1, (phase - Math.max(kickTimeline.contact, diveAt)) * speed / (reachTime * (1.35 - .35 * force))));
  return progress * progress * (3 - 2 * progress);
}

export function glovesAtPhase(target, diveAt, phase, force = 1, speed = 1) {
  if (isStandingReach(target)) return { ...readyGloves };
  const progress = diveProgress(diveAt, phase, force, speed) * force;
  return {
    x: readyGloves.x + (target.x - readyGloves.x) * progress,
    y: readyGloves.y + ((isGroundShot(target) ? grassBallY : target.y) - readyGloves.y) * progress,
  };
}

export function simulateKick(shot, keeper) {
  const target = shot.aim ?? zoneCenter(shot.spot);
  const arrival = kickArrival(target, shot.speed);
  const start = shot.ball ?? { x: .41, y: .91 };
  const dive = keeper.aim ?? zoneCenter(keeper.spot ?? 4);
  const diveAt = keeper.diveAt ?? Infinity;
  const boundary = kickOutcome({ aim: target }, { aim: dive });
  // Sweep the relative ball position through the glove volume during the last
  // part of the flight. Sample at a fixed rate independent of the display.
  const depthStart = arrival - .038;
  const radius = { x: .070, y: .091 };
  const delta = .002;
  let near = null;
  function relative(phase) {
    const ball = ballAtPhase(start, target, phase, shot.speed);
    const glove = glovesAtPhase(dive, diveAt, phase, keeper.force, keeper.speed);
    return { x: (ball.x - glove.x) / radius.x, y: (ball.y - glove.y) / radius.y };
  }
  let previous = relative(depthStart);
  for (let from = depthStart; from < arrival - 1e-9; from += delta) {
    const to = Math.min(arrival, from + delta);
    const current = relative(to);
    const x = current.x - previous.x;
    const y = current.y - previous.y;
    const span = x * x + y * y;
    const ratio = span ? Math.max(0, Math.min(1, -(previous.x * x + previous.y * y) / span)) : 0;
    const distance = (previous.x + x * ratio) ** 2 + (previous.y + y * ratio) ** 2;
    if (!near || distance < near.distance) near = { distance, phase: from + (to - from) * ratio };
    previous = current;
  }
  if (near.distance <= 1) {
    return { outcome: near.distance <= .25 ? 'caught' : 'saved', impactPhase: near.phase };
  }
  return { outcome: boundary === 'wide' || boundary === 'over' ? boundary : 'goal', impactPhase: arrival };
}
