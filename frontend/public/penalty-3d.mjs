import { loadAthletes } from './athlete-model.mjs';
import { loadBabylon, playerRig, stadiumKit } from './stadium-3d.mjs';

export async function createPenaltyView(surface, backdrop = false) {
  const B = await loadBabylon();
  if (!B.Engine.isSupported()) throw new Error('WebGL unavailable');
  const engine = new B.Engine(surface, true, { stencil: false, alpha: false });
  engine.setHardwareScalingLevel(Math.max(1, (window.devicePixelRatio || 1) / 1.25));
  const scene = new B.Scene(engine);
  scene.clearColor = new B.Color4(.06, .11, .20, 1);
  const camera = new B.FreeCamera('penalty camera', new B.Vector3(0, 9, -22), scene);
  camera.setTarget(new B.Vector3(0, 3, 17));
  camera.mode = B.Camera.ORTHOGRAPHIC_CAMERA;
  camera.minZ = .1;
  camera.maxZ = 160;
  new B.HemisphericLight('stadium ambient', new B.Vector3(0, 1, 0), scene).intensity = .94;
  new B.DirectionalLight('floodlights', new B.Vector3(-.40, -1, .35), scene).intensity = .72;

  const kit = stadiumKit(B, scene);
  const { material, box } = kit;
  const turf = kit.mownGrass;
  const white = material('paint and posts', '#edf4e7', .13);
  const ball = B.MeshBuilder.CreateSphere('football', { diameter: 1, segments: 16 }, scene);
  ball.material = white;
  const keeper = playerRig(B, scene, kit, '#349e99', true);
  const shooter = playerRig(B, scene, kit, '#159158');
  loadAthletes(B, scene).then(attach => {
    attach(keeper, backdrop ? '#e9b82e' : '#7652da');
    attach(shooter, '#159158', 3);
  }).catch(error => console.warn('Player model unavailable', error));
  const lightShadow = new B.StandardMaterial('soft athlete shadow', scene);
  lightShadow.disableLighting = true;
  lightShadow.diffuseColor.set(0, 0, 0);
  const shadowTexture = new B.DynamicTexture('soft contact shadow', 64, scene, false);
  const shadowContext = shadowTexture.getContext();
  const softEdge = shadowContext.createRadialGradient(32, 32, 0, 32, 32, 32);
  softEdge.addColorStop(0, 'rgba(0,0,0,.48)');
  softEdge.addColorStop(1, 'rgba(0,0,0,0)');
  shadowContext.fillStyle = softEdge;
  shadowContext.fillRect(0, 0, 64, 64);
  shadowTexture.hasAlpha = true;
  shadowTexture.update();
  lightShadow.opacityTexture = shadowTexture;
  lightShadow.backFaceCulling = false;
  const shadows = [keeper, shooter].map(rig => {
    const shadow = B.MeshBuilder.CreateGround('athlete contact shadow', { width: 2.2, height: 1.25 }, scene);
    shadow.material = lightShadow;
    return { shadow, rig };
  });
  const stadium = new B.TransformNode('pitch height', scene);
  const before = new Set(scene.meshes);
  kit.bowl({ width: 34, depth: 49, centerZ: -4 });
  for (let i = 0; i < 10; i++) box('grass stripe', 35, .12, 5, 0, -.07, -26 + i * 5, turf[i % 2]);
  for (const mesh of scene.meshes) if (!before.has(mesh)) mesh.parent = stadium;
  const left = box('left post', .16, 1, .16, 0, 0, 0, white);
  const right = box('right post', .16, 1, .16, 0, 0, 0, white);
  const bar = box('crossbar', 1, .15, .17, 0, 0, 0, white);
  const line = box('goal line', 1, .016, .12, 0, 0, 0, white);
  const area = [box('box left', .10, .016, 4.6, 0, 0, 0, white),
    box('box right', .10, .016, 4.6, 0, 0, 0, white),
    box('box edge', 1, .016, .11, 0, 0, 0, white)];
  const id = B.Matrix.Identity();
  let net, layoutKey, ground, goalHeight;
  const goalZ = 18;
  const aspect = () => Math.max(.5, surface.clientWidth / Math.max(1, surface.clientHeight));

  function pointAt(x, y, z) {
    const width = engine.getRenderWidth(), height = engine.getRenderHeight();
    const view = camera.getViewMatrix(), projection = camera.getProjectionMatrix();
    const point = (depth) => B.Vector3.Unproject(new B.Vector3(x * width, y * height, depth), width, height, id, view, projection);
    const near = point(0);
    const far = point(1);
    return B.Vector3.Lerp(near, far, (z - near.z) / (far.z - near.z));
  }
  function layout(bounds) {
    const key = [surface.clientWidth, surface.clientHeight, ...bounds].join('/');
    if (key === layoutKey) return;
    layoutKey = key;
    engine.resize();
    camera.orthoTop = 5.4;
    camera.orthoBottom = -5.4;
    camera.orthoRight = 5.4 * aspect();
    camera.orthoLeft = -camera.orthoRight;
    const [l, t, r, b] = bounds;
    const low = pointAt(l, b, goalZ), high = pointAt(r, t, goalZ);
    const width = high.x - low.x, height = high.y - low.y;
    ground = low.y;
    goalHeight = height;
    stadium.position.y = ground;
    for (const [post, x] of [[left, low.x], [right, high.x]]) {
      post.scaling.y = height;
      post.position.set(x, ground + height / 2, goalZ);
    }
    const center = (low.x + high.x) / 2;
    bar.scaling.x = width;
    bar.position.set(center, high.y, goalZ);
    line.scaling.x = 34;
    line.position.set(center, ground + .012, goalZ);
    const areaWidth = width + 5.2;
    area[0].position.set(center - areaWidth / 2, ground + .012, goalZ - 2.3);
    area[1].position.set(center + areaWidth / 2, ground + .012, goalZ - 2.3);
    area[2].scaling.x = areaWidth;
    area[2].position.set(center, ground + .012, goalZ - 4.6);
    net?.dispose();
    const cords = [];
    for (let i = 0; i <= 28; i++) {
      const x = low.x + width * i / 28;
      cords.push([new B.Vector3(x, high.y, goalZ), new B.Vector3(x, ground, goalZ + 2.4)]);
    }
    for (let i = 0; i <= 10; i++) {
      const fraction = i / 10, y = high.y - height * fraction, z = goalZ + 2.4 * fraction;
      cords.push([new B.Vector3(low.x, y, z), new B.Vector3(high.x, y, z)]);
    }
    net = B.MeshBuilder.CreateLineSystem('goal net', { lines: cords }, scene);
    net.color.set(.57, .69, .75);
  }

  function draw({ bounds, keeperPose, ballPose, shooterPose, fixture = false }) {
    if (!surface.clientWidth || !surface.clientHeight) return;
    layout(bounds);
    const k = pointAt(keeperPose.x, keeperPose.y, goalZ - .3);
    keeper.root.position.set(k.x, ground + keeperPose.dive * Math.max(0, k.y - ground) * .24, goalZ - .3);
    const roll = -keeperPose.side * keeperPose.dive * 1.18 - keeperPose.look * .13;
    keeper.root.rotationQuaternion = B.Quaternion.RotationAxis(B.Axis.Z, roll)
      .multiply(B.Quaternion.RotationAxis(B.Axis.Y, Math.PI));
    keeper.root.scaling.setAll(goalHeight * .37);
    keeper.arms.forEach((arm, i) => {
      const side = i ? 1 : -1;
      arm.rotation.x = -.32 * (1 - keeperPose.dive);
      arm.rotation.z = side * (.55 + keeperPose.dive * 2.27);
      arm.computeWorldMatrix(true);
    });
    const gloveTip = () => {
      const points = keeper.gloves.map(glove => {
        glove.computeWorldMatrix(true);
        return glove.getAbsolutePosition();
      });
      return B.Vector3.Center(points[0], points[1]);
    };
    if (keeperPose.dive > 0 && keeperPose.reach) {
      const contact = pointAt(keeperPose.reach.x, keeperPose.reach.y, goalZ - .3);
      const offset = contact.subtract(gloveTip());
      const correction = Math.min(1, keeperPose.dive * 2.4);
      keeper.root.position.x += offset.x * correction;
      keeper.root.position.y += offset.y * correction;
    }
    let hands;
    const ballPoint = pointAt(ballPose.x, ballPose.y, goalZ - 15 * ballPose.near);
    if (keeper.reach && (keeperPose.dive > .04 || ballPose.held)) {
      const target = ballPose.held || !keeperPose.reach ? ballPoint
        : pointAt(keeperPose.reach.x, keeperPose.reach.y, goalZ - .9);
      target.z = goalZ - .9;
      hands = keeper.reach(target);
    } else if (keeper.reach && !fixture) {
      keeper.root.position.y -= .12;
      const ready = keeper.root.position;
      keeper.reach(new B.Vector3(ready.x, ready.y + goalHeight * .41, ready.z - goalHeight * .09), goalHeight * .105);
      keeper.plantFeet?.(ground, goalHeight * .075);
    } else keeper.animate?.('idle');
    keeper.legs.forEach(({ hip, knee }, i) => {
      hip.rotation.z = (i ? 1 : -1) * .22;
      hip.rotation.x = -.20;
      knee.rotation.x = .37 - keeperPose.dive * .3;
    });

    shooter.root.setEnabled(Boolean(shooterPose));
    if (shooterPose) {
      const p = pointAt(shooterPose.x, shooterPose.y, 4);
      const strike = pointAt(shooterPose.strikeX, shooterPose.strikeY, 3);
      const approach = Math.max(0, 1 - shooterPose.progress);
      shooter.root.position.set(p.x, ground, 1.85 - approach * 4.4);
      shooter.root.scaling.setAll(1.55);
      shooter.root.rotation.y = 2.35;
      const captureContact = 111 / 176;
      const capture = shooterPose.phase <= .46 ? shooterPose.phase / .46 * captureContact
        : captureContact + (shooterPose.phase - .46) / .54 * (1 - captureContact);
      const captured = !fixture && shooter.sample?.('kick', capture);
      if (captured) {
        const alignment = Math.min(1, Math.max(0, (shooterPose.progress - .68) / .32));
        shooter.root.position.x += (strike.x - .42 - shooter.root.position.x) * alignment;
        shooter.root.position.z += (strike.z - .54 - shooter.root.position.z) * alignment;
        const foot = shooter.footContact();
        if (foot) {
          const contact = Math.max(0, 1 - Math.abs(capture - captureContact) / .10);
          shooter.root.position.x += Math.max(-.5, Math.min(.5, strike.x - foot.x)) * contact;
          shooter.root.position.z += Math.max(-.5, Math.min(.5, strike.z - foot.z)) * contact;
        }
      } else if (shooterPose.kick > 0 && shooter.kickTo) {
        const contact = Math.sin(Math.PI * shooterPose.kick);
        const plantX = strike.x - .42;
        shooter.root.position.x += (plantX - shooter.root.position.x) * Math.min(1, shooterPose.kick * 3);
        shooter.root.position.z = strike.z - .76;
        shooter.kickTo(new B.Vector3(strike.x, ground + .18 + contact * .11, strike.z + .06), .42 + contact * .58);
      } else shooter.animate?.('run', 1.1);
      shooter.legs.forEach(({ hip, knee }, i) => {
        const phase = shooterPose.progress * 18 + i * Math.PI;
        hip.rotation.x = shooterPose.contact ? (i ? -.85 : .19) : Math.sin(phase) * .55;
        knee.rotation.x = Math.max(0, -hip.rotation.x * .7);
        shooter.arms[i].rotation.x = -hip.rotation.x * .65;
      });
    }

    ball.position.copyFrom(ballPose.held ? (hands ?? gloveTip()) : ballPoint);
    ball.scaling.setAll(ballPose.size * 10.8);
    ball.rotation.x = ballPose.spin * .3;
    ball.rotation.y = ballPose.spin * .18;
    ball.setEnabled(!backdrop);
    keeper.root.setEnabled(!backdrop || fixture);
    if (fixture) {
      shooter.root.setEnabled(true);
      shooter.root.position.copyFrom(pointAt(.15, .78, 5));
      keeper.root.position.copyFrom(pointAt(.85, .78, 5));
      shooter.root.scaling.setAll(2.4);
      keeper.root.scaling.setAll(2.4);
      keeper.root.rotationQuaternion = B.Quaternion.RotationAxis(B.Axis.Y, -.28);
      shooter.root.rotation.y = .24;
      shooter.animate?.('idle');
    }
    for (const { shadow, rig } of shadows) {
      shadow.setEnabled(rig.root.isEnabled());
      shadow.position.set(rig.root.position.x, ground + .024, rig.root.position.z - .15);
      shadow.scaling.x = rig === keeper ? 1 + keeperPose.dive * .62 : 1;
    }
    scene.render();
  }
  return { draw, dispose() { engine.dispose(); } };
}
