const WIDTH = 1200;
const HEIGHT = 800;

function image(src) {
  return new Promise((resolve, reject) => {
    const value = new Image();
    value.onload = () => resolve(value);
    value.onerror = reject;
    value.src = src;
  });
}

function keyedSprite(bitmap, columns, cropBottom = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.naturalWidth;
  canvas.height = Math.round(bitmap.naturalHeight * cropBottom);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const frameWidth = canvas.width / columns;
  const frameHeight = canvas.height;
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = pixels;
  // The final attacker frame carries a Meta AI stamp in the bottom-right.
  // Clear only that stamp area after cropping the frame strip.
  if (columns === 6 && bitmap.naturalWidth > 2200) {
    const left = Math.floor(canvas.width * 0.88);
    const top = Math.floor(canvas.height * 0.91);
    for (let y = top; y < canvas.height; y++) {
      for (let x = left; x < canvas.width; x++) data[(y * canvas.width + x) * 4 + 3] = 0;
    }
  }
  const total = canvas.width * canvas.height;
  const seen = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  const isBackdrop = p => {
    const i = p * 4;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    return b > 22 && b < 115 && r < 74 && g < 100 && b - r > 14 && b - g > 5;
  };
  const add = p => {
    if (p < 0 || p >= total || seen[p] || !isBackdrop(p)) return;
    seen[p] = 1;
    queue[tail++] = p;
  };
  for (let x = 0; x < canvas.width; x++) {
    add(x);
    add((canvas.height - 1) * canvas.width + x);
  }
  for (let y = 1; y < canvas.height - 1; y++) {
    add(y * canvas.width);
    add(y * canvas.width + canvas.width - 1);
  }
  while (head < tail) {
    const p = queue[head++];
    data[p * 4 + 3] = 0;
    const x = p % canvas.width;
    if (x) add(p - 1);
    if (x + 1 < canvas.width) add(p + 1);
    add(p - canvas.width);
    add(p + canvas.width);
  }
  ctx.putImageData(pixels, 0, 0);

  const bounds = [];
  for (let frame = 0; frame < columns; frame++) {
    const left = Math.floor(frame * frameWidth);
    const right = Math.ceil((frame + 1) * frameWidth);
    let minX = right, minY = frameHeight, maxX = left, maxY = 0;
    for (let y = 0; y < frameHeight; y += 2) {
      for (let x = left; x < right; x += 2) {
        if (data[(y * canvas.width + x) * 4 + 3] > 0) {
          minX = Math.min(minX, x); minY = Math.min(minY, y);
          maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
        }
      }
    }
    bounds.push(minX <= maxX ? { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 } : null);
  }
  return { canvas, frameWidth, bounds };
}

function zonePoint(zone) {
  const col = zone % 3;
  const row = Math.floor(zone / 3);
  return { x: WIDTH * [0.32, 0.5, 0.68][col], y: HEIGHT * (row ? 0.565 : 0.455) };
}

function zoneForPoint(point) {
  const col = point.x < WIDTH * 0.415 ? 0 : point.x > WIDTH * 0.585 ? 2 : 1;
  const row = point.y < HEIGHT * 0.51 ? 0 : 1;
  return row * 3 + col;
}

export async function mountFootballScene(canvas, onFinish = () => {}) {
  const ctx = canvas.getContext('2d');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const base = new Image();
  base.src = '/assets/goal_post.webp';
  const [playerImage, keeperImage, ballImage] = await Promise.all([
    image('/assets/image_387c96972017.webp'),
    image('/assets/keeper.webp'),
    image('/assets/football.webp'),
  ]);
  const player = keyedSprite(playerImage, 6, 0.94);
  const keeper = keyedSprite(keeperImage, 6);
  const ball = keyedSprite(ballImage, 8);
  await new Promise((resolve, reject) => {
    if (base.complete && base.naturalWidth) return resolve();
    base.addEventListener('load', resolve, { once: true });
    base.addEventListener('error', reject, { once: true });
  });

  let play = null;
  let selectedZone = 4;
  let aimPoint = zonePoint(selectedZone);
  let aimEnabled = false;
  let pointerDown = false;
  let idleStart = performance.now();
  let raf = 0;
  const drawSprite = (sprite, frame, x, baseline, height, fallbackWidth, facingLeft = false) => {
    const index = Math.max(0, Math.min(sprite.bounds.length - 1, frame));
    const b = sprite.bounds[index];
    if (!b) return;
    const width = Math.max(height * b.w / b.h, fallbackWidth ?? 0);
    const sx = Math.floor(index * sprite.frameWidth) + b.x - Math.floor(index * sprite.frameWidth);
    if (facingLeft) {
      ctx.save(); ctx.translate(x, 0); ctx.scale(-1, 1);
      ctx.drawImage(sprite.canvas, sx, b.y, b.w, b.h, -width / 2, baseline - height, width, height);
      ctx.restore();
    } else ctx.drawImage(sprite.canvas, sx, b.y, b.w, b.h, x - width / 2, baseline - height, width, height);
  };
  const drawReferee = (x, y, scale, raised) => {
    ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
    ctx.fillStyle = 'rgba(0,0,0,.24)'; ctx.beginPath(); ctx.ellipse(0, 4, 25, 8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#d9a476'; ctx.beginPath(); ctx.arc(0, -92, 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#263b38'; ctx.fillRect(-15, -78, 30, 42);
    ctx.fillStyle = '#d6b84e'; ctx.fillRect(-15, -78, 30, 8);
    ctx.fillStyle = '#20282a'; ctx.fillRect(-14, -38, 28, 21);
    ctx.strokeStyle = '#d9a476'; ctx.lineWidth = 8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-12, -72); ctx.lineTo(raised ? -35 : -26, raised ? -73 : -49); ctx.moveTo(12, -72); ctx.lineTo(raised ? 35 : 28, raised ? -73 : -48); ctx.stroke();
    ctx.strokeStyle = '#e2ded0'; ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(-8, -18); ctx.lineTo(-12, 0); ctx.moveTo(8, -18); ctx.lineTo(13, 0); ctx.stroke();
    ctx.restore();
  };
  const drawBall = (frame, x, y, size) => {
    const i = frame % ball.bounds.length;
    const b = ball.bounds[i];
    if (b) ctx.drawImage(ball.canvas, Math.floor(i * ball.frameWidth) + b.x - Math.floor(i * ball.frameWidth), b.y, b.w, b.h, x - size / 2, y - size / 2, size, size);
  };
  const paint = now => {
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    // Crop off the separate supporter strip at the bottom of the reference art;
    // the pitch and stadium crowd remain, while players sit on the field.
    const sourceHeight = base.naturalHeight * 0.78;
    const sourceWidth = sourceHeight * WIDTH / HEIGHT;
    ctx.drawImage(base, (base.naturalWidth - sourceWidth) / 2, 0, sourceWidth, sourceHeight, 0, 0, WIDTH, HEIGHT);
    const elapsed = now - idleStart;
    const bob = Math.sin(elapsed / 580) * 2;
    let pFrame = 0, gFrame = 0, ballAt = null, flash = false;
    const idleBall = { x: WIDTH * 0.51, y: HEIGHT * 0.91 };
    if (play) {
      const t = Math.min(1, (now - play.started) / play.duration);
      const phase = t < 0.16 ? 0 : t < 0.34 ? 1 : t < 0.5 ? 2 : t < 0.76 ? 3 : 4;
      pFrame = [0, 1, 2, 4, 5][phase];
      const diveFrame = [5, 4, 2][(play.keeperZone ?? 4) % 3];
      gFrame = phase < 2 ? phase : diveFrame;
      const target = play.aim ?? zonePoint(play.zone);
      const start = play.event === 'corner'
        ? { x: WIDTH * (play.attacking ? 0.08 : 0.92), y: HEIGHT * 0.78 }
        : { x: WIDTH * 0.51, y: HEIGHT * 0.91 };
      if (t > 0.36) {
        const flight = Math.min(1, (t - 0.36) / 0.4);
        const eased = 1 - Math.pow(1 - flight, 2);
        ballAt = {
          x: start.x + (target.x - start.x) * eased,
          y: start.y + (target.y - start.y) * eased - Math.sin(flight * Math.PI) * (play.event === 'corner' ? 175 : 105),
          frame: Math.floor(flight * 7),
        };
      } else ballAt = { ...start, frame: 0 };
      flash = t > 0.78 && t < 0.95;
      if (t >= 1 && !play.finished) {
        play.finished = true;
        onFinish(play);
        window.setTimeout(() => { if (play?.finished) play = null; }, 900);
      }
    }
    drawSprite(keeper, gFrame, WIDTH * 0.5, HEIGHT * 0.68, HEIGHT * 0.32, 80);
    const playerBaseX = play?.event === 'corner' && play.attacking ? WIDTH * 0.38 : WIDTH * 0.51;
    const run = play && play.attacking ? Math.min(1, Math.max(0, (now - play.started) / (play.duration * 0.48))) : 0;
    const playerX = playerBaseX - (play?.attacking ? 52 * (1 - run) : 0);
    drawSprite(player, pFrame, playerX, HEIGHT * 0.94 + bob, HEIGHT * 0.48, 100,
      (play?.aim?.x ?? aimPoint.x) < playerBaseX);
    drawReferee(WIDTH * 0.88, HEIGHT * 0.92, 1.15, Boolean(flash && play?.goal));
    if (aimEnabled && !play) {
      const origin = { x: WIDTH * 0.51, y: HEIGHT * 0.91 };
      const target = aimPoint;
      const control = { x: (origin.x + target.x) / 2, y: Math.min(origin.y, target.y) - 115 };
      ctx.save();
      ctx.strokeStyle = 'rgba(201,255,0,.92)'; ctx.lineWidth = 5; ctx.setLineDash([15, 11]);
      ctx.beginPath(); ctx.moveTo(origin.x, origin.y); ctx.quadraticCurveTo(control.x, control.y, target.x, target.y); ctx.stroke();
      ctx.setLineDash([]); ctx.fillStyle = '#c9ff00'; ctx.strokeStyle = '#07111b'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(target.x, target.y, 17, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(target.x - 10, target.y - 27); ctx.lineTo(target.x, target.y - 40); ctx.lineTo(target.x + 10, target.y - 27); ctx.stroke();
      ctx.restore();
    } else if (!play) {
      const mark = zonePoint(selectedZone);
      ctx.save(); ctx.strokeStyle = 'rgba(201,255,0,.92)'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.ellipse(mark.x, mark.y, 38, 26, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }
    const point = ballAt ?? idleBall;
    drawBall(ballAt?.frame ?? Math.floor(elapsed / 160), point.x, point.y, ballAt ? 48 - (ballAt.frame * 3) : 46);
    if (play && flash) {
      ctx.save(); ctx.fillStyle = 'rgba(4,12,20,.78)'; ctx.strokeStyle = play.goal ? '#c9ff00' : '#f7f1df'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.roundRect(WIDTH * 0.34, HEIGHT * 0.1, WIDTH * 0.32, 88, 18); ctx.fill(); ctx.stroke();
      ctx.fillStyle = play.goal ? '#c9ff00' : '#fff'; ctx.font = '900 46px system-ui'; ctx.textAlign = 'center';
      ctx.fillText(play.goal ? 'GOAL' : 'SAVED', WIDTH * 0.5, HEIGHT * 0.1 + 58); ctx.restore();
    }
    raf = requestAnimationFrame(paint);
  };
  const aimFromPointer = event => {
    const rect = canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width * WIDTH;
    const y = (event.clientY - rect.top) / rect.height * HEIGHT;
    aimPoint = {
      x: Math.max(WIDTH * 0.285, Math.min(WIDTH * 0.715, x)),
      y: Math.max(HEIGHT * 0.405, Math.min(HEIGHT * 0.59, y)),
    };
  };
  const onPointerDown = event => {
    if (!aimEnabled || play) return;
    pointerDown = true;
    canvas.setPointerCapture?.(event.pointerId);
    aimFromPointer(event);
    event.preventDefault();
  };
  const onPointerMove = event => { if (aimEnabled && pointerDown && !play) aimFromPointer(event); };
  const onPointerUp = () => { pointerDown = false; };
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  raf = requestAnimationFrame(paint);
  return {
    selectZone(zone) { selectedZone = zone; },
    setAimEnabled(value) { aimEnabled = Boolean(value); pointerDown = false; },
    getAim() { return { ...aimPoint, zone: zoneForPoint(aimPoint) }; },
    playAction(action) { aimEnabled = false; play = { ...action, started: performance.now(), duration: 2600, finished: false }; },
    destroy() {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
    },
  };
}
