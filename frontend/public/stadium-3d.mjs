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
  const seats = material('seating and spectators', '#c5ccdb', .12);
  const mownGrass = [material('grass', '#8db983'), material('mown grass', '#a5ca91')];
  if (typeof document !== 'undefined') {
    const texture = new B.DynamicTexture('spectator rows', { width: 512, height: 64 }, scene, true);
    const ctx = texture.getContext();
    ctx.fillStyle = '#17283b';
    ctx.fillRect(0, 0, 512, 64);
    const colors = ['#6a8199', '#a5b4c2', '#345589', '#e9d17e', '#325d68', '#a67868'];
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 82; col++) {
        const seed = (col * 19 + row * 31) % 47;
        if (seed % 8 === 0 || col % 19 < 2) continue;
        const x = col * 6.2 + seed % 2, y = row * 16;
        ctx.fillStyle = colors[seed % colors.length];
        ctx.fillRect(x, y + 6, 4, 7);
        ctx.fillStyle = '#a58777';
        ctx.fillRect(x + 1, y + 3, 2, 3);
      }
    }
    texture.update();
    seats.diffuseTexture = texture;
    const photo = new Image();
    photo.onload = () => {
      // Reuse the uncovered sections of the existing SpotKick stadium artwork.
      const w = photo.naturalWidth, h = photo.naturalHeight;
      ctx.drawImage(photo, w * .015, h * .417, w * .226, h * .068, 0, 0, 256, 64);
      ctx.drawImage(photo, w * .76, h * .417, w * .226, h * .068, 256, 0, 256, 64);
      texture.update();
      const blades = new B.DynamicTexture('grass blades', { width: 256, height: 256 }, scene, true);
      blades.getContext().drawImage(photo, w * .05, h * .77, w * .15, h * .17, 0, 0, 256, 256);
      blades.wrapU = B.Texture.WRAP_ADDRESSMODE;
      blades.wrapV = B.Texture.WRAP_ADDRESSMODE;
      blades.uScale = 4;
      blades.vScale = 4;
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
        for (let tier = 0; tier < 7; tier++) {
          place('seating tier', 0, 1.6 + tier * .9, 5 + tier * 1.5, span, .92, 1.6, seats);
          place('tier rail', 0, 2.1 + tier * .9, 4.25 + tier * 1.5, span, .12, .13, steel);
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
  const shorts = material('shorts', '#142436');
  const boots = material('boots', '#121a22');
  const head = B.MeshBuilder.CreateSphere('head', { diameter: .28, segments: 12 }, scene);
  head.parent = root;
  head.position.y = 1.58;
  head.material = skin;
  const shirtMesh = B.MeshBuilder.CreateCylinder('jersey', { height: .51, diameterTop: .48, diameterBottom: .36, tessellation: 12 }, scene);
  shirtMesh.parent = root;
  shirtMesh.position.y = 1.18;
  shirtMesh.scaling.z = .65;
  shirtMesh.material = cloth;
  const legs = [], arms = [];
  for (const side of [-1, 1]) {
    const hip = new B.TransformNode('hip', scene);
    hip.parent = root;
    hip.position.set(side * .12, .87, 0);
    box('shorts', .17, .34, .22, 0, -.16, 0, shorts, hip);
    const knee = new B.TransformNode('knee', scene);
    knee.parent = hip;
    knee.position.y = -.34;
    box('sock', .13, .39, .14, 0, -.19, 0, cloth, knee);
    box('boot', .15, .1, .24, 0, -.45, .04, boots, knee);
    legs.push({ hip, knee });
    const arm = new B.TransformNode('shoulder', scene);
    arm.parent = root;
    arm.position.set(side * .25, 1.37, 0);
    arm.rotation.z = side * .24;
    box('sleeve', .15, .2, .18, 0, -.08, 0, cloth, arm);
    box('forearm', .11, .22, .12, 0, -.25, 0, skin, arm);
    if (goalkeeper) box('glove', .14, .13, .14, 0, -.38, 0, material('glove', '#e3e9db'), arm);
    arms.push(arm);
  }
  return { root, legs, arms };
}
