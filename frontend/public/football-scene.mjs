import { createPenaltyView } from './penalty-3d.mjs';
import { drawFootballRun } from './football-motion.mjs';
import { goalBounds, shotBounds, placementBounds, goalZone, inside, zoneCenter, kickTimeline, ballAtPhase, glovesAtPhase, diveProgress, readyGloves, isGroundShot, kickArrival, isStandingReach } from './kick-geometry.mjs';

const WIDTH = 1200;
const HEIGHT = 800;
// Map the existing game-space goal to the inside of the wide stadium goal.
const LANDSCAPE = { left: .20, top: .265, width: .60, height: .60 * 1.5 / 2.1 };
const PORTRAIT = { left: .20, top: .16, width: .60, height: .60 * 1.5 / 1.55 };
function cameraFor(view) {
  return {
    x: (.261 - .12 * .62 - view.left) / view.width,
    y: (.349 - .31 * .425 - view.top) / view.height,
    sx: .62 / view.width,
    sy: .425 / view.height,
  };
}
const START_BALL = { x: WIDTH * 0.41, y: HEIGHT * 0.91 };
const { contact: CONTACT } = kickTimeline;

const MOTION_FRAME_COUNT = 36;
const MOTION_COLUMNS = 6;
const FRAME_SIZE = 256;
const CATCH_SEQUENCE_MS = 1150;
const SHOT_RESULT_MS = 1650;

// Approximate glove positions in the keeper atlas, from ready stance to landing.
const gloveAnchors = [[.50, .55], [.76, .51], [.89, .32], [.93, .31], [.94, .54]];
function gloveAnchor(pose, flip) {
  const position = pose * (gloveAnchors.length - 1);
  const index = Math.min(gloveAnchors.length - 2, Math.floor(position));
  const [x, y] = gloveAnchors[index];
  const [nextX, nextY] = gloveAnchors[index + 1];
  const blend = position - index;
  const left = x + (nextX - x) * blend;
  return { x: flip ? 1 - left : left, y: y + (nextY - y) * blend };
}

function flightPoint(start, target, t, speed = 1) {
  const aim = normalizedPoint(target);
  return toCanvasPoint(ballAtPhase(normalizedPoint(start), aim, CONTACT + t * (kickArrival(aim, speed) - CONTACT), speed));
}

function image(src) {
  return new Promise((resolve, reject) => {
    const value = new Image();
    value.onload = () => resolve(value);
    value.onerror = reject;
    value.src = src;
  });
}

function pointZone(point) {
  return goalZone(normalizedPoint(point));
}

function zonePoint(zone) {
  return toCanvasPoint(zoneCenter(zone));
}

function normalizedPoint(point) {
  return { x: point.x / WIDTH, y: point.y / HEIGHT };
}

function toCanvasPoint(point, fallback) {
  return point && Number.isFinite(point.x) && Number.isFinite(point.y)
    ? { x: point.x * WIDTH, y: point.y * HEIGHT }
    : fallback;
}

// Each horizontal frame keeps its full source rectangle. Only the connected
// navy backdrop is keyed away, with a soft edge so the kit does not get clipped.
function cutoutStrip(bitmap, columns) {
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.naturalWidth;
  canvas.height = bitmap.naturalHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = pixels;
  const total = canvas.width * canvas.height;
  const seen = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0, tail = 0;
  const backdrop = p => {
    const i = p * 4;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    return b > 20 && b < 135 && r < 90 && g < 115 && b - r > 12 && b - g > 3;
  };
  const enqueue = p => {
    if (p < 0 || p >= total || seen[p] || !backdrop(p)) return;
    seen[p] = 1;
    queue[tail++] = p;
  };
  for (let x = 0; x < canvas.width; x++) {
    enqueue(x);
    enqueue((canvas.height - 1) * canvas.width + x);
  }
  for (let y = 1; y < canvas.height - 1; y++) {
    enqueue(y * canvas.width);
    enqueue(y * canvas.width + canvas.width - 1);
  }
  while (head < tail) {
    const p = queue[head++];
    data[p * 4 + 3] = 0;
    const x = p % canvas.width;
    if (x) enqueue(p - 1);
    if (x + 1 < canvas.width) enqueue(p + 1);
    enqueue(p - canvas.width);
    enqueue(p + canvas.width);
  }
  ctx.putImageData(pixels, 0, 0);
  const frameWidth = canvas.width / columns;
  const bounds = Array.from({ length: columns }, (_, frame) => {
    const left = Math.floor(frame * frameWidth), right = Math.ceil((frame + 1) * frameWidth);
    let minX = right, minY = canvas.height, maxX = left, maxY = -1;
    for (let y = 0; y < canvas.height; y += 2) {
      for (let x = left; x < right; x += 2) {
        if (data[(y * canvas.width + x) * 4 + 3] > 8) {
          minX = Math.min(minX, x); minY = Math.min(minY, y);
          maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
        }
      }
    }
    return maxY >= minY ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 } : null;
  });
  return { canvas, frameWidth, frameHeight: canvas.height, columns, bounds };
}

export async function mountFootballScene(canvas, onFinish = () => {}, onInput = () => {}, onResult = () => {}, actionSpeed = () => 1, onCue = () => {}) {
  const ctx = canvas.getContext('2d');
  const portrait = window.matchMedia('(max-width:600px) and (orientation:portrait)');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const [stadium, playerImage, keeperImage, ballImage] = await Promise.all([
    image('/assets/wide-stadium.png'),
    image('/assets/shooter-motion.webp'),
    image('/assets/keeper-motion.webp'),
    image('/assets/football.webp'),
  ]);
  const ballFrames = cutoutStrip(ballImage, 8);

  let inputMode = 'disabled';
  let pausedAt = null;
  let inputHandler = onInput;
  let ballPosition = { ...START_BALL };
  let gesture = null;
  let play = null;
  let raf = 0;
  const idleStart = performance.now();
  let keyboardZone = null;

  function frameBounds(strip, frame) {
    return strip.bounds[Math.max(0, Math.min(strip.columns - 1, frame))];
  }

  function drawMotion(atlas, t, x, y, size, flip = false) {
    const frame = Math.round(Math.max(0, Math.min(1, t)) * (MOTION_FRAME_COUNT - 1));
    const sx = (frame % MOTION_COLUMNS) * FRAME_SIZE;
    const sy = Math.floor(frame / MOTION_COLUMNS) * FRAME_SIZE;
    ctx.save();
    if (flip) {
      ctx.translate(x + size, y);
      ctx.scale(-1, 1);
      ctx.drawImage(atlas, sx, sy, FRAME_SIZE, FRAME_SIZE, 0, 0, size, size);
    } else {
      ctx.drawImage(atlas, sx, sy, FRAME_SIZE, FRAME_SIZE, x, y, size, size);
    }
    ctx.restore();
  }

  function drawBall(frame, point, size) {
    const source = frameBounds(ballFrames, frame % ballFrames.columns);
    if (!source) return;
    ctx.drawImage(ballFrames.canvas, source.x, source.y, source.width, source.height,
      point.x - size / 2, point.y - size / 2, size, size);
  }

  function shotSurface(point) {
    return inside(normalizedPoint(point), shotBounds);
  }

  function nearGoal(point) {
    return inside(normalizedPoint(point), {
      left: goalBounds.left - .06, right: goalBounds.right + .06,
      top: goalBounds.top - .06, bottom: goalBounds.bottom + .05,
    });
  }

  function keeperTarget(point) {
    return {
      x: Math.max(goalBounds.left * WIDTH, Math.min(goalBounds.right * WIDTH, point.x)),
      y: Math.max(goalBounds.top * HEIGHT, Math.min(goalBounds.bottom * HEIGHT, point.y)),
    };
  }

  function localPoint(event) {
    const rect = canvas.getBoundingClientRect();
    const CAMERA = cameraFor(portrait.matches ? PORTRAIT : LANDSCAPE);
    return {
      x: ((event.clientX - rect.left) / rect.width - CAMERA.x) / CAMERA.sx * WIDTH,
      y: ((event.clientY - rect.top) / rect.height - CAMERA.y) / CAMERA.sy * HEIGHT,
    };
  }

  function emitShot(target) {
    const detail = {
      type: 'shot', zone: pointZone(target), speed: actionSpeed('shot'),
      ball: normalizedPoint(ballPosition), aim: normalizedPoint(target),
    };
    inputMode = 'disabled';
    gesture = null;
    inputHandler(detail);
  }

  function emitDive(target, force = 1) {
    const detail = { type: 'dive', zone: pointZone(target), aim: normalizedPoint(target), force, speed: actionSpeed('dive') };
    inputMode = 'disabled';
    gesture = null;
    if (play?.chooseDive) {
      play.diveAim = detail.aim;
      play.diveForce = force;
      play.diveSpeed = detail.speed;
      play.localDiveAt = (performance.now() - play.started) / play.duration;
    }
    else {
      if (play?.live) {
        play.previewDive = {
          aim: detail.aim, force, speed: detail.speed, at: (performance.now() - play.started) / play.duration,
        };
      }
      inputHandler(detail);
    }
  }

  function pointerDown(event) {
    if (pausedAt !== null || inputMode === 'disabled' || gesture || event.button !== 0) return;
    const point = localPoint(event);
    if (inputMode === 'shoot') {
      const dx = point.x - ballPosition.x, dy = point.y - ballPosition.y;
      if (Math.hypot(dx, dy) < 72 && point.y > HEIGHT * .855) {
        gesture = { kind: 'ball', pointer: event.pointerId, offsetX: dx, offsetY: dy, start: ballPosition };
      } else if (shotSurface(point)) {
        gesture = { kind: 'shot-aim', pointer: event.pointerId, target: point };
      }
    } else if (inputMode === 'keeper' && nearGoal(point)) {
      gesture = { kind: 'keeper-aim', pointer: event.pointerId, target: keeperTarget(point), start: point, started: performance.now() };
    }
    if (gesture) {
      canvas.setPointerCapture?.(event.pointerId);
      event.preventDefault();
    }
  }

  function pointerMove(event) {
    if (!gesture || gesture.pointer !== event.pointerId) return;
    const point = localPoint(event);
    if (gesture.kind === 'ball' && shotSurface(point)) {
      ballPosition = gesture.start;
      gesture = { kind: 'ball-swipe', pointer: event.pointerId, target: point };
    } else if (gesture.kind === 'ball') {
      ballPosition = {
        x: Math.max(WIDTH * placementBounds.left, Math.min(WIDTH * placementBounds.right, point.x - gesture.offsetX)),
        y: Math.max(HEIGHT * placementBounds.top, Math.min(HEIGHT * placementBounds.bottom, point.y - gesture.offsetY)),
      };
    } else if (gesture.kind === 'keeper-aim') {
      gesture.target = keeperTarget(point);
    } else if (shotSurface(point)) gesture.target = point;
    event.preventDefault();
  }

  function finishDiveGesture(current) {
    const distance = Math.hypot((current.target.x - current.start.x) / WIDTH, (current.target.y - current.start.y) / HEIGHT);
    const seconds = Math.max(.05, (performance.now() - current.started) / 1000);
    const force = distance < .025 ? 1 : Math.min(1, .4 + distance / seconds * .48);
    emitDive(current.target, force);
  }

  function pointerUp(event) {
    if (!gesture || gesture.pointer !== event.pointerId) return;
    const current = gesture;
    const point = localPoint(event);
    if (current.kind === 'ball' || current.kind === 'ball-swipe') {
      if (shotSurface(point)) emitShot(point);
      else gesture = null;
    } else if (current.kind === 'shot-aim') {
      if (shotSurface(point)) current.target = point;
      emitShot(current.target);
    } else if (current.kind === 'keeper-aim') {
      current.target = keeperTarget(point);
      finishDiveGesture(current);
    } else gesture = null;
    event.preventDefault();
  }

  function pointerCancel(event) {
    if (gesture?.pointer === event.pointerId) gesture = null;
  }
  function keyDown(event) {
    if (pausedAt !== null || inputMode === 'disabled' || gesture) return;
    const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 };
    if (event.key in steps) {
      keyboardZone = Math.max(0, Math.min(5, (keyboardZone ?? 4) + steps[event.key]));
    } else if (event.key === 'Enter' || event.key === ' ') {
      const target = zonePoint(keyboardZone ?? 4);
      if (inputMode === 'shoot') emitShot(target);
      else emitDive(target);
    } else return;
    event.preventDefault();
  }
  canvas.addEventListener('keydown', keyDown);
  canvas.addEventListener('lostpointercapture', pointerCancel);
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', pointerDown);
  canvas.addEventListener('pointermove', pointerMove);
  canvas.addEventListener('pointerup', pointerUp);
  canvas.addEventListener('pointercancel', pointerCancel);

  const surface = document.createElement('canvas');
  surface.className = 'penalty-webgl';
  surface.setAttribute('aria-hidden', 'true');
  surface.hidden = true;
  canvas.before(surface);
  let renderer;
  let attempted = false;
  let destroyed = false;
  let webglLost = false;
  surface.addEventListener('webglcontextlost', () => {
    webglLost = true;
    surface.hidden = true;
  });
  surface.addEventListener('webglcontextrestored', () => {
    webglLost = false;
    surface.hidden = false;
  });

  function startRenderer() {
    attempted = true;
    surface.hidden = false;
    createPenaltyView(surface).then(view => {
      if (destroyed) view.dispose();
      else renderer = view;
    }).catch(() => { surface.hidden = true; });
  }

  function paint(now) {
    if (!canvas.offsetWidth || !canvas.offsetHeight || pausedAt !== null) {
      raf = requestAnimationFrame(paint);
      return;
    }
    if (!attempted) startRenderer();
    const use3D = renderer && !webglLost;
    const view = portrait.matches ? PORTRAIT : LANDSCAPE;
    const CAMERA = cameraFor(view);
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    if (!use3D) ctx.drawImage(stadium, -WIDTH * view.left / view.width, -HEIGHT * view.top / view.height, WIDTH / view.width, HEIGHT / view.height);
    ctx.save();
    ctx.transform(CAMERA.sx, 0, 0, CAMERA.sy, WIDTH * CAMERA.x, HEIGHT * CAMERA.y);

    let shooterPose;
    let keeperTime = 0;
    let keeperReach;
    let standingReaction = 0;
    let keeperLook = 0;
    let keeperFlip = false;
    let ballAt = ballPosition;
    let holdingBall = false;
    let ballSize = 50;
    const keeperSize = HEIGHT * .37;
    const ready = toCanvasPoint(readyGloves);
    let keeperLeft = ready.x - keeperSize * .50;
    let keeperTop = ready.y - keeperSize * .55;

    if (play) {
      const elapsed = (now - play.started) / play.duration;
      const aim = play.aim && normalizedPoint(play.aim);
      const arrival = kickArrival(aim, play.shotSpeed);
      const t = Math.max(0, Math.min(play.live && !play.outcome ? arrival : 1, elapsed));
      if (play.chooseDive && t >= arrival && gesture?.kind === 'keeper-aim') {
        finishDiveGesture(gesture);
      }
      if (play.chooseDive && t >= CONTACT && (play.diveAim || t >= arrival)) {
        const heldCenter = !play.diveAim;
        const diveAim = play.diveAim ?? zoneCenter(4);
        const diveAt = play.localDiveAt ?? Infinity;
        const result = play.chooseDive(diveAim, diveAt, play.diveForce, play.diveSpeed);
        Object.assign(play, { diveAim, ...result, goal: result.outcome === 'goal', heldCenter, diveAt, chooseDive: null });
        inputMode = 'disabled';
        gesture = null;
      }
      const start = play.ball;
      const target = play.aim ?? zonePoint(4);
      const size = HEIGHT * .34;
      const run = Math.min(1, t / CONTACT);
      const contactLeft = start.x - 23 - size * .915;
      const contactTop = start.y - size * .817;
      const lowerEdge = HEIGHT * (1 - CAMERA.y) / CAMERA.sy;
      const fromLeft = Math.max(-size, contactLeft - size * .85);
      const x = fromLeft + (contactLeft - fromLeft) * run;
      const y = lowerEdge + (contactTop - lowerEdge) * run;
      if (elapsed >= 0 && t < .97) shooterPose = { x: x + size * .57, y: y + size * .94, progress: run, phase: t, contact: t >= CONTACT * .87, kick: Math.max(0, Math.min(1, (t - CONTACT + .075) / .15)),
        strikeX: start.x, strikeY: start.y };
      if (!use3D) {
      ctx.save();
      ctx.globalAlpha = elapsed < 0 ? 0 : Math.min(1, (1 - t) / .15);
      const runBlend = Math.max(0, Math.min(1, (CONTACT * .72 - t) / (CONTACT * .15)));
      const opacity = ctx.globalAlpha;
      if (runBlend > 0) {
        const travel = Math.hypot(contactLeft - fromLeft, contactTop - lowerEdge);
        ctx.globalAlpha = opacity * runBlend;
        drawFootballRun(ctx, playerImage, {
          x: x + size * .56, y: y + size * .95, height: size * .91,
          distance: travel * run, dx: contactLeft - fromLeft, dy: contactTop - lowerEdge, sock: '#e2ab27',
        });
      }
      if (runBlend < 1) {
        ctx.globalAlpha = opacity * (1 - runBlend);
        drawMotion(playerImage, t, x + Math.max(0, t - CONTACT) * 35, y, size);
      }
      ctx.restore();
      }

      const diveZone = play.keeperZone ?? 4;
      const selected = play.diveAim ?? play.previewDive?.aim ?? zoneCenter(diveZone);
      const diveAt = play.diveAt ?? play.previewDive?.at ?? (play.live || play.timed ? Infinity : CONTACT);
      const force = play.diveForce ?? play.previewDive?.force ?? 1;
      const impact = play.impactPhase ?? arrival;
      if (t >= CONTACT && !play.contactPlayed) {
        play.contactPlayed = true;
        onCue('kick');
      }
      if (play.outcome && t >= impact && !play.impactPlayed) {
        play.impactPlayed = true;
        onCue(play.outcome);
      }
      const madeSave = play.outcome === 'caught' || play.outcome === 'saved';
      const clock = madeSave ? Math.min(t, impact) : t;
      const dive = diveProgress(diveAt, clock, force, play.diveSpeed ?? play.previewDive?.speed);
      const glove = glovesAtPhase(selected, diveAt, clock, force, play.diveSpeed ?? play.previewDive?.speed);
      const movingGlove = toCanvasPoint(glove);
      keeperReach = movingGlove;
      const strike = toCanvasPoint(ballAtPhase(normalizedPoint(start), normalizedPoint(target), impact, play.shotSpeed));
      const flightEnd = play.live && !play.aim ? CONTACT : clock;
      const flight = Math.max(0, Math.min(1, (flightEnd - CONTACT) / (arrival - CONTACT)));
      const reaching = !isStandingReach(selected);
      const lowDive = reaching && isGroundShot(selected);
      if (madeSave && (!reaching || dive === 0)) {
        const age = (elapsed - impact) * play.duration;
        const brace = Math.max(0, 1 - Math.abs(age - 35) / 150);
        const hold = play.outcome === 'caught' && age >= 0 ? .22 * Math.max(0, 1 - age / 540) : 0;
        standingReaction = Math.max(brace, hold);
      }
      keeperTime = reaching ? Math.min(1, dive * (lowDive ? 1 : .52 + .29 * force)) : 0;
      keeperFlip = reaching && selected.x < readyGloves.x;
      const anchor = gloveAnchor(keeperTime, keeperFlip);
      keeperLeft = movingGlove.x - keeperSize * anchor.x;
      keeperTop = movingGlove.y - keeperSize * anchor.y;
      ballAt = flightPoint(start, target, flight, play.shotSpeed);
      if (aim && t >= CONTACT) {
        keeperLook = Math.max(-1, Math.min(1, (ballAt.x - ready.x) / (WIDTH * .16))) * Math.min(1, flight * 5);
      }
      ballSize -= 32 * flight;
      if (play.outcome === 'caught' && t >= impact) {
        const catchAge = (elapsed - impact) * play.duration;
        const settle = Math.min(1, catchAge / 110);
        const landing = reaching && !lowDive ? dive * Math.min(1, catchAge / 270) * HEIGHT * .045 : 0;
        keeperTop += landing;
        const held = { x: movingGlove.x, y: movingGlove.y + landing };
        const roll = Math.max(0, Math.min(1, (catchAge - 540) / (CATCH_SEQUENCE_MS - 540)));
        const exit = HEIGHT * (1 - CAMERA.y) / CAMERA.sy + 95;
        const travel = roll * (2 - roll);
        holdingBall = roll === 0;
        ballAt = {
          x: strike.x + (held.x - strike.x) * settle + (WIDTH * .5 - held.x) * travel,
          y: strike.y + (held.y - strike.y) * settle + (exit - held.y) * travel,
        };
        ballSize += 23 * travel;
      }
      if (play.outcome === 'saved' && t > impact) {
        const rebound = (t - impact) / (1 - impact);
        ballAt.x += (start.x < target.x ? 85 : -85) * rebound;
        ballAt.y += 65 * rebound;
      }
      if ((play.outcome === 'wide' || play.outcome === 'over') && t > arrival) {
        const out = (t - arrival) / (1 - arrival);
        ballAt.x += (target.x - start.x) * out * .22;
        ballAt.y += (target.y - start.y) * out * .18;
      }
      const end = play.outcome === 'caught' ? Math.max(1, impact + CATCH_SEQUENCE_MS / play.duration) : 1;
      if (play.outcome && elapsed >= end && play.resultShownAt === undefined) {
        play.resultShownAt = now;
        onResult(play);
      }
      if (now - play.resultShownAt >= SHOT_RESULT_MS) {
        const finished = play;
        play = null;
        ballPosition = { ...START_BALL };
        onResult(null);
        onFinish(finished);
      }
    }

    // The goalkeeper stays in goal during selection; the shooter is absent until
    // a shot is committed, then enters from below the visible field.
    if (!use3D && keeperTime === 0) {
      // Extend the ready pose above the gloves while preserving the hands and feet.
      const gloveRow = Math.round(FRAME_SIZE * gloveAnchors[0][1]);
      const upper = keeperSize * gloveRow / FRAME_SIZE;
      const extra = upper * (.27 - .35 * standingReaction);
      ctx.save();
      const lean = -.20 * keeperLook;
      ctx.transform(1, 0, lean, 1, -lean * (keeperTop + upper), 0);
      ctx.drawImage(keeperImage, 0, 0, FRAME_SIZE, gloveRow,
        keeperLeft, keeperTop - extra, keeperSize, upper + extra);
      ctx.restore();
      ctx.drawImage(keeperImage, 0, gloveRow, FRAME_SIZE, FRAME_SIZE - gloveRow,
        keeperLeft, keeperTop + upper, keeperSize, keeperSize - upper);
    } else if (!use3D) {
      drawMotion(keeperImage, keeperTime, keeperLeft, keeperTop, keeperSize, keeperFlip);
    }

    if (play?.showTarget && play.chooseDive && now - play.started >= play.duration * CONTACT) {
      ctx.save();
      ctx.strokeStyle = '#c9ff00';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(play.aim.x, play.aim.y, 21, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (!play && (gesture?.kind === 'shot-aim' || gesture?.kind === 'ball-swipe')) {
      const target = gesture.target;
      ctx.save(); ctx.strokeStyle = 'rgba(201,255,0,.95)'; ctx.lineWidth = 5; ctx.setLineDash([14, 10]);
      ctx.beginPath();
      ctx.moveTo(ballPosition.x, ballPosition.y);
      for (let step = 1; step <= 20; step++) {
        const point = flightPoint(ballPosition, target, step / 20);
        ctx.lineTo(point.x, point.y);
      }
      ctx.stroke();
      ctx.setLineDash([]); ctx.fillStyle = '#c9ff00'; ctx.strokeStyle = '#07111b'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(target.x, target.y, 15, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.restore();
    } else if (gesture?.kind === 'keeper-aim') {
      ctx.save(); ctx.strokeStyle = '#c9ff00'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(gesture.target.x, gesture.target.y, 22, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }

    if (keyboardZone !== null && inputMode !== 'disabled' && !gesture) {
      const point = zonePoint(keyboardZone);
      ctx.save(); ctx.strokeStyle = '#c9ff00'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(point.x, point.y, 20, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }
    if (!play && inputMode === 'shoot') {
      const pulse = 1 + Math.sin((now - idleStart) / 360) * 0.08;
      ctx.save(); ctx.strokeStyle = 'rgba(201,255,0,.55)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(ballPosition.x, ballPosition.y, 35 * pulse, 20 * pulse, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }
    const spin = play && !holdingBall ? Math.max(0, (now - play.started - play.duration * CONTACT) / 55) : 0;
    if (use3D) {
      const x = value => CAMERA.x + value * CAMERA.sx / WIDTH;
      const y = value => CAMERA.y + value * CAMERA.sy / HEIGHT;
      const tl = toCanvasPoint({ x: goalBounds.left, y: goalBounds.top });
      const br = toCanvasPoint({ x: goalBounds.right, y: goalBounds.bottom });
      renderer.draw({
        bounds: [x(tl.x), y(tl.y), x(br.x), y(br.y)],
        keeperPose: { x: x(keeperLeft + keeperSize * .5), y: y(keeperTop + keeperSize * .55),
          side: keeperFlip ? -1 : 1, dive: keeperTime, look: keeperLook,
          reach: keeperReach && { x: x(keeperReach.x), y: y(keeperReach.y) } },
        ballPose: { x: x(ballAt.x), y: y(ballAt.y), held: holdingBall, size: ballSize * CAMERA.sy / HEIGHT,
          near: Math.max(0, Math.min(1, (ballSize - 18) / 32)), spin },
        shooterPose: shooterPose && { ...shooterPose, x: x(shooterPose.x), y: y(shooterPose.y), strikeX: x(shooterPose.strikeX), strikeY: y(shooterPose.strikeY) },
      });
    } else drawBall(Math.floor(spin), ballAt, ballSize);

    ctx.restore();
    raf = requestAnimationFrame(paint);
  }

  raf = requestAnimationFrame(paint);
  return {
    setInputMode(mode, handler = inputHandler) {
      inputHandler = handler;
      if (inputMode === mode) return;
      if (mode === 'keeper' && play?.live) play.previewDive = null;
      inputMode = mode;
      gesture = null;
      keyboardZone = null;
    },
    setPaused(value) {
      if (value && pausedAt === null) {
        pausedAt = performance.now();
        gesture = null;
      } else if (!value && pausedAt !== null) {
        if (play) {
          const delay = performance.now() - pausedAt;
          play.started += delay;
          if (play.resultShownAt !== undefined) play.resultShownAt += delay;
        }
        pausedAt = null;
      }
    },
    reset() {
      pausedAt = null;
      onResult(null);
      ballPosition = { ...START_BALL };
      play = null;
      gesture = null;
    },
    playAction(action) {
      const start = toCanvasPoint(action.ball, { ...START_BALL });
      const target = toCanvasPoint(action.aim, zonePoint(action.zone ?? 4));
      ballPosition = start;
      inputMode = action.chooseDive ? 'keeper' : 'disabled';
      keyboardZone = null;
      gesture = null;
      play = {
        ...action, timed: action.impactPhase !== undefined, outcome: action.outcome ?? (action.goal ? 'goal' : action.chooseDive ? null : 'saved'),
        ball: start, aim: target,
        started: performance.now(), duration: (action.showTarget ? 3500 : action.chooseDive || isGroundShot(normalizedPoint(target)) ? kickTimeline.duration : 1550) / (action.pace ?? 1),
      };
    },
    showLiveKick(kick, canDive) {
      if (play?.live !== kick.startsAt) {
        play = {
          live: kick.startsAt, started: performance.now() + kick.startsAt - kick.serverNow,
          duration: kickTimeline.duration, ball: toCanvasPoint(kick.ball, START_BALL),
        };
      }
      if (kick.aim) {
        play.aim = toCanvasPoint(kick.aim);
        play.shotSpeed = kick.shotSpeed;
      }
      if (kick.visibleDive) {
        play.previewDive = null;
        play.diveAim = kick.visibleDive.aim;
        play.diveAt = kick.visibleDive.diveAt;
        play.diveForce = kick.visibleDive.force;
        play.diveSpeed = kick.visibleDive.speed;
      }
      this.setInputMode(canDive && !kick.diveLocked ? 'keeper' : 'disabled');
    },
    finishLiveKick(kick) {
      if (play?.live !== kick.startsAt) return false;
      Object.assign(play, {
        previewDive: null, shotSpeed: kick.shotSpeed, diveSpeed: kick.diveSpeed,
        aim: toCanvasPoint(kick.aim), diveAim: kick.diveAim, diveAt: kick.diveAt, diveForce: kick.diveForce,
        impactPhase: kick.impactPhase, outcome: kick.outcome, goal: kick.goal, resultCard: kick.resultCard,
      });
      this.setInputMode('disabled');
      return true;
    },
    destroy() {
      destroyed = true;
      renderer?.dispose();
      surface.remove();
      cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', pointerDown);
      canvas.removeEventListener('pointermove', pointerMove);
      canvas.removeEventListener('pointerup', pointerUp);
      canvas.removeEventListener('pointercancel', pointerCancel);
      canvas.removeEventListener('lostpointercapture', pointerCancel);
      canvas.removeEventListener('keydown', keyDown);
    },
  };
}
