import { drawFootballRun, runningFeet } from './football-motion.mjs';

export const friendlyTeams = [
  { name: 'Nigeria', code: 'NGA', shirt: '#159158', trim: '#e6f4e4' },
  { name: 'Ghana', code: 'GHA', shirt: '#e9b82e', trim: '#27191a' },
];

const WIDTH = 960;
const HEIGHT = 560;
const bounds = { left: 40, right: 920, top: 40, bottom: 520 };
const goalTop = 215;
const goalBottom = 345;
const middle = { x: WIDTH / 2, y: HEIGHT / 2 };
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const BALL_RADIUS = 5.5;
export const friendlyFormations = {
  '4-4-2': [[.15,.18],[.13,.39],[.13,.61],[.15,.82],[.33,.14],[.30,.37],[.30,.63],[.33,.86],[.43,.38],[.43,.62]],
  '4-3-3': [[.15,.18],[.13,.39],[.13,.61],[.15,.82],[.32,.24],[.28,.50],[.32,.76],[.43,.17],[.44,.50],[.43,.83]],
  '5-3-2': [[.18,.12],[.13,.31],[.12,.50],[.13,.69],[.18,.88],[.30,.26],[.28,.50],[.30,.74],[.43,.38],[.43,.62]],
};

export function createFriendlyCamera() {
  const camera = { ...middle, zoom: 1 };
  return {
    state: camera,
    update(dt, { ball, selected, wide, replay = false, portrait = false, intro = 0, setPiece = false }) {
      let zoom = wide ? 1 : (portrait ? 1.42 : 1.55);
      if (setPiece) zoom *= 1.12;
      if (replay) zoom *= 1.24;
      if (intro > 0) zoom = 1 + intro * .7;
      const lead = limit => clamp(limit, -65, 65);
      const focus = selected && distance(selected, ball) < 245 ? selected : ball;
      const x = ball.x * .82 + focus.x * .18 + lead((ball.vx ?? 0) * .10);
      const y = ball.y * .82 + focus.y * .18 + lead((ball.vy ?? 0) * .10);
      const blend = 1 - Math.exp(-dt * (replay ? 7 : 6));
      camera.zoom += (zoom - camera.zoom) * blend;
      const halfW = WIDTH / (2 * camera.zoom);
      const halfH = HEIGHT / (2 * camera.zoom);
      camera.x = clamp(camera.x + ((wide ? middle.x : x) - camera.x) * blend, halfW, WIDTH - halfW);
      camera.y = clamp(camera.y + ((wide ? middle.y : y) - camera.y) * blend, halfH, HEIGHT - halfH);
    },
    screenToWorld(x, y, width, height, rotation = 0) {
      const dx = (x - width / 2) / camera.zoom;
      const dy = (y - height / 2) / camera.zoom;
      return rotation ? { x: camera.x + rotation * dy, y: camera.y - rotation * dx }
        : { x: camera.x + dx, y: camera.y + dy };
    },
  };
}

function move(player, target, speed, dt) {
  const gap = distance(player, target);
  if (gap < .001) return;
  const travel = Math.min(gap, speed * dt);
  player.dx = (target.x - player.x) / gap;
  player.dy = (target.y - player.y) / gap;
  if (Math.abs(player.dx) > .08) player.facing = Math.sign(player.dx);
  player.x = clamp(player.x + player.dx * travel, bounds.left + 10, bounds.right - 10);
  player.y = clamp(player.y + player.dy * travel, bounds.top + 10, bounds.bottom - 10);
}

export function createFriendlyMatch({ human = 0, difficulty = 'normal', formation = '4-4-2', contactDelay = 0, onCue = () => {} } = {}) {
  let ends = 1;
  const direction = side => (side === 0 ? 1 : -1) * ends;
  const goalX = side => direction(side) > 0 ? bounds.right : bounds.left;
  const inPenaltyArea = (side, { x, y }) =>
    Math.abs(x - goalX(1 - side)) <= 125 && y >= 153 && y <= 407;
  const lineups = friendlyTeams.map((_, side) => side === human && friendlyFormations[formation]
    ? formation : side === human ? '4-4-2' : '4-3-3');
  const teams = lineups.map((shape, side) => [
    { side, keeper: true, number: 1, base: { x: goalX(1 - side) + direction(side) * 18, y: middle.y } },
    ...friendlyFormations[shape].map(([x, y], index) => ({
      side, keeper: false, number: index + 2, base: { x: WIDTH * (side === 0 ? x : 1 - x), y: HEIGHT * y },
    })),
  ]);
  const players = teams.flat();
  const ball = { ...middle, vx: 0, vy: 0, owner: null, lastTouch: human, looseFor: 0, shot: false, held: false, needsTouch: false };
  const speed = difficulty === 'easy' ? 124 : difficulty === 'hard' ? 164 : 145;
  const state = { players, ball, score: [0, 0], time: 90, pause: 0, message: '', finished: false, selected: null, restart: null, keeperSeconds: null,
    half: 1, halftime: false, lineups, goals: [], substitutions: [],
    stats: teams.map(() => ({ possession: 0, shots: 0, passes: 0, completed: 0, corners: 0, fouls: 0, offsides: 0 })) };
  let sprinting = false;
  let pressing = false;
  let cpuThink = 0;
  let kickoffSide = human;
  let keeperHold = 0;
  let passer;
  let offsidePlayers = new Set();
  let lastPlayer;
  let reception;
  let previousPasser;
  let recoveryDelay = 0;
  let steering = { x: 0, y: 0 };

  function nearest(side, target, excluded) {
    return teams[side].slice(1).filter(player => player !== excluded).reduce((best, player) =>
      !best || distance(player, target) < distance(best, target) ? player : best, null);
  }

  function giveBall(player, held = false) {
    if (passer && passer !== player && passer.side === player.side) state.stats[player.side].completed++;
    passer = undefined;
    offsidePlayers.clear();
    lastPlayer = player;
    keeperHold = 0;
    recoveryDelay = .22;
    reception = undefined;
    ball.held = held;
    ball.throwTime = 0;
    ball.needsTouch = false;
    ball.restartTaker = null;
    state.keeperSeconds = null;
    ball.owner = player;
    ball.lastTouch = player.side;
    ball.vx = ball.vy = 0;
    ball.shot = false;
    ball.releaseIn = 0;
    ball.looseFor = 0;
    cpuThink = .34;
    if (player.side === human) state.selected = player;
  }

  function kickoff(side) {
    for (const player of players) {
      Object.assign(player, player.base, { dx: direction(player.side), dy: 0, facing: direction(player.side), stride: 0, motion: 0, kickPose: 0 });
    }
    const striker = teams[side].at(-1);
    Object.assign(striker, { x: middle.x - direction(side) * 13, y: middle.y });
    Object.assign(ball, middle);
    giveBall(striker);
    state.selected = side === human ? striker : nearest(human, ball);
    beginRestart(striker, middle, 'Kick-off');
  }

  function kick(player, target, power, shot = false) {
    const source = state.restart ? ball : player;
    const d = Math.max(1, distance(source, target));
    const dx = (target.x - source.x) / d;
    const dy = (target.y - source.y) / d;
    player.dx = dx;
    player.dy = dy;
    if (Math.abs(dx) > .08) player.facing = Math.sign(dx);
    player.kickPose = .28;
    player.kickHand = ball.held || state.restart?.label === 'Throw-in';
    reception = undefined;
    passer = undefined;
    offsidePlayers.clear();
    lastPlayer = player;
    if (shot) state.stats[player.side].shots++;
    if (!['Throw-in', 'Corner kick', 'Goal kick'].includes(state.restart?.label)) {
      const dir = direction(player.side);
      const opponents = teams[1 - player.side].map(other => other.x * dir).sort((a, b) => b - a);
      const offsideLine = Math.max(middle.x * dir, ball.x * dir, opponents[1]);
      offsidePlayers = new Set(teams[player.side].filter(other => other !== player && other.x * dir > offsideLine + 2));
    }
    const restart = state.restart;
    const origin = restart ? ball : { x: player.x + dx * 16, y: player.y + dy * 16 };
    player.contactX = origin.x;
    player.contactY = origin.y;
    Object.assign(ball, {
      x: origin.x, y: origin.y, releaseIn: contactDelay,
      vx: dx * power, vy: dy * power, owner: null, lastTouch: player.side, looseFor: .12, shot,
      throwTime: restart?.label === 'Throw-in' || (ball.held && !shot && power < 500) ? .48 : 0,
      held: false, needsTouch: ['Throw-in', 'Indirect free kick'].includes(restart?.label),
      restartTaker: restart?.taker ?? null,
    });
    state.restart = null;
    state.keeperSeconds = null;
    state.message = '';
    if (!contactDelay) onCue('kick');
  }

  function pass(player, through = false) {
    const dir = direction(player.side);
    const aim = player.side === human && Math.hypot(steering.x, steering.y) > .2
      ? steering : { x: dir, y: 0 };
    const candidates = teams[player.side].flatMap(teammate => {
      if (teammate === player || teammate.keeper) return [];
      const x = teammate.x - player.x;
      const y = teammate.y - player.y;
      const range = Math.hypot(x, y);
      if (range < 24 || range > 340) return [];
      const angle = (aim.x * x + aim.y * y) / (range * Math.hypot(aim.x, aim.y));
      const room = Math.min(90, distance(nearest(1 - player.side, teammate), teammate));
      const returnPenalty = player.side !== human && teammate === previousPasser ? 125 : 0;
      return [{ teammate, merit: angle * 260 - range * .62 + room * .48 - returnPenalty }];
    });
    const target = candidates.reduce((best, item) => !best || item.merit > best.merit ? item : best, null)?.teammate;
    if (!target) {
      kick(player, { x: player.x + aim.x * 125, y: player.y + aim.y * 125 }, 295);
      state.stats[player.side].passes++;
      return;
    }
    const destination = through ? {
      x: clamp(target.x + aim.x * 50, bounds.left + 8, bounds.right - 8),
      y: clamp(target.y + aim.y * 50, bounds.top + 8, bounds.bottom - 8),
    } : target;
    kick(player, destination, clamp(distance(player, destination) * 2.8, 215, 470));
    ball.looseFor = .055;
    previousPasser = player;
    passer = player;
    state.stats[player.side].passes++;
    reception = { player: target, point: { x: destination.x, y: destination.y } };
    if (player.side === human) state.selected = target;
  }

  function shoot(player) {
    const keeper = teams[1 - player.side][0];
    let y = player.side === human && Math.abs(steering.y) > .28
      ? middle.y + steering.y * (goalBottom - goalTop) * .44
      : keeper.y > middle.y ? goalTop + 16 : goalBottom - 16;
    if (player.side !== human && difficulty !== 'hard' && state.restart?.label !== 'Penalty') {
      const shot = state.stats[player.side].shots;
      const pressured = distance(nearest(human, player), player) < 48;
      if (difficulty === 'easy' && shot % 3 === 0) y = keeper.y;
      else if (pressured || shot % (difficulty === 'easy' ? 3 : 5) === 1) y = y < middle.y ? goalTop - 12 : goalBottom + 12;
    }
    kick(player, { x: goalX(player.side), y }, player.side !== human && difficulty === 'easy' ? 540 : 650, true);
  }

  function action(type, aim) {
    if (state.finished || state.halftime || state.pause > 0) return;
    if (state.restart) {
      const { taker, label } = state.restart;
      if (taker.side !== human) return;
      if (type === 'aim' && ['Penalty', 'Free kick', 'Indirect free kick', 'Corner kick'].includes(label)) {
        const direct = label === 'Penalty' || label === 'Free kick';
        kick(taker, aim, direct ? 650 : 410, direct);
      } else if (type === 'pass') pass(taker);
      else if (type === 'shoot' && ['Penalty', 'Free kick', 'Corner kick'].includes(label)) shoot(taker);
      return;
    }
    if (!['pass', 'through', 'shoot', 'slide'].includes(type)) return;
    const player = ball.owner?.side === human ? ball.owner : state.selected;
    if (ball.owner === player) {
      if (type === 'pass' || type === 'through') pass(player, type === 'through');
      else if (type === 'shoot' && player.keeper) kick(player, { x: middle.x + direction(human) * 105, y: middle.y }, 570);
      else if (type === 'shoot') shoot(player);
    } else if ((type === 'shoot' || type === 'slide') && ball.owner && ball.owner.side !== human && !ball.held
        && distance(player, ball.owner) < (player.keeper ? 36 : 29)) {
      const holder = ball.owner;
      const behind = ((player.x - holder.x) * holder.dx + (player.y - holder.y) * holder.dy) / Math.max(1, distance(player, holder));
      if (!player.keeper && behind < -.58) {
        state.stats[player.side].fouls++;
        const penalty = inPenaltyArea(human, holder);
        restart(holder.side, penalty ? goalX(holder.side) - direction(holder.side) * 92 : holder.x,
          penalty ? middle.y : holder.y, penalty ? 'Penalty' : 'Free kick');
      } else {
        giveBall(player, player.keeper && inPenaltyArea(human, ball));
        onCue('saved');
      }
    }
  }

  function beginRestart(taker, point, label) {
    Object.assign(ball, point);
    state.restart = { taker, label, remaining: 4 };
    state.message = label + ' · ' + friendlyTeams[taker.side].name;
    onCue('turn');
  }

  function restart(side, x, y, label) {
    passer = undefined;
    if (label === 'Corner kick') state.stats[side].corners++;
    const taker = label === 'Goal kick' ? teams[side][0] : nearest(side, { x, y });
    const point = { x, y };
    Object.assign(taker, {
      x: clamp(x - direction(side) * 10, bounds.left + 10, bounds.right - 10),
      y: clamp(y, bounds.top + 10, bounds.bottom - 10),
      dx: direction(side), dy: 0,
    });
    const defender = teams[1 - side][0];
    if (label === 'Penalty') Object.assign(defender, defender.base, { y: middle.y });
    for (const opponent of teams[1 - side]) {
      if (opponent === defender && label === 'Penalty') continue;
      const gap = distance(opponent, point);
      if (gap < 48) move(opponent, {
        x: point.x - direction(side) * 48,
        y: point.y + (opponent.y < point.y ? -28 : 28),
      }, 180, 1);
    }
    giveBall(taker);
    beginRestart(taker, point, label);
  }

  function goalClearance(side) {
    restart(side, goalX(1 - side) + direction(side) * 36, middle.y, 'Goal kick');
  }

  function keeperViolation(side, y) {
    restart(1 - side, goalX(1 - side), y < middle.y ? bounds.top : bounds.bottom, 'Corner kick');
  }

  function stepRestart(dt) {
    const { taker, label } = state.restart;
    if (taker.side === human) return;
    state.restart.remaining -= dt;
    if (state.restart.remaining <= 3.25) {
      if (['Penalty', 'Free kick'].includes(label)) shoot(taker);
      else pass(taker);
    }
  }

  function updateBall(dt) {
    if (ball.releaseIn > 0) {
      ball.releaseIn = Math.max(0, ball.releaseIn - dt);
      if (ball.releaseIn > 0) return;
      onCue('kick');
    }
    if (ball.owner) {
      const carrier = ball.owner;
      const rolling = !ball.held && !carrier.keeper && carrier.motion > 18;
      const nextTouch = rolling ? Math.max(0, ...runningFeet(carrier.stride, 51).map(foot => foot.forward)) : 0;
      const offset = ball.held ? 7 : 12 + nextTouch * .46;
      ball.x = clamp(carrier.x + carrier.dx * offset, bounds.left, bounds.right);
      ball.y = carrier.y + carrier.dy * offset;

    } else {
      const previousX = ball.x;
      const previousY = ball.y;
      ball.throwTime = Math.max(0, (ball.throwTime ?? 0) - dt);
      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;
      ball.vx *= Math.exp(-dt * (ball.shot ? .34 : 1.28));
      ball.vy *= Math.exp(-dt * (ball.shot ? .34 : 1.28));
      ball.looseFor -= dt;
      if (ball.x < bounds.left - BALL_RADIUS || ball.x > bounds.right + BALL_RADIUS) {
        const right = ball.x > bounds.right;
        const line = right ? bounds.right : bounds.left;
        const at = ((right ? line + BALL_RADIUS : line - BALL_RADIUS) - previousX) / (ball.x - previousX);
        const crossingY = previousY + (ball.y - previousY) * clamp(at, 0, 1);
        const scoringSide = right ? (ends === 1 ? 0 : 1) : (ends === 1 ? 1 : 0);
        if (!ball.needsTouch && crossingY > goalTop + BALL_RADIUS && crossingY < goalBottom - BALL_RADIUS) {
          state.score[scoringSide]++;
          state.goals.push({ side: scoringSide, number: lastPlayer?.number, ownGoal: lastPlayer?.side !== scoringSide,
            minute: Math.max(1, Math.ceil(90 - state.time)) });
          kickoffSide = 1 - scoringSide;
          state.message = friendlyTeams[scoringSide].name + ' score!';
          state.pause = 1.6;
          ball.vx = ball.vy = 0;
          onCue('goal');
        } else if (ball.lastTouch === scoringSide) {
          goalClearance(1 - scoringSide);
        } else {
          restart(scoringSide, line, ball.y < middle.y ? bounds.top : bounds.bottom, 'Corner kick');
        }
        return;
      }
      if (ball.y < bounds.top - BALL_RADIUS || ball.y > bounds.bottom + BALL_RADIUS) {
        restart(1 - ball.lastTouch, clamp(ball.x, bounds.left, bounds.right),
          clamp(ball.y, bounds.top, bounds.bottom), 'Throw-in');
        return;
      }
      if (ball.looseFor <= 0) {
        const receiver = players.filter(player => player !== passer || Math.hypot(ball.vx, ball.vy) < 28).map(player => ({
          player,
          gap: distance(player, ball),
          handling: player.keeper && inPenaltyArea(player.side, ball) && ball.lastTouch !== player.side,
        })).filter(({ gap, handling }) => gap < (handling ? 24 : ball.shot ? 12 : 17))
          .sort((a, b) => a.gap - b.gap)[0];
        if (receiver) {
          if (receiver.player === ball.restartTaker) {
            restart(1 - receiver.player.side, ball.x, ball.y, 'Indirect free kick');
            return;
          }
          if (offsidePlayers.has(receiver.player)) {
            state.stats[receiver.player.side].offsides++;
            restart(1 - receiver.player.side, receiver.player.x, receiver.player.y, 'Indirect free kick');
            return;
          }
          if (receiver.handling && ball.shot) onCue('caught');
          giveBall(receiver.player, receiver.handling);
        }
      }
    }
  }

  function step(dt, input = { x: 0, y: 0 }) {
    if (state.finished || state.halftime) return;
    if (state.pause > 0) {
      state.pause -= dt;
      if (state.pause <= 0) {
        kickoff(kickoffSide);
      }
      return;
    }
    if (state.restart) {
      steering = input;
      stepRestart(dt);
      return;
    }
    if (ball.owner?.keeper && ball.held && inPenaltyArea(ball.owner.side, ball.owner)) {
      keeperHold += dt;
      state.keeperSeconds = Math.max(0, Math.ceil(8 - keeperHold));
      if (keeperHold > 8) {
        keeperViolation(ball.owner.side, ball.y);
        return;
      }
    } else {
      keeperHold = 0;
      state.keeperSeconds = null;
    }
    if (ball.owner) state.stats[ball.owner.side].possession += dt;
    state.time = Math.max(0, state.time - dt);
    if (state.half === 1 && state.time <= 45) {
      state.time = 45;
      state.halftime = true;
      state.message = 'Half time';
      onCue('whistle');
      return;
    }
    if (state.time === 0) {
      state.finished = true;
      onCue('whistle');
      return;
    }

    cpuThink -= dt;
    steering = input;
    recoveryDelay = Math.max(0, recoveryDelay - dt);
    const opponent = ball.owner?.side === 1 - human ? ball.owner : null;
    if (reception && (ball.owner || Math.hypot(ball.vx, ball.vy) < 28)) reception = undefined;
    const receiver = reception?.player;
    const focus = ball.owner ?? ball;
    const nearby = teams[human].slice(1).sort((a, b) => distance(a, focus) - distance(b, focus));
    const closest = nearby[0];
    if (ball.owner?.side === human) state.selected = ball.owner;
    else if (receiver?.side === human) state.selected = receiver;
    else if (state.selected.keeper || distance(state.selected, focus) > distance(closest, focus) + 16) {
      state.selected = closest;
    }
    const supports = nearby.filter(player => player !== state.selected).slice(0, 2)
      .sort((a, b) => a.base.y - b.base.y);
    const lastPositions = players.map(({ x, y }) => ({ x, y }));
    const selected = state.selected;
    const manual = Math.hypot(input.x, input.y) > .10;
    const pursue = pressing && !manual && ball.owner?.side !== human;
    const pace = (ball.owner === selected ? 153 : 176) * (sprinting ? 1.22 : 1);
    const target = selected === receiver ? reception.point : pursue ? ball.owner ?? ball
      : { x: selected.x + input.x * pace * dt, y: selected.y + input.y * pace * dt };
    move(selected, target, pace, dt);
    if (ball.owner === selected && ball.held) {
      const ownLine = goalX(1 - human);
      const farEdge = ownLine + direction(human) * 118;
      selected.x = clamp(selected.x, Math.min(ownLine + direction(human) * 10, farEdge),
        Math.max(ownLine + direction(human) * 10, farEdge));
      selected.y = clamp(selected.y, 160, 400);
    }
    if (opponent && !ball.held && recoveryDelay === 0 && (manual || pursue)) {
      const exposedBall = { x: opponent.x + opponent.dx * 13, y: opponent.y + opponent.dy * 13 };
      if (distance(selected, exposedBall) < 22) {
        giveBall(selected, selected.keeper && inPenaltyArea(human, selected));
      }
    }
    const cpu = 1 - human;
    const chaser = receiver?.side === cpu ? null : nearest(cpu, ball.owner ?? ball);
    for (const player of players) {
      if (player === selected) continue;
      if (player === receiver) {
        move(player, reception.point, speed, dt);
      } else if (player.keeper) {
        if (player.side === cpu && ball.owner === player && cpuThink <= 0) pass(player);
        else move(player, { x: player.base.x, y: clamp(ball.y, goalTop + 13, goalBottom - 13) }, speed * (player.side === cpu && difficulty === 'easy' ? .49 : .74), dt);
      } else if (ball.owner === player) {
        if (player.side === cpu && Math.abs(goalX(cpu) - player.x) < 200 && cpuThink <= 0) shoot(player);
        else {
          const pressure = distance(nearest(human, player), player) < 47;
          if (player.side === cpu && pressure && cpuThink <= 0) pass(player);
          else if (player.side === cpu) move(player, { x: goalX(cpu), y: middle.y + (player.y - middle.y) * .5 }, speed * (difficulty === 'easy' ? .78 : .94), dt);
        }
      } else if (player === chaser && ball.owner?.side !== cpu) {
        move(player, ball.owner ?? ball, speed, dt);
        if (ball.owner?.side === human && !ball.held && recoveryDelay === 0 && cpuThink <= 0 && distance(player, ball.owner) < (difficulty === 'easy' ? 12 : 16)) {
          giveBall(player);
        }
      } else {
        const possession = (ball.owner ?? receiver)?.side === player.side;
        const line = Math.abs(player.base.x - goalX(1 - player.side)) / WIDTH;
        const lane = {
          x: player.base.x + (ball.x - middle.x) * .28 + direction(player.side) * (possession ? 75 * line : -28),
          y: player.base.y + (ball.y - middle.y) * .13,
        };
        const supportIndex = supports.indexOf(player);
        if (supportIndex >= 0) {
          const flank = supportIndex === 0 ? -1 : 1;
          lane.x = lane.x * .38 + (selected.x + direction(human) * (opponent ? -84 : 66)) * .62;
          lane.y = clamp(selected.y + flank * 91, bounds.top + 22, bounds.bottom - 22);
        }
        for (const teammate of teams[player.side]) {
          if (teammate === player) continue;
          const gap = distance(player, teammate);
          if (gap >= 38) continue;
          const directionY = player.y - teammate.y || player.base.y - teammate.base.y || 1;
          const directionX = player.x - teammate.x || player.base.x - teammate.base.x;
          const separation = (38 - gap) * 3 / Math.max(1, Math.hypot(directionX, directionY));
          lane.x += directionX * separation;
          lane.y += directionY * separation;
        }
        move(player, lane, speed * .75, dt);
      }
    }
    for (const [index, player] of players.entries()) {
      const travel = distance(lastPositions[index], player);
      player.motion = travel / Math.max(.001, dt);
      player.stride += travel;
      player.kickPose = Math.max(0, player.kickPose - dt);
    }
    updateBall(dt);
  }

  function substitute(side, number) {
    const player = teams[side].find(item => !item.keeper && item.number === number);
    if (!player || !state.halftime || state.substitutions.some(item => item.side === side)) return;
    state.substitutions.push({ side, off: number, on: 12, minute: 45 });
    player.number = 12;
  }

  function resumeHalf(replaceNumber) {
    if (!state.halftime) return;
    substitute(human, replaceNumber);
    const opponent = teams[1 - human];
    substitute(1 - human, opponent.slice(1).reduce((a, b) => a.stride > b.stride ? a : b).number);
    state.halftime = false;
    state.half = 2;
    ends = -1;
    for (const player of players) player.base.x = WIDTH - player.base.x;
    kickoff(1 - human);
  }

  kickoff(human);
  return { state, action, step, resumeHalf, setPressing(value) { pressing = value; }, setSprinting(value) { sprinting = value; } };
}

let friendlyArt;
export function loadFriendlyArt() {
  friendlyArt ??= (async () => {
    async function load(url) {
      const image = new Image();
      image.src = url;
      await image.decode();
      return image;
    }
    const [athlete, glove] = await Promise.all([
      load('/assets/shooter-motion.webp'),
      load('/assets/keeper-motion.webp'),
    ]);
    const awayAthlete = document.createElement('canvas');
    awayAthlete.width = athlete.naturalWidth;
    awayAthlete.height = athlete.naturalHeight;
    const recolor = awayAthlete.getContext('2d', { willReadFrequently: true });
    recolor.drawImage(athlete, 0, 0);
    const kit = recolor.getImageData(0, 0, awayAthlete.width, awayAthlete.height);
    for (let i = 0; i < kit.data.length; i += 4) {
      const r = kit.data[i];
      const g = kit.data[i + 1];
      const b = kit.data[i + 2];
      const alpha = kit.data[i + 3];
      if (alpha < 20 || r < 84 || g < r * .62 || g < b * 1.55) continue;
      kit.data[i] = Math.round(r * .27);
      kit.data[i+1] = Math.min(255, Math.round(g * 1.07 + 25));
      kit.data[i+2] = Math.min(255, Math.round(r * 1.10));
    }
    recolor.putImageData(kit, 0, 0);
    return { athlete, glove, awayAthlete };
  })().catch(error => {
    friendlyArt = undefined;
    throw error;
  });
  return friendlyArt;
}

export function mountFriendlyMatch(canvas, stick, { human, difficulty, formation, onCue, onHud, onFinish, buttons, art }) {
  const { athlete, glove, awayAthlete } = art;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const camera = createFriendlyCamera();
  const introDuration = reducedMotion ? 0 : 5.2;
  let intro = introDuration;
  let goalDelay = 0;
  let replay;
  let recordingClock = 0;
  let history = [];
  const sampleEvery = .055;
  if (intro) camera.state.zoom = 1.85;
  const match = createFriendlyMatch({ human, difficulty, formation, onCue(name) {
    onCue(name);
    if (name === 'goal' && !reducedMotion && history.length > 1) goalDelay = .72;
  } });
  const ctx = canvas.getContext('2d');
  const portrait = window.matchMedia('(orientation: portrait) and (max-width: 600px)');
  const rotation = human === 0 ? -1 : 1;
  function sizeCanvas() {
    const width = portrait.matches ? HEIGHT : WIDTH;
    const height = portrait.matches ? WIDTH : HEIGHT;
    if (!canvas.clientWidth || !canvas.clientHeight) return;
    const scale = Math.min(width / canvas.clientWidth, height / canvas.clientHeight);
    canvas.width = Math.round(canvas.clientWidth * scale);
    canvas.height = Math.round(canvas.clientHeight * scale);
  }
  const resize = new ResizeObserver(sizeCanvas);
  resize.observe(canvas);
  sizeCanvas();
  const keys = new Set();
  let sprintKey = false;
  const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
    a: [-1, 0], d: [1, 0], w: [0, -1], s: [0, 1] };
  let pointer;
  let fieldPointer;
  const pressPointers = new Map();
  let touch = { x: 0, y: 0 };
  let frame;
  let last;
  let paused = false;
  let hud = '';
  const controller = new AbortController();
  const options = { signal: controller.signal };
  portrait.addEventListener('change', sizeCanvas, options);

  const cinematic = () => intro > 0 || Boolean(replay);
  function skipCinematic() {
    intro = 0;
    if (replay) endReplay();
  }
  function endReplay() {
    replay = undefined;
    history = [];
    match.state.pause = Math.min(.38, match.state.pause);
  }
  function replayView() {
    const position = Math.min(replay.frames.length - 1, replay.elapsed * .78 / sampleEvery);
    const index = Math.floor(position);
    const from = replay.frames[index];
    const to = replay.frames[index + 1] ?? from;
    const fraction = position - index;
    const blend = (start, end) => ({ ...start,
      x: start.x + (end.x - start.x) * fraction, y: start.y + (end.y - start.y) * fraction,
    });
    return { ball: blend(from.ball, to.ball),
      players: from.players.map((player, i) => blend(player, to.players[i])) };
  }
  function recordFrame(dt) {
    recordingClock += dt;
    if (recordingClock < sampleEvery && goalDelay !== .72) return;
    recordingClock %= sampleEvery;
    const { players, ball } = match.state;
    history.push({
      players: players.map(({x, y, dx, dy, keeper, side, motion, facing, stride, kickPose}) =>
        ({x, y, dx, dy, keeper, side, motion, facing, stride, kickPose})),
      ball: { x: ball.x, y: ball.y, vx: ball.vx, vy: ball.vy, throwTime: ball.throwTime },
    });
    if (history.length > 52) history.shift();
  }
  const keyName = event => event.key.length === 1 ? event.key.toLowerCase() : event.key;
  window.addEventListener('keydown', event => {
    if (paused) return;
    const key = keyName(event);
    if (cinematic()) {
      if (!event.repeat && (key === 'enter' || key === ' ') && event.target === canvas) { event.preventDefault(); skipCinematic(); }
      return;
    }
    if (key === ' ' && event.target instanceof HTMLButtonElement) return;
    if (Object.hasOwn(moves, key)) keys.add(key);
    else if (key === 'shift') { sprintKey = true; match.setSprinting(true); }
    else if (!event.repeat && (key === 'j' || key === 'k' || key === ' ')) match.action(key === 'j' ? 'pass' : 'shoot');
    else return;
    event.preventDefault();
  }, options);
  window.addEventListener('keyup', event => {
    keys.delete(keyName(event));
    if (keyName(event) === 'shift') {
      sprintKey = false;
      match.setSprinting([...pressPointers.values()].includes('sprint'));
    }
  }, options);
  function releaseControls() {
    keys.clear();
    sprintKey = false;
    pointer = undefined;
    fieldPointer = undefined;
    pressPointers.clear();
    match.setPressing(false);
    match.setSprinting(false);
    touch = { x: 0, y: 0 };
    stick.style.removeProperty('--stick-x');
    stick.style.removeProperty('--stick-y');
  }
  window.addEventListener('blur', releaseControls, options);

  function pitchPoint(event) {
    const box = canvas.getBoundingClientRect();
    const x = (event.clientX - box.left) * canvas.width / box.width;
    const y = (event.clientY - box.top) * canvas.height / box.height;
    return camera.screenToWorld(x, y, canvas.width, canvas.height, portrait.matches ? rotation : 0);
  }

  canvas.addEventListener('pointerdown', event => {
    if (paused || cinematic() || fieldPointer || event.button !== 0) return;
    fieldPointer = { id: event.pointerId, x: event.clientX, y: event.clientY, vector: { x: 0, y: 0 }, moved: false };
    canvas.setPointerCapture(event.pointerId);
  }, options);
  canvas.addEventListener('pointermove', event => {
    if (fieldPointer?.id !== event.pointerId) return;
    const dx = event.clientX - fieldPointer.x;
    const dy = event.clientY - fieldPointer.y;
    if (Math.hypot(dx, dy) > 7) fieldPointer.moved = true;
    if (fieldPointer.moved) {
      const magnitude = Math.max(28, Math.hypot(dx, dy));
      fieldPointer.vector = { x: dx / magnitude, y: dy / magnitude };
    }
  }, options);
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(name, event => {
      if (fieldPointer?.id !== event.pointerId) return;
      if (name === 'pointerup' && match.state.restart?.taker.side === human) {
        match.action('aim', pitchPoint(event));
      }
      fieldPointer = undefined;
    }, options);
  }

  for (const [type, button] of Object.entries(buttons)) {
    button.addEventListener('pointerdown', event => {
      if (paused || cinematic() || event.button !== 0) return;
      event.preventDefault();
      const holdPress = type === 'through' && !match.state.restart && match.state.ball.owner?.side !== human;
      if (type !== 'press' && !holdPress) { match.action(type); return; }
      pressPointers.set(event.pointerId, holdPress ? 'press' : 'sprint');
      button.setPointerCapture(event.pointerId);
      if (holdPress) match.setPressing(true);
      else match.setSprinting(true);
    }, options);
    button.addEventListener('click', event => {
      if (!paused && !cinematic() && event.detail === 0 && type !== 'press') match.action(type);
    }, options);
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      button.addEventListener(name, event => {
        if (!pressPointers.delete(event.pointerId)) return;
        match.setPressing([...pressPointers.values()].includes('press'));
        match.setSprinting(sprintKey || [...pressPointers.values()].includes('sprint'));
      }, options);
    }
  }

  function steer(event) {
    const box = stick.getBoundingClientRect();
    const radius = box.width * .38;
    const x = (event.clientX - box.left - box.width / 2) / radius;
    const y = (event.clientY - box.top - box.height / 2) / radius;
    const length = Math.max(1, Math.hypot(x, y));
    touch = { x: x / length, y: y / length };
    stick.style.setProperty('--stick-x', touch.x * 24 + 'px');
    stick.style.setProperty('--stick-y', touch.y * 24 + 'px');
  }
  stick.addEventListener('pointerdown', event => {
    if (paused || cinematic() || pointer !== undefined) return;
    pointer = event.pointerId;
    stick.setPointerCapture(pointer);
    steer(event);
  }, options);
  stick.addEventListener('pointermove', event => { if (pointer === event.pointerId) steer(event); }, options);
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    stick.addEventListener(name, event => {
      if (pointer !== event.pointerId) return;
      pointer = undefined;
      touch = { x: 0, y: 0 };
      stick.style.removeProperty('--stick-x');
      stick.style.removeProperty('--stick-y');
    }, options);
  }

  const turf = document.createElement('canvas');
  turf.width = WIDTH;
  turf.height = HEIGHT;
  const grass = turf.getContext('2d');
  grass.fillStyle = '#122726';
  grass.fillRect(0, 0, WIDTH, HEIGHT);
  for (let stripe = 0; stripe < 10; stripe++) {
    grass.fillStyle = stripe % 2 ? '#226b3a' : '#2a7940';
    grass.fillRect(bounds.left + stripe * 88, bounds.top, 88, bounds.bottom - bounds.top);
  }
  for (let tuft = 0; tuft < 6700; tuft++) {
    const x = bounds.left + (tuft * 149 % 879);
    const y = bounds.top + (tuft * 197 % 479);
    grass.fillStyle = tuft % 3 ? '#cee18d17' : '#09261228';
    grass.fillRect(x, y, tuft % 4 + 1, 1);
  }
  const shade = grass.createLinearGradient(0, bounds.top, 0, bounds.bottom);
  shade.addColorStop(0, '#0d1c2f44');
  shade.addColorStop(.62, '#14213600');
  shade.addColorStop(1, '#0b261222');
  grass.fillStyle = shade;
  grass.fillRect(bounds.left, bounds.top, 880, 480);

  function paintPlayer(player, selected) {
    ctx.save();
    ctx.translate(player.x, player.y);
    if (portrait.matches) ctx.rotate(-rotation * Math.PI / 2);
    ctx.fillStyle = '#061a13a0';
    ctx.beginPath(); ctx.ellipse(4, 1, 13, 5, -.12, 0, Math.PI * 2); ctx.fill();
    if (player === selected) {
      ctx.strokeStyle = friendlyTeams[human].shirt;
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.ellipse(0, 0, 15, 7, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.moveTo(-6, -54); ctx.lineTo(6, -54); ctx.lineTo(0, -47); ctx.fill();
    }
    const image = player.keeper ? glove : player.side ? awayAthlete ?? athlete : athlete;
    const frame = player.keeper ? 0 : player.kickPose > 0 ? 16 + Math.floor((.28 - player.kickPose) * 58) : 35;
    if (image.width > 0 && !player.keeper && player.kickPose <= 0 && player.motion > 10) {
      drawFootballRun(ctx, image, {
        x: 0, y: 0, height: 49, distance: player.stride,
        dx: portrait.matches ? -rotation * player.dy : player.dx,
        dy: portrait.matches ? rotation * player.dx : player.dy,
        sock: friendlyTeams[player.side].shirt, effort: clamp(player.motion / 165, .42, 1),
      });
      ctx.restore();
      return;
    }
    if (image.width > 0) {
      const facing = portrait.matches ? Math.sign(-rotation * player.dy) || player.facing : player.facing;
      if (facing < 0) ctx.scale(-1, 1);
      const height = player.keeper ? 54 : 51;
      ctx.drawImage(image, frame % 6 * 256, Math.floor(frame / 6) * 256, 256, 256, -height / 2, -height + 2, height, height);
    }
    ctx.restore();
  }

  function paint(view) {
    ctx.fillStyle = '#0b2018';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    const { x, y, zoom } = camera.state;
    ctx.translate(canvas.width / 2, canvas.height / 2);
    const replayAngle = replay && !portrait.matches ? (view.ball.x < middle.x ? -.29 : .29) : 0;
    if (replayAngle) ctx.transform(1, -.11 * Math.sign(replayAngle), replayAngle, .87, 0, 0);
    ctx.scale(zoom, zoom);
    if (portrait.matches) ctx.rotate(rotation * Math.PI / 2);
    ctx.translate(-x, -y);
    ctx.drawImage(turf, 0, 0);
    ctx.strokeStyle = '#d6e5c9';
    ctx.lineWidth = 2;
    ctx.strokeRect(40, 40, 880, 480);
    ctx.beginPath();
    ctx.moveTo(480, 40); ctx.lineTo(480, 520); ctx.stroke();
    ctx.beginPath();
    ctx.arc(480, 280, 66, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.arc(480, 280, 4, 0, Math.PI * 2); ctx.fillStyle = '#e4f4d9'; ctx.fill();
    ctx.strokeRect(40, 153, 125, 254); ctx.strokeRect(795, 153, 125, 254);
    ctx.strokeRect(40, 215, 47, 130); ctx.strokeRect(873, 215, 47, 130);
    for (const x of [21, 920]) {
      ctx.fillStyle = '#87a2ab44'; ctx.fillRect(x, goalTop, 19, goalBottom - goalTop);
      ctx.strokeRect(x, goalTop, 19, goalBottom - goalTop);
      for (let y = goalTop + 10; y < goalBottom; y += 10) {
        ctx.fillRect(x, y, 19, 1);
      }
    }

    const { players, selected, ball } = view;
    for (const player of [...players].sort((a, b) => a.y - b.y)) paintPlayer(player, selected);
    ctx.fillStyle = '#fcfcf2';
    ctx.strokeStyle = '#1b2930';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(ball.x, ball.y - 19 * Math.sin(Math.PI * (ball.throwTime ?? 0) / .48), 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  function tick(now) {
    const dt = last === undefined ? 0 : Math.min(.04, (now - last) / 1000);
    last = now;
    const input = { ...(fieldPointer?.moved ? fieldPointer.vector : touch) };
    for (const key of keys) { input.x += moves[key][0]; input.y += moves[key][1]; }
    const length = Math.max(1, Math.hypot(input.x, input.y));
    const world = portrait.matches ? { x: rotation * input.y, y: -rotation * input.x } : input;
    if (!paused) {
      if (intro > 0) intro = Math.max(0, intro - dt);
      else if (replay) {
        replay.elapsed += dt;
        if (replay.elapsed > replay.frames.length * sampleEvery / .78 + .30) endReplay();
      } else if (goalDelay > 0) {
        goalDelay -= dt;
        if (goalDelay <= 0) {
          replay = { frames: history, elapsed: 0 };
          camera.update(1, { ...history[0], replay: true, portrait: portrait.matches });
          releaseControls();
        }
      } else {
        const recording = !match.state.restart && match.state.pause <= 0;
        match.step(dt, { x: world.x / length, y: world.y / length });
        if (recording) recordFrame(dt);
      }
    }
    const view = replay ? replayView() : match.state;
    const restartLabel = match.state.restart?.label;
    const wide = !replay && intro <= 0 && restartLabel === 'Kick-off';
    if (!paused) camera.update(dt, {
      ...view, wide, replay: Boolean(replay), portrait: portrait.matches, intro: intro / Math.max(1, introDuration),
      setPiece: Boolean(restartLabel && restartLabel !== 'Kick-off'),
    });
    paint(view);
    const { time, score, message, finished, ball } = match.state;
    const restart = match.state.restart;
    const snapshot = {
      introPhase: intro > introDuration * .60 ? 'stadium' : 'lineups',
      minute: Math.floor(90 - time), half: match.state.half, halftime: match.state.halftime,
      halfStats: match.state.halftime ? match.state.stats : null,
      score: [...score], message, goal: match.state.pause > 0 ? match.state.goals.at(-1) : null, cinematic: intro > 0 ? 'intro' : replay ? 'replay' : null,
      possession: ball.owner?.side === human, keeper: match.state.selected.keeper,
      keeperHolding: ball.owner?.side === human && ball.owner.keeper ? match.state.keeperSeconds : null,
      restart: restart ? { label: restart.label, yours: restart.taker.side === human,
        seconds: restart.taker.side === human ? null : Math.max(0, Math.ceil(restart.remaining)) } : null,
    };
    const next = JSON.stringify(snapshot);
    if (hud !== next) { hud = next; onHud(snapshot); }
    if (finished) { onFinish({ score: [...score], stats: match.state.stats, goals: match.state.goals, substitutions: match.state.substitutions }); return; }
    frame = requestAnimationFrame(tick);
  }

  frame = requestAnimationFrame(tick);
  return {
    skipCinematic,
    resumeHalf(number) { releaseControls(); history = []; match.resumeHalf(number); },
    setPaused(value) {
      paused = value;
      last = undefined;
      releaseControls();
    },
    destroy() {
      resize.disconnect();
    controller.abort();
      cancelAnimationFrame(frame);
      releaseControls();
    },
  };
}
