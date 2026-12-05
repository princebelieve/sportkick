let loader;
const models = new WeakMap();

function enableLoader() {
  loader ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/vendor/babylon-loaders.js';
    script.onload = resolve;
    script.onerror = () => reject(new Error('Football player loader unavailable'));
    document.head.append(script);
  }).catch(error => { loader = undefined; throw error; });
  return loader;
}

export function loadAthletes(B, scene) {
  if (models.has(scene)) return models.get(scene);
  const pending = enableLoader().then(async () => {
    const model = await B.SceneLoader.LoadAssetContainerAsync('/assets/', 'spotkick-match-athlete.glb', scene);
    const kits = new Map();
    const gloves = new B.StandardMaterial('goalkeeper glove shell', scene);
    gloves.diffuseColor = B.Color3.FromHexString('#e4eff9');
    gloves.specularColor.set(.08, .08, .08);
    const fabric = new B.Texture('/assets/football-kit-weave.jpg', scene);
    fabric.uScale = 4;
    fabric.vScale = 4;
    const complexions = ['#f1c1a1', '#be8b71', '#daaa88', '#c8977b', '#ffd9b8'];
    const builds = [[.91, .91], [.96, .94], [.86, .89], [.89, .95], [.94, .88]];
    return function attach(rig, color, profile = 0) {
      if (scene.isDisposed) return;
      const placeholders = rig.root.getChildMeshes();
      const entries = model.instantiateModelsToScene(name => name, false, { doNotInstantiate: true });
      const mount = new B.TransformNode('athlete mount', scene);
      mount.parent = rig.root;
      const [width, height] = builds[profile % builds.length];
      mount.scaling.set(width, height, width);
      for (const node of entries.rootNodes) node.parent = mount;
      for (const node of entries.rootNodes) {
        for (const mesh of node.getChildMeshes()) {
          const material = mesh.material;
          if (!material || !['Jersey', 'Socks', 'Skin', 'Boots'].includes(material.name)) continue;
          const variation = profile % complexions.length;
          const tint = {
            Skin: complexions[variation],
            Boots: ['#28313e', '#ddd2ba', '#20212a', '#4b3130', '#253946'][variation],
            Jersey: color,
            Socks: color,
          }[material.name];
          const key = material.name + tint;
          if (!kits.has(key)) {
            const finish = material.clone(key);
            finish.albedoColor = B.Color3.FromHexString(tint);
            if (material.name === 'Jersey' || material.name === 'Socks') finish.albedoTexture = fabric;
            finish.roughness = material.name === 'Boots' ? .63 : .93;
            finish.metallic = 0;
            finish.specularIntensity = material.name === 'Skin' ? .32 : .44;
            kits.set(key, finish);
          }
          mesh.material = kits.get(key);
        }
      }
      for (const mesh of placeholders) mesh.isVisible = false;
      const clips = new Map(entries.animationGroups.map(clip => [clip.name.toLowerCase().split(/[^a-z]+/).at(-1), clip]));
      const joints = new Map(entries.skeletons[0]?.bones.map(bone => [bone.name, bone.getTransformNode()]) ?? []);
      if (rig.gloves?.length) {
        for (const side of ['l', 'r']) {
          const hand = joints.get('hand_' + side) ?? joints.get('wrist.' + side.toUpperCase());
          if (!hand) continue;
          const pad = B.MeshBuilder.CreateSphere('padded glove ' + side, { diameter: .14, segments: 8 }, scene);
          pad.parent = hand;
          pad.position.y = .054;
          pad.scaling.set(.78, 1.24, .48);
          pad.material = gloves;
        }
      }
      const aliases = {
        hand_l: 'wrist.L', hand_r: 'wrist.R',
        upperarm_l: 'upperarm01.L', upperarm_r: 'upperarm01.R',
        lowerarm_l: 'lowerarm01.L', lowerarm_r: 'lowerarm01.R',
        thigh_l: 'upperleg01.L', thigh_r: 'upperleg01.R',
        calf_l: 'lowerleg01.L', calf_r: 'lowerleg01.R',
        foot_l: 'foot.L', foot_r: 'foot.R',
      };
      const joint = name => joints.get(name) ?? joints.get(aliases[name]);
      const rest = new Map([...joints].filter(([, node]) => node)
        .map(([name, node]) => {
          node.rotationQuaternion ??= B.Quaternion.Identity();
          return [name, node.rotationQuaternion.clone()];
        }));
      const world = node => {
        node.computeWorldMatrix(true);
        return node.getAbsolutePosition().clone();
      };
      function turn(node, child, target, influence) {
        if (!node || !child) return;
        const origin = world(node);
        const from = world(child).subtract(origin).normalize();
        const to = target.subtract(origin).normalize();
        const axis = B.Vector3.Cross(from, to);
        const cosine = Math.max(-1, Math.min(1, B.Vector3.Dot(from, to)));
        if (axis.lengthSquared() > 1e-6) node.rotate(axis.normalize(), Math.acos(cosine) * influence, B.Space.WORLD);
      }
      function limb(names, end, bend, influence) {
        const [upper, lower, tip] = names.map(joint);
        if (!upper || !lower || !tip) return;
        const a = world(upper), b = world(lower), c = world(tip);
        const upperLength = B.Vector3.Distance(a, b), lowerLength = B.Vector3.Distance(b, c);
        const vector = end.subtract(a);
        const length = Math.min(upperLength + lowerLength - .002,
          Math.max(Math.abs(upperLength - lowerLength) + .002, vector.length()));
        if (vector.lengthSquared() < 1e-6) return;
        const direction = vector.normalize();
        const bendDirection = bend.subtract(direction.scale(B.Vector3.Dot(bend, direction)));
        if (bendDirection.lengthSquared() < 1e-6) return;
        const along = (upperLength ** 2 - lowerLength ** 2 + length ** 2) / (2 * length);
        const rise = Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2));
        turn(upper, lower, a.add(direction.scale(along)).add(bendDirection.normalize().scale(rise)), influence);
        turn(lower, tip, a.add(direction.scale(length)), influence);
      }
      rig.reach = (target, spread = .12) => {
        stopMotion();
        for (const [name, rotation] of rest) joints.get(name).rotationQuaternion.copyFrom(rotation);
        for (const side of ['l', 'r']) {
          const arm = joint('upperarm_' + side);
          if (!arm) continue;
          const shoulder = Math.sign(world(arm).x - world(rig.root).x);
          limb(['upperarm_' + side, 'lowerarm_' + side, 'hand_' + side],
            target.add(new B.Vector3(spread * shoulder, 0, 0)), new B.Vector3(shoulder * .2, -.62, -.55), 1);
        }
        const left = joint('hand_l'), right = joint('hand_r');
        return left && right ? B.Vector3.Center(world(left), world(right)) : null;
      };
      rig.plantFeet = (floor, width) => {
        const root = world(rig.root);
        for (const side of ['l', 'r']) {
          const thigh = joint('thigh_' + side);
          if (!thigh) continue;
          const offset = Math.sign(world(thigh).x - root.x);
          limb(['thigh_' + side, 'calf_' + side, 'foot_' + side],
            new B.Vector3(root.x + offset * width, floor + .12, root.z - .17),
            new B.Vector3(offset * .17, 0, -.8), .94);
        }
      };
      rig.kickTo = (target, amount) => {
        stopMotion();
        for (const [name, rotation] of rest) joints.get(name).rotationQuaternion.copyFrom(rotation);
        limb(['thigh_r', 'calf_r', 'foot_r'], target, new B.Vector3(0, .03, 1), amount);
        const foot = joint('foot_r');
        return foot ? world(foot) : null;
      };
      let active;
      let outgoing;
      let fade = 1;
      let sampled = false;
      function stopMotion() {
        active?.stop();
        outgoing?.stop();
        active = outgoing = undefined;
        fade = 1;
      }
      rig.footContact = () => {
        const foot = joint('foot_r');
        return foot ? world(foot) : null;
      };
      rig.sample = (motion, progress) => {
        const next = clips.get(motion);
        if (!next) return false;
        if (next !== active || !sampled) {
          stopMotion();
          next.weight = 1;
          next.start(false);
          next.pause();
          active = next;
          sampled = true;
        }
        next.goToFrame(next.from + (next.to - next.from) * Math.max(0, Math.min(1, progress)));
        return true;
      };
      rig.animate = (motion, speed = 1) => {
        const next = clips.get(motion) ?? clips.get('idle');
        if (!next) return;
        if (next !== active || sampled) {
          outgoing?.stop();
          outgoing = sampled ? undefined : active;
          if (sampled) active?.stop();
          sampled = false;
          fade = outgoing ? 0 : 1;
          next.weight = fade;
          next.start(true, speed);
          active = next;
        } else next.speedRatio += (speed - next.speedRatio) * .22;
        if (outgoing) {
          fade = Math.min(1, fade + Math.min(50, scene.getEngine().getDeltaTime()) / 160);
          next.weight = fade;
          outgoing.weight = 1 - fade;
          if (fade === 1) {
            outgoing.stop();
            outgoing = undefined;
          }
        }
      };
      rig.animate('idle');
      scene.getEngine().getRenderingCanvas().dataset.playerModel = 'skinned';
    };
  }).catch(error => {
    models.delete(scene);
    throw error;
  });
  models.set(scene, pending);
  return pending;
}
