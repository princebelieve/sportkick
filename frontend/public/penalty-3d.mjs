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
  const shooter = playerRig(B, scene, kit, '#e1b524');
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

  function draw({ bounds, keeperPose, ballPose, shooterPose }) {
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
    keeper.legs.forEach(({ hip, knee }, i) => {
      hip.rotation.z = (i ? 1 : -1) * .22;
      hip.rotation.x = -.20;
      knee.rotation.x = .37 - keeperPose.dive * .3;
    });

    shooter.root.setEnabled(Boolean(shooterPose));
    if (shooterPose) {
      const p = pointAt(shooterPose.x, shooterPose.y, 4);
      shooter.root.position.set(p.x, p.y + .12, 4);
      shooter.root.scaling.setAll(2.1);
      shooter.root.rotation.y = .38;
      shooter.legs.forEach(({ hip, knee }, i) => {
        const phase = shooterPose.progress * 18 + i * Math.PI;
        hip.rotation.x = shooterPose.contact ? (i ? -.85 : .19) : Math.sin(phase) * .55;
        knee.rotation.x = Math.max(0, -hip.rotation.x * .7);
        shooter.arms[i].rotation.x = -hip.rotation.x * .65;
      });
    }

    const p = pointAt(ballPose.x, ballPose.y, goalZ - 15 * ballPose.near);
    ball.position.copyFrom(ballPose.held ? gloveTip() : p);
    ball.scaling.setAll(ballPose.size * 10.8);
    ball.rotation.x = ballPose.spin * .3;
    ball.rotation.y = ballPose.spin * .18;
    ball.setEnabled(!backdrop);
    keeper.root.setEnabled(!backdrop);
    scene.render();
  }
  return { draw, dispose() { engine.dispose(); } };
}
