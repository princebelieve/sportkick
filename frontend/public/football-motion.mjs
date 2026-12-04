const cycleLength = .86;
const stance = .52;

export function runningFeet(distance, height, effort = 1) {
  const cycle = ((distance / (height * cycleLength)) % 1 + 1) % 1;
  return [cycle, (cycle + .5) % 1].map(phase => {
    if (phase < stance) return { forward: (stance / 2 - phase) * cycleLength * height, lift: 0 };
    const swing = (phase - stance) / (1 - stance);
    const ease = swing * swing * (3 - 2 * swing);
    return {
      forward: (ease - .5) * stance * cycleLength * height,
      lift: Math.sin(Math.PI * swing) * height * .17 * effort,
    };
  });
}

export function drawFootballRun(ctx, atlas, { x, y, height, distance, dx, dy, sock, effort = 1 }) {
  const width = height * .85;
  const feet = runningFeet(distance, height, effort);
  const lateral = Math.abs(dx) > .12 ? Math.sign(dx) : 0;
  const lean = lateral * height * .045 * effort;
  const bob = (feet[0].lift + feet[1].lift) * .19;
  const hipY = -height * .46 - bob;
  const stretch = Math.hypot(dx, dy) || 1;
  ctx.save();
  ctx.translate(x, y);
  ctx.lineCap = 'round';
  function limb(ax, ay, bx, by, thickness, light, dark) {
    const shading = ctx.createLinearGradient(ax - thickness, ay, ax + thickness, ay);
    shading.addColorStop(0, dark);
    shading.addColorStop(.58, light);
    shading.addColorStop(1, dark);
    ctx.strokeStyle = shading;
    ctx.lineWidth = thickness;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  }
  const legs = feet.map(({ forward, lift }, side) => {
    const hipX = (side ? 1 : -1) * width * .075 + lean;
    const footX = (side ? 1 : -1) * width * .09 + forward * dx / stretch;
    const footY = forward * dy / stretch * .56 - lift;
    const kneeX = (hipX + footX) / 2 + lateral * height * (.04 + lift / height * .35);
    const kneeY = (hipY + footY) / 2 - lift * .23;
    return { hipX, footX, footY, kneeX, kneeY };
  }).sort((a, b) => a.footY - b.footY);
  for (const {hipX, footX, footY, kneeX, kneeY} of legs) {
    limb(hipX, hipY, kneeX, kneeY, width * .13, '#85614a', '#382c23');
    limb(hipX, hipY, hipX * .55 + kneeX * .45, hipY * .55 + kneeY * .45, width * .17, '#252930', '#101419');
    limb(kneeX, kneeY, footX, footY, width * .094, sock, '#35434a');
    limb(footX - lateral * width * .025, footY, footX + (lateral || 1) * width * .09, footY,
      width * .075, '#29313a', '#0f1318');
  }
  ctx.translate(lean, -bob);
  if (lateral < 0) ctx.scale(-1, 1);
  const torsoFrame = Math.floor(distance / (height * .13)) % 6;
  ctx.drawImage(atlas, torsoFrame * 256 + 61, 5, 140, 141,
    -width * .30, -height, width * .60, height * .55);
  ctx.restore();
}
