export const friendlyTeams = [
  { name: 'Lagos Comets', shirt: '#d7ff42', trim: '#202b0e' },
  { name: 'Benin Falcons', shirt: '#4bcfff', trim: '#103855' },
];

const WIDTH = 960;
const HEIGHT = 560;
const bounds = { left: 40, right: 920, top: 40, bottom: 520 };
const goalTop = 215;
const goalBottom = 345;
const middle = { x: WIDTH / 2, y: HEIGHT / 2 };
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const direction = side => side === 0 ? 1 : -1;
const goalX = side => side === 0 ? bounds.right : bounds.left;
const BALL_RADIUS = 5.5;
const inOwnHalf = (side, x) => (x - middle.x) * direction(side) < 0;
const inPenaltyArea = (side, { x, y }) =>
  Math.abs(x - goalX(1 - side)) <= 125 && y >= 153 && y <= 407;
const formations = [[.13, .50], [.29, .26], [.40, .52], [.29, .75]];

export function createFriendlyCamera() {
  const camera = { ...middle, zoom: 1 };
  return {
    state: camera,
    update(dt, { ball, selected, wide, replay = false, portrait = false, intro = 0 }) {
      let zoom = wide ? 1 : (portrait ? 1.42 : 1.55);
      if (replay) zoom *= 1.24;
      if (intro > 0) zoom = 1 + intro * 1.06;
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

export function createFriendlyMatch({ human = 0, difficulty = 'normal', onCue = () => {} } = {}) {
  const teams = friendlyTeams.map((_, side) => [
    { side, keeper: true, base: { x: goalX(1 - side) + direction(side) * 18, y: middle.y } },
    ...formations.map(([x, y]) => ({
      side, keeper: false, base: { x: WIDTH * (side === 0 ? x : 1 - x), y: HEIGHT * y },
    })),
  ]);
  const players = teams.flat();
  const ball = { ...middle, vx: 0, vy: 0, owner: null, lastTouch: human, looseFor: 0, shot: false, held: false, needsTouch: false };
  const speed = difficulty === 'easy' ? 124 : difficulty === 'hard' ? 164 : 145;
  const state = { players, ball, score: [0, 0], time: 90, pause: 0, message: '', finished: false, selected: null, restart: null, keeperSeconds: null };
  let actionCooldown = 0;
  let queuedAction;
  let pressing = false;
  let cpuThink = 0;
  let kickoffSide = human;
  let keeperHold = 0;

  function nearest(side, target, excluded) {
    return teams[side].slice(1).filter(player => player !== excluded).reduce((best, player) =>
      !best || distance(player, target) < distance(best, target) ? player : best, null);
  }

  function giveBall(player, held = false) {
    keeperHold = 0;
    ball.held = held;
    ball.needsTouch = false;
    state.keeperSeconds = null;
    ball.owner = player;
    ball.lastTouch = player.side;
    ball.vx = ball.vy = 0;
    ball.shot = false;
    ball.looseFor = 0;
    cpuThink = .34;
    if (player.side === human) state.selected = player;
  }

  function kickoff(side) {
    for (const player of players) {
      Object.assign(player, player.base, { dx: direction(player.side), dy: 0, facing: direction(player.side), stride: 0, motion: 0, kickPose: 0 });
    }
    const striker = teams[side][3];
    Object.assign(striker, { x: middle.x - direction(side) * 13, y: middle.y });
    Object.assign(ball, middle);
    giveBall(striker);
    state.selected = side === human ? striker : nearest(human, ball);
    beginRestart(striker, middle, 'Kick-off');
  }

  function kick(player, target, power, shot = false) {
    const d = Math.max(1, distance(player, target));
    const dx = (target.x - player.x) / d;
    const dy = (target.y - player.y) / d;
    player.dx = dx;
    player.dy = dy;
    if (Math.abs(dx) > .08) player.facing = Math.sign(dx);
    player.kickPose = .28;
    const restart = state.restart;
    const origin = restart ? ball : { x: player.x + dx * 16, y: player.y + dy * 16 };
    Object.assign(ball, {
      x: origin.x, y: origin.y,
      vx: dx * power, vy: dy * power, owner: null, lastTouch: player.side, looseFor: .12, shot,
      held: false, needsTouch: ['Kick-in', 'Indirect free kick', 'Goal clearance'].includes(restart?.label),
    });
    state.restart = null;
    state.keeperSeconds = null;
    state.message = '';
    onCue('kick');
  }

  function pass(player) {
    const candidates = teams[player.side].filter(other => !other.keeper && player !== other);
    const dir = direction(player.side);
    const target = candidates.reduce((best, teammate) => {
      const merit = item => (item.x - player.x) * dir * .42 - distance(player, item)
        + distance(nearest(1 - player.side, item), item) * .36;
      return merit(teammate) > merit(best) ? teammate : best;
    });
    if (player.side === human) state.selected = target;
    kick(player, target, clamp(distance(player, target) * 2.8, 215, 470));
  }

  function shoot(player) {
    const keeper = teams[1 - player.side][0];
    const y = keeper.y > middle.y ? goalTop + 16 : goalBottom - 16;
    kick(player, { x: goalX(player.side), y }, 650, true);
  }

  function selectPlayer(point, radius = 34) {
    if (state.restart || state.pause > 0 || state.finished) return;
    const hitDistance = player => Math.min(distance(player, point), distance(player, {x: point.x, y: point.y + 24}));
    const closest = teams[human].reduce((best, player) =>
      hitDistance(player) < hitDistance(best) ? player : best);
    if (hitDistance(closest) <= radius) state.selected = closest;
  }

  function action(type) {
    if (state.finished || state.pause > 0) return;
    if (state.restart) {
      const { taker, label } = state.restart;
      if (taker.side !== human) return;
      if (type === 'pass') pass(taker);
      else if (type === 'shoot' && ['Penalty', 'Free kick', 'Corner kick'].includes(label)) shoot(taker);
      return;
    }
    if (type === 'keeper') {
      state.selected = state.selected.keeper ? nearest(human, ball) : teams[human][0];
      return;
    }
    if (actionCooldown > 0) {
      queuedAction = type;
      return;
    }
    const player = state.selected;
    if (ball.owner === player) {
      if (type === 'pass') pass(player);
      else if (player.keeper) kick(player, { x: middle.x + direction(human) * 105, y: middle.y }, 570);
      else shoot(player);
    } else if (type === 'shoot' && ball.owner && ball.owner.side !== human && !ball.held
        && distance(player, ball.owner) < (player.keeper ? 36 : 29)) {
      const holder = ball.owner;
      const behind = ((player.x - holder.x) * holder.dx + (player.y - holder.y) * holder.dy) / Math.max(1, distance(player, holder));
      if (!player.keeper && behind < -.58) {
        const penalty = inPenaltyArea(human, holder);
        restart(holder.side, penalty ? goalX(holder.side) - direction(holder.side) * 92 : holder.x,
          penalty ? middle.y : holder.y, penalty ? 'Penalty' : 'Free kick');
      } else {
        giveBall(player, player.keeper && inPenaltyArea(human, ball));
        onCue('saved');
      }
    } else if (type === 'pass') {
      state.selected = ball.owner?.side === human ? ball.owner : nearest(human, ball.owner ?? ball, player);
    }
    actionCooldown = .13;
  }

  function beginRestart(taker, point, label) {
    Object.assign(ball, point);
    state.restart = { taker, label, remaining: 4 };
    state.message = label + ' · ' + friendlyTeams[taker.side].name;
    queuedAction = undefined;
    onCue('turn');
  }

  function restart(side, x, y, label) {
    const taker = label === 'Goal clearance' ? teams[side][0] : nearest(side, { x, y });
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
    giveBall(taker, label === 'Goal clearance');
    beginRestart(taker, point, label);
  }

  function goalClearance(side) {
    restart(side, goalX(1 - side) + direction(side) * 52, middle.y, 'Goal clearance');
  }

  function keeperViolation(side, y) {
    const line = goalX(1 - side) + direction(side) * 125;
    restart(1 - side, line, clamp(y, 153, 407), 'Indirect free kick');
  }

  function stepRestart(dt) {
    const { taker, label } = state.restart;
    state.restart.remaining -= dt;
    if (taker.side !== human && state.restart.remaining <= 3.25) {
      if (['Penalty', 'Free kick'].includes(label)) shoot(taker);
      else pass(taker);
    } else if (taker.side === human && state.restart.remaining <= 0) {
      if (label === 'Kick-in') restart(1 - human, ball.x, ball.y, label);
      else if (label === 'Corner kick') goalClearance(1 - human);
      else if (label === 'Goal clearance') keeperViolation(human, ball.y);
      else pass(taker); // Keep short matches moving at kick-off and free kicks.
    }
  }

  function updateBall(dt) {
    if (ball.owner) {
      ball.x = clamp(ball.owner.x + ball.owner.dx * (ball.held ? 7 : 13), bounds.left, bounds.right);
      ball.y = ball.owner.y + ball.owner.dy * (ball.held ? 7 : 13);

    } else {
      const previousX = ball.x;
      const previousY = ball.y;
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
        const scoringSide = right ? 0 : 1;
        if (!ball.needsTouch && crossingY > goalTop + BALL_RADIUS && crossingY < goalBottom - BALL_RADIUS) {
          state.score[scoringSide]++;
          kickoffSide = 1 - scoringSide;
          state.message = friendlyTeams[scoringSide].name + ' score!';
          state.pause = 1.6;
          queuedAction = undefined;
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
          clamp(ball.y, bounds.top, bounds.bottom), 'Kick-in');
        return;
      }
      if (ball.looseFor <= 0) {
        const receiver = players.map(player => ({
          player,
          gap: distance(player, ball),
          handling: player.keeper && inPenaltyArea(player.side, ball) && ball.lastTouch !== player.side,
        })).filter(({ gap, handling }) => gap < (handling ? 24 : ball.shot ? 12 : 17))
          .sort((a, b) => a.gap - b.gap)[0];
        if (receiver) {
          if (receiver.handling && ball.shot) onCue('caught');
          giveBall(receiver.player, receiver.handling);
        }
      }
    }
  }

  function step(dt, input = { x: 0, y: 0 }) {
    if (state.finished) return;
    if (state.pause > 0) {
      state.pause -= dt;
      if (state.pause <= 0) {
        kickoff(kickoffSide);
      }
      return;
    }
    if (state.restart) {
      stepRestart(dt);
      return;
    }
    if (ball.owner?.keeper && inOwnHalf(ball.owner.side, ball.owner.x)) {
      keeperHold += dt;
      state.keeperSeconds = Math.max(0, Math.ceil(4 - keeperHold));
      if (keeperHold >= 4) {
        keeperViolation(ball.owner.side, ball.y);
        return;
      }
    } else {
      keeperHold = 0;
      state.keeperSeconds = null;
    }
    state.time = Math.max(0, state.time - dt);
    if (state.time === 0) {
      state.finished = true;
      return;
    }

    actionCooldown = Math.max(0, actionCooldown - dt);
    if (actionCooldown === 0 && queuedAction) {
      const next = queuedAction;
      queuedAction = undefined;
      action(next);
    }
    cpuThink -= dt;
    const lastPositions = players.map(({ x, y }) => ({ x, y }));
    const selected = state.selected;
    const manual = Math.hypot(input.x, input.y) > .10;
    const pursue = pressing && !manual && ball.owner?.side !== human;
    const pace = (ball.owner === selected ? 153 : 176) * (pressing && !pursue ? 1.22 : 1);
    const target = pursue ? ball.owner ?? ball : { x: selected.x + input.x * pace * dt, y: selected.y + input.y * pace * dt };
    move(selected, target, pace, dt);
    if (ball.owner === selected && ball.held) {
      const ownLine = goalX(1 - human);
      const farEdge = ownLine + direction(human) * 118;
      selected.x = clamp(selected.x, Math.min(ownLine + direction(human) * 10, farEdge),
        Math.max(ownLine + direction(human) * 10, farEdge));
      selected.y = clamp(selected.y, 160, 400);
    }
    if (pressing && pursue && ball.owner && distance(selected, ball.owner) < (selected.keeper ? 34 : 23)) action('shoot');
    const cpu = 1 - human;
    const chaser = nearest(cpu, ball.owner ?? ball);
    for (const player of players) {
      if (player === selected) continue;
      if (player.keeper) {
        if (ball.owner === player && cpuThink <= 0) pass(player);
        else move(player, { x: player.base.x, y: clamp(ball.y, goalTop + 13, goalBottom - 13) }, speed * .74, dt);
      } else if (ball.owner === player) {
        if (player.side === cpu && Math.abs(goalX(cpu) - player.x) < 200 && cpuThink <= 0) shoot(player);
        else {
          const pressure = distance(nearest(human, player), player) < 47;
          if (player.side === cpu && pressure && cpuThink <= 0) pass(player);
          else if (player.side === cpu) move(player, { x: goalX(cpu), y: middle.y + (player.y - middle.y) * .5 }, speed * .94, dt);
        }
      } else if (player === chaser && ball.owner?.side !== cpu) {
        move(player, ball.owner ?? ball, speed, dt);
        if (ball.owner?.side === human && !ball.held && cpuThink <= 0 && distance(player, ball.owner) < 18) {
          giveBall(player);
        }
      } else {
        const shift = (ball.x - middle.x) * .32;
        move(player, { x: player.base.x + shift, y: player.base.y + (ball.y - middle.y) * .16 }, speed * .70, dt);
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

  kickoff(human);
  return { state, action, selectPlayer, step, setPressing(value) { pressing = value; } };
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

export function mountFriendlyMatch(canvas, stick, { human, difficulty, onCue, onHud, onFinish, buttons, art }) {
  const { athlete, glove, awayAthlete } = art;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const camera = createFriendlyCamera();
  let intro = reducedMotion ? 0 : 1.55;
  let goalDelay = 0;
  let replay;
  let recordingClock = 0;
  let history = [];
  const sampleEvery = .055;
  if (intro) camera.state.zoom = 1.85;
  const match = createFriendlyMatch({ human, difficulty, onCue(name) {
    onCue(name);
    if (name === 'goal' && !reducedMotion && history.length > 1) goalDelay = .72;
  } });
  const ctx = canvas.getContext('2d');
  const portrait = window.matchMedia('(orientation: portrait) and (max-width: 600px)');
  const rotation = human === 0 ? -1 : 1;
  function sizeCanvas() {
    canvas.width = portrait.matches ? HEIGHT : WIDTH;
    canvas.height = portrait.matches ? WIDTH : HEIGHT;
  }
  sizeCanvas();
  const keys = new Set();
  const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
    a: [-1, 0], d: [1, 0], w: [0, -1], s: [0, 1] };
  let pointer;
  let fieldPointer;
  const pressPointers = new Set();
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
      ball: { x: ball.x, y: ball.y, vx: ball.vx, vy: ball.vy },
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
    else if (key === 'shift') match.setPressing(true);
    else if (!event.repeat && key === 'g') match.action('keeper');
    else if (!event.repeat && (key === 'j' || key === 'k' || key === ' ')) match.action(key === 'j' ? 'pass' : 'shoot');
    else return;
    event.preventDefault();
  }, options);
  window.addEventListener('keyup', event => {
    keys.delete(keyName(event));
    if (keyName(event) === 'shift') match.setPressing(pressPointers.size > 0);
  }, options);
  function releaseControls() {
    keys.clear();
    pointer = undefined;
    fieldPointer = undefined;
    pressPointers.clear();
    match.setPressing(false);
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
      if (name === 'pointerup' && !fieldPointer.moved) {
        const radius = clamp(19 * canvas.width / (canvas.clientWidth * camera.state.zoom), 22, 56);
        match.selectPlayer(pitchPoint(event), radius);
      }
      fieldPointer = undefined;
    }, options);
  }

  for (const [type, button] of Object.entries(buttons)) {
    button.addEventListener('pointerdown', event => {
      if (paused || cinematic() || event.button !== 0) return;
      event.preventDefault();
      if (type !== 'press') { match.action(type); return; }
      pressPointers.add(event.pointerId);
      button.setPointerCapture(event.pointerId);
      match.setPressing(true);
    }, options);
    button.addEventListener('click', event => {
      if (!paused && !cinematic() && event.detail === 0 && type !== 'press') match.action(type);
    }, options);
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      button.addEventListener(name, event => {
        if (pressPointers.delete(event.pointerId)) match.setPressing(pressPointers.size > 0);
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
    const frame = player.keeper ? 0 : player.kickPose > 0 ? 16 + Math.floor((.28 - player.kickPose) * 58)
      : player.motion > 10 ? Math.floor(player.stride / 8) % 11 : 35;
    if (image.width > 0) {
      const facing = portrait.matches ? Math.sign(-rotation * player.dy) || player.facing : player.facing;
      if (facing < 0) ctx.scale(-1, 1);
      const height = player.keeper ? 54 : 51;
      ctx.drawImage(image, frame % 6 * 256, Math.floor(frame / 6) * 256, 256, 256, -height / 2, -height + 2, height, height);
    }
    ctx.restore();
  }

  function paint(view) {
    ctx.save();
    const { x, y, zoom } = camera.state;
    ctx.translate(canvas.width / 2, canvas.height / 2);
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
    ctx.beginPath(); ctx.arc(ball.x, ball.y, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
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
      ...view, wide, replay: Boolean(replay), portrait: portrait.matches, intro: intro / 1.55,
    });
    paint(view);
    const { time, score, message, finished, ball } = match.state;
    const restart = match.state.restart;
    const snapshot = {
      seconds: Math.ceil(time), score: [...score], message, cinematic: intro > 0 ? 'intro' : replay ? 'replay' : null,
      possession: ball.owner === match.state.selected, keeper: match.state.selected.keeper,
      keeperHolding: ball.owner?.side === human && ball.owner.keeper ? match.state.keeperSeconds : null,
      restart: restart ? { label: restart.label, yours: restart.taker.side === human,
        seconds: Math.max(0, Math.ceil(restart.remaining)) } : null,
    };
    const next = JSON.stringify(snapshot);
    if (hud !== next) { hud = next; onHud(snapshot); }
    if (finished) { onFinish([...score]); return; }
    frame = requestAnimationFrame(tick);
  }

  frame = requestAnimationFrame(tick);
  return {
    skipCinematic,
    setPaused(value) {
      paused = value;
      last = undefined;
      releaseControls();
    },
    destroy() {
      controller.abort();
      cancelAnimationFrame(frame);
      releaseControls();
    },
  };
}
