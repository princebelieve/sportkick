let loading;
export function loadBabylon() {
  if (globalThis.BABYLON) return Promise.resolve(globalThis.BABYLON);
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/vendor/babylon.js';
    script.onload = () => globalThis.BABYLON ? resolve(globalThis.BABYLON) : reject(new Error('Babylon unavailable'));
    script.onerror = () => reject(new Error('3D engine could not load'));
    document.head.append(script);
  }).catch(error => { loading = undefined; throw error; });
  return loading;
}

export function stadiumKit(B, scene) {
  function material(name, color, glow = 0) {
    const surface = new B.StandardMaterial(name, scene);
    surface.diffuseColor = B.Color3.FromHexString(color);
    surface.emissiveColor = surface.diffuseColor.scale(glow);
    surface.specularColor.set(.05, .05, .05);
    return surface;
  }

  function box(name, width, height, depth, x, y, z, surface, parent = null) {
    const mesh = B.MeshBuilder.CreateBox(name, { width, height, depth }, scene);
    mesh.position.set(x, y, z);
    mesh.material = surface;
    mesh.parent = parent;
    return mesh;
  }
  const steel = material('roof truss', '#40516b');
  const concrete = material('concourse', '#333c50');
  const board = material('LED perimeter', '#0d5260', .28);
  const lamp = material('floodlight', '#def8ff', .9);
  const seats = material('seating', '#435267', .05);
  const supporters = Array.from({ length: 4 }, (_, index) => material('crowd tier ' + index, '#e7edfb', .16));
  const mownGrass = [material('grass', '#a2bd8e', .09), material('mown grass', '#b7cb98', .09)];
  if (typeof document !== 'undefined') {
    const crowd = new B.Texture('/assets/stadium-supporters.jpg', scene);
    supporters.forEach((surface, index) => {
      const band = index === 0 ? crowd : crowd.clone();
      band.vScale = .25;
      band.vOffset = index * .25;
      surface.diffuseTexture = band;
    });
    const photo = new Image();
    photo.onload = () => {
      const w = photo.naturalWidth, h = photo.naturalHeight;
      const blades = new B.DynamicTexture('grass blades', { width: 256, height: 256 }, scene, true);
      blades.getContext().drawImage(photo, w * .05, h * .77, w * .15, h * .17, 0, 0, 256, 256);
      blades.wrapU = B.Texture.WRAP_ADDRESSMODE;
      blades.wrapV = B.Texture.WRAP_ADDRESSMODE;
      blades.uScale = 3;
      blades.vScale = 14;
      blades.update();
      for (const surface of mownGrass) surface.diffuseTexture = blades;
      if (!scene.isDisposed && scene.getEngine().getRenderingCanvas()?.clientWidth) scene.render();
    };
    photo.src = '/assets/wide-stadium.png';
  }

  function bowl({ width, depth, floor = 0, centerZ = 0 }) {
    for (const side of [-1, 1]) {
      for (const end of [false, true]) {
        const span = end ? depth + 17 : width + 28;
        const edge = (end ? width : depth) / 2;
        const place = (name, across, y, out, length, height, thickness, surface) => end
          ? box(name, thickness, height, length, side * (edge + out), floor + y, centerZ + across, surface)
          : box(name, length, height, thickness, across, floor + y, centerZ + side * (edge + out), surface);
        place('perimeter LED boards', 0, .65, 1.9, span - 14, 1.2, .28, board);
        place('lower concourse', 0, .75, 5, span, 1.5, 5, concrete);
        const bays = Math.max(4, Math.round(span / 10));
        const pitch = span / bays;
        for (let tier = 0; tier < 7; tier++) {
          const offset = 5 + tier * 1.5;
          const level = 1.6 + tier * .9;
          place('concrete terrace', 0, level, offset, span, .38, 1.64, concrete);
          for (let bay = 0; bay < bays; bay++) {
            const across = (bay + .5) * pitch - span / 2;
            place('occupied seating bay', across, level + .67, offset - .44, pitch - .78, 1.04, .14, supporters[(tier + bay + (side > 0 ? 1 : 0)) % supporters.length]);
          }
          place('tier rail', 0, level + .24, offset - .74, span, .08, .13, steel);
        }
        place('roof canopy', 0, 10, 11, span + 3, .4, 13, steel);
        for (const offset of [-.36, 0, .36]) {
          place('roof mast', span * offset, 5.2, 16, .55, 10.4, .55, steel);
          place('floodlight bank', span * offset, 9.5, 5, 5, .48, .35, lamp);
        }
      }
    }
    const opening = material('tunnel entrance', '#111a25');
    box('players tunnel', 5.6, 2.6, 4.8, 0, floor + 1.3, centerZ + depth / 2 + 4.7, opening);
    for (const x of [-11, 11]) {
      box('technical area shelter', 8, .16, 2.8, x, floor + 2.25, centerZ + depth / 2 + 3.1, steel);
      box('dugout bench', 6.5, .27, .8, x, floor + .68, centerZ + depth / 2 + 3.1, seats);
    }
    const flag = material('corner pennants', '#f9cf54');
    for (const x of [-width / 2, width / 2]) {
      for (const z of [centerZ - depth / 2, centerZ + depth / 2]) {
        box('corner flag staff', .06, 1.4, .06, x, floor + .7, z, lamp);
        box('corner flag', .52, .32, .05, x + .25, floor + 1.24, z, flag);
      }
    }
  }
  return { material, box, bowl, mownGrass };
}

export function playerRig(B, scene, kit, shirt, goalkeeper = false) {
  const { material, box } = kit;
  const root = new B.TransformNode('player', scene);
  const cloth = material('jersey', shirt);
  const skin = material('skin', '#93674f');
  const hair = material('hair', '#1a171b');
  const trim = material('kit trim', '#122637');
  const shorts = material('shorts', '#142436');
  const boots = material('boots', '#121a22');
  const head = B.MeshBuilder.CreateSphere('head', { diameter: .28, segments: 12 }, scene);
  head.parent = root;
  head.position.y = 1.58;
  head.material = skin;
  head.scaling.set(.83, 1.05, .91);
  const crown = B.MeshBuilder.CreateSphere('hair', { diameter: .28, segments: 10 }, scene);
  crown.parent = root;
  crown.position.set(0, 1.65, -.018);
  crown.scaling.set(.84, .52, .93);
  crown.material = hair;

  function segment(name, height, top, bottom, y, surface, parent) {
    const mesh = B.MeshBuilder.CreateCylinder(name, { height, diameterTop: top, diameterBottom: bottom, tessellation: 10 }, scene);
    mesh.parent = parent;
    mesh.position.y = y;
    mesh.material = surface;
    return mesh;
  }
  const shirtMesh = B.MeshBuilder.CreateCylinder('jersey', { height: .51, diameterTop: .48, diameterBottom: .36, tessellation: 12 }, scene);
  shirtMesh.parent = root;
  shirtMesh.position.y = 1.18;
  shirtMesh.scaling.z = .65;
  shirtMesh.material = cloth;
  const collar = segment('collar', .055, .18, .24, 1.44, trim, root);
  collar.scaling.z = .82;
  const legs = [], arms = [], gloves = [];
  for (const side of [-1, 1]) {
    const hip = new B.TransformNode('hip', scene);
    hip.parent = root;
    hip.position.set(side * .12, .87, 0);
    segment('shorts', .34, .23, .16, -.16, shorts, hip);
    const knee = new B.TransformNode('knee', scene);
    knee.parent = hip;
    knee.position.y = -.34;
    segment('sock', .39, .158, .112, -.19, cloth, knee);
    segment('sock cuff', .05, .16, .16, -.025, trim, knee);
    box('boot', .15, .1, .24, 0, -.45, .04, boots, knee);
    legs.push({ hip, knee });
    const arm = new B.TransformNode('shoulder', scene);
    arm.parent = root;
    arm.position.set(side * .25, 1.37, 0);
    arm.rotation.z = side * .24;
    segment('sleeve', .2, .204, .154, -.08, cloth, arm);
    segment('forearm', .22, .123, .089, -.25, skin, arm);
    if (goalkeeper) gloves.push(box('glove', .14, .13, .14, 0, -.38, 0, material('glove', '#e3e9db'), arm));
    arms.push(arm);
  }
  return { root, legs, arms, gloves };
}
