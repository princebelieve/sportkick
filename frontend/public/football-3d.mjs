import { loadAthletes } from './athlete-model.mjs';
import { playerRig, stadiumKit } from './stadium-3d.mjs';
import { enterLandscape, mountLandscapeGate } from './landscape.mjs';
import { createFriendlyMatch, friendlyTeams } from './friendly-match.mjs';

const byId = id => document.getElementById(id);
const B = globalThis.BABYLON;
try {
  if (!B?.Engine.isSupported()) throw new Error('WebGL is unavailable');
  start();
  byId('status').hidden = true;
} catch (error) {
  console.error(error);
  byId('status').textContent = 'The 3D stadium could not load. Try a browser with WebGL enabled.';
}

function start() {
  const settings = new URLSearchParams(location.search);
  const human = settings.get('team') === '1' ? 1 : 0;
  const difficulty = ['easy', 'normal', 'hard'].includes(settings.get('difficulty')) ? settings.get('difficulty') : 'easy';
  let replay, history = [], sample = 0;
  const newMatch = () => createFriendlyMatch({
    human, difficulty, formation: settings.get('formation') ?? undefined, contactDelay: .10,
    onCue(cue) {
      if (cue === 'goal' && history.length > 5 && !reducedMotion) {
        const state = match.state;
        const goal = state.goals.at(-1);
        const end = captureFrame(state);
        const scorer = !goal.ownGoal && state.players.findIndex(player => player.side === goal.side && player.number === goal.number);
        replay = { elapsed: scorer >= 0 && scorer !== false ? -1.25 : 0, frames: [...history, end], goal, scorer, end };
      }
    },
  });
  function captureFrame(state) {
    return {
      players: state.players.map(({ x, y, dx, dy, motion, stride, kickPose, kickHand, contactX, contactY }) =>
        ({ x, y, dx, dy, motion, stride, kickPose, kickHand, contactX, contactY })),
      ball: { ...state.ball },
    };
  }
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const introLength = reducedMotion ? 0 : 9;
  let intro = introLength;
  const fixture = friendlyTeams.map(team => team.name).join(' vs ');
  const canvas = byId('pitch');
  const engine = new B.Engine(canvas, true, { stencil: false });
  engine.setHardwareScalingLevel(1 / Math.min(1.35, window.devicePixelRatio || 1));
  const scene = new B.Scene(engine);
  scene.clearColor = new B.Color4(.055, .10, .17, 1);
  const camera = new B.FreeCamera('broadcast', new B.Vector3(0, 20, -27), scene);
  camera.fov = .76;
  camera.minZ = .2;
  camera.maxZ = 190;
  const sky = new B.HemisphericLight('sky', new B.Vector3(0, 1, 0), scene);
  sky.intensity = .94;
  const floodlight = new B.DirectionalLight('floodlight', new B.Vector3(-.45, -1, .4), scene);
  floodlight.intensity = .78;

  function material(name, color) {
    const surface = new B.StandardMaterial(name, scene);
    surface.diffuseColor = B.Color3.FromHexString(color);
    surface.specularColor = new B.Color3(.07, .07, .07);
    return surface;
  }

  function box(name, width, height, depth, x, y, z, surface, parent) {
    const mesh = B.MeshBuilder.CreateBox(name, { width, height, depth }, scene);
    mesh.parent = parent ?? null;
    mesh.position.set(x, y, z);
    mesh.material = surface;
    return mesh;
  }

  const stadium = stadiumKit(B, scene);
  const grass = stadium.mownGrass;
  const paint = material('pitch markings', '#e2efdb');
  stadium.bowl({ width: 88, depth: 48 });
  const goal = material('goal frame', '#f3f5ed');
  for (let i = 0; i < 10; i++) box('grass stripe', 8.8, .15, 48, -39.6 + 8.8 * i, -.09, 0, grass[i % 2]);
  for (const z of [-24, 24]) box('touch line', 88, .016, .11, 0, .011, z, paint);
  for (const x of [-44, 0, 44]) box('pitch line', .11, .016, 48, x, .011, 0, paint);
  const circle = B.MeshBuilder.CreateTorus('center circle', { diameter: 13.2, thickness: .09, tessellation: 50 }, scene);
  circle.material = paint;
  for (const side of [-1, 1]) {
    box('box line', .11, .016, 25.4, 31.5 * side, .011, 0, paint);
    for (const z of [-12.7, 12.7]) box('box side', 12.5, .016, .11, 37.75 * side, .011, z, paint);
    for (const z of [-6.5, 6.5]) box('goalpost', .16, 2.5, .16, 44 * side, 1.25, z, goal);
    box('crossbar', .16, .16, 13.15, 44 * side, 2.5, 0, goal);
    const cords = [];
    for (let z = -6.5; z <= 6.5; z += .5) cords.push([new B.Vector3(44 * side, 2.5, z), new B.Vector3(46.5 * side, 0, z)]);
    for (let t = .1; t <= 1; t += .1) cords.push([new B.Vector3((44 + 2.5 * t) * side, 2.5 * (1 - t), -6.5),
      new B.Vector3((44 + 2.5 * t) * side, 2.5 * (1 - t), 6.5)]);
    B.MeshBuilder.CreateLineSystem('goal net', { lines: cords }, scene).color = new B.Color3(.65, .74, .75);
  }

  const kits = friendlyTeams.map(team => material(team.name, team.shirt));
  const ball = B.MeshBuilder.CreateSphere('football', { diameter: .75, segments: 12 }, scene);
  ball.material = goal;
  const marker = B.MeshBuilder.CreateTorus('controlled player', { diameter: 2.3, thickness: .11, tessellation: 32 }, scene);
  marker.material = kits[human];

  function makePlayer(player) {
    const shirt = player.keeper ? '#7652da' : friendlyTeams[player.side].shirt;
    const rig = playerRig(B, scene, stadium, shirt, player.keeper);
    rig.root.scaling.setAll(1.3);
    return rig;
  }
  const shadowTexture = new B.DynamicTexture('contact shadows', 64, scene, false);
  const shadowContext = shadowTexture.getContext();
  const gradient = shadowContext.createRadialGradient(32, 32, 1, 32, 32, 31);
  gradient.addColorStop(0, 'rgba(0,0,0,.66)');
  gradient.addColorStop(.45, 'rgba(0,0,0,.45)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  shadowContext.fillStyle = gradient;
  shadowContext.fillRect(0, 0, 64, 64);
  shadowTexture.hasAlpha = true;
  shadowTexture.update();
  const shade = new B.StandardMaterial('grass contact shadow', scene);
  shade.disableLighting = true;
  shade.diffuseColor.set(0, 0, 0);
  shade.opacityTexture = shadowTexture;
  shade.disableDepthWrite = true;
  shade.backFaceCulling = false;
  const shadow = B.MeshBuilder.CreateGround('player contact shadows', { width: 1.68, height: 1.02 }, scene);
  shadow.material = shade;
  shadow.isPickable = false;
  const shadowMatrices = new Float32Array(22 * 16);
  shadow.thinInstanceSetBuffer('matrix', shadowMatrices, 16, false);
  const shadowTransform = B.Matrix.Identity();
  let match = newMatch();
  const cinematic = byId('match-cinematic');
  const lineups = byId('match-lineups');
  function lineupCards() {
    lineups.replaceChildren(...friendlyTeams.map((team, side) => {
      const card = document.createElement('div');
      card.className = 'intro-lineup';
      const shape = match.state.lineups[side];
      const heading = document.createElement('b');
      heading.textContent = team.name + ' / ' + shape;
      card.append(heading);
      let shirt = 11;
      for (const size of [1, ...shape.split('-').map(Number)].reverse()) {
        const row = document.createElement('div');
        row.className = 'intro-lineup-row';
        for (let index = 0; index < size; index++) {
          const player = document.createElement('span');
          player.style.backgroundColor = team.shirt;
          player.textContent = shirt--;
          row.prepend(player);
        }
        card.append(row);
      }
      return card;
    }));
  }
  lineupCards();
  byId('match-skip').onclick = () => {
    intro = 0;
    replay = undefined;
    history = [];
    canvas.focus();
  };
  const avatars = match.state.players.map(makePlayer);
  loadAthletes(B, scene).then(attach => avatars.forEach((rig, i) => {
    const player = match.state.players[i];
    attach(rig, player.keeper ? '#7652da' : friendlyTeams[player.side].shirt, i % 11 + player.side * 2);
  })).catch(error => console.warn('Player model unavailable', error));
  let input = { x: 0, y: 0 };
  const keys = new Set();
  const holds = new Map();
  let stickPointer = null;
  let paused = false;
  let orientationPaused = false;
  mountLandscapeGate(() => true, blocked => {
    orientationPaused = blocked;
    if (blocked) queueMicrotask(resetInput);
  });
  let dialogMode = '';
  let advance = 0;
  const focus = new B.Vector3(0, 0, 0);
  const pitchPlane = B.Plane.FromPositionAndNormal(B.Vector3.Zero(), B.Axis.Y);
  canvas.addEventListener('pointerup', event => {
    const restart = match.state.restart;
    if (paused || orientationPaused || intro > 0 || replay || restart?.taker.side !== human ||
      !['Free kick', 'Indirect free kick', 'Corner kick', 'Penalty'].includes(restart.label)) return;
    const box = canvas.getBoundingClientRect();
    const x = (event.clientX - box.left) * engine.getRenderWidth() / box.width;
    const y = (event.clientY - box.top) * engine.getRenderHeight() / box.height;
    const ray = scene.createPickingRay(x, y, B.Matrix.Identity(), camera);
    const rayDistance = ray.intersectsPlane(pitchPlane);
    if (rayDistance === null) return;
    const aim = ray.origin.add(ray.direction.scale(rayDistance));
    match.action('aim', { x: aim.x * 10 + 480, y: aim.z * 10 + 280 });
  });
  const stick = byId('stick');
  const movementZone = byId('movement-zone');
  const knob = byId('knob');
  let stickOrigin;

  function updateStick(event) {
    const x = event.clientX - stickOrigin.x;
    const y = event.clientY - stickOrigin.y;
    const radius = stick.offsetWidth * .40;
    const scale = Math.max(radius, Math.hypot(x, y));
    input = { x: x / scale, y: y / scale };
    const zone = movementZone.getBoundingClientRect();
    const minX = zone.left + knob.offsetWidth / 2 - stickOrigin.centerX;
    const maxX = zone.right - knob.offsetWidth / 2 - stickOrigin.centerX;
    const minY = knob.offsetHeight / 2 - stickOrigin.centerY;
    const maxY = document.documentElement.clientHeight - knob.offsetHeight / 2 - stickOrigin.centerY;
    const drawX = Math.max(minX, Math.min(maxX, x));
    const drawY = Math.max(minY, Math.min(maxY, y));
    knob.style.transform = 'translate(' + drawX + 'px,' + drawY + 'px)';
  }

  stick.onpointerdown = event => {
    if (paused || orientationPaused || stickPointer !== null || event.button !== 0) return;
    event.preventDefault();
    const bounds = stick.getBoundingClientRect();
    stickOrigin = {
      x: event.clientX,
      y: event.clientY,
      centerX: bounds.left + bounds.width / 2,
      centerY: bounds.top + bounds.height / 2,
    };
    stickPointer = event.pointerId;
    stick.dataset.dragging = '';
    stick.setPointerCapture(event.pointerId);
    updateStick(event);
  };
  stick.onpointermove = event => { if (stickPointer === event.pointerId) updateStick(event); };

  function releaseStick(event) {
    if (event.pointerId !== stickPointer) return;
    stickPointer = null;
    stickOrigin = undefined;
    input = { x: 0, y: 0 };
    knob.style.transform = '';
    delete stick.dataset.dragging;
    if (stick.hasPointerCapture(event.pointerId)) stick.releasePointerCapture(event.pointerId);
  }
  stick.onpointerup = stick.onpointercancel = stick.onlostpointercapture = releaseStick;

  const actionIds = ['through', 'shoot', 'pass', 'sprint'];
  const commandLabels = {
    through: 'Through ball', press: 'Press', shoot: 'Shoot', slide: 'Slide tackle',
    clear: 'Clear ball', pass: 'Pass', throw: 'Throw to teammate', restart: 'Pass to restart', sprint: 'Sprint',
  };
  const captions = { through: 'Through', slide: 'Slide', throw: 'Throw', restart: 'Restart', clear: 'Clear' };

  function changeHolds() {
    match.setPressing([...holds.values()].some(hold => hold.command === 'press'));
    match.setSprinting(keys.has('Shift') || [...holds.values()].some(hold => hold.command === 'sprint'));
    for (const id of actionIds) byId(id).toggleAttribute('data-held', [...holds.values()].some(hold => hold.slot === id));
  }

  function action(id, event) {
    const button = byId(id);
    if (paused || orientationPaused || intro > 0 || replay || button.hidden || button.disabled) return;
    const command = button.dataset.command;
    if ((command === 'press' || command === 'sprint') && event) {
      holds.set(event.pointerId, { command, slot: id });
      event.currentTarget.setPointerCapture(event.pointerId);
      changeHolds();
      return;
    }
    if (command === 'press' || command === 'sprint') return;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const shift = command === 'through' || command === 'pass' ? '-3px' : '0px';
      button.querySelector('svg').animate([
        { transform: 'scale(.9)' },
        { transform: 'translate(' + shift + ', -3px) scale(1.23)', offset: .45 },
        { transform: 'scale(1)' },
      ], { duration: 235, easing: 'ease-out' });
    }
    match.action({ restart: 'pass', throw: 'pass', clear: 'shoot' }[command] ?? command);
  }

  for (const id of actionIds) {
    const button = byId(id);
    button.onpointerdown = event => {
      if (event.button !== 0) return;
      event.preventDefault();
      action(id, event);
    };
    button.onclick = event => { if (event.detail === 0) action(id); };
    button.onpointerup = button.onpointercancel = button.onlostpointercapture = event => {
      holds.delete(event.pointerId);
      changeHolds();
    };
  }

  function resetInput() {
    keys.clear();
    holds.clear();
    if (stickPointer !== null) releaseStick({ pointerId: stickPointer });
    changeHolds();
  }
  const movement = new Map([['ArrowLeft', [-1, 0]], ['ArrowRight', [1, 0]], ['ArrowUp', [0, -1]], ['ArrowDown', [0, 1]],
    ['a', [-1, 0]], ['d', [1, 0]], ['w', [0, -1]], ['s', [0, 1]]]);
  window.addEventListener('keydown', event => {
    if (paused || event.target instanceof HTMLButtonElement) return;
    if (movement.has(event.key) || event.key === 'Shift') {
      keys.add(event.key);
      changeHolds();
    } else if (!event.repeat && ['j', 'k', 'l'].includes(event.key)) {
      if (event.key === 'j') action('pass');
      if (event.key === 'k') action('shoot');
      if (event.key === 'l') action('through');
    }
    else return;
    event.preventDefault();
  });
  window.addEventListener('keyup', event => { keys.delete(event.key); changeHolds(); });
  window.addEventListener('blur', resetInput);
  canvas.addEventListener('pointerdown', () => { void enterLandscape(); }, { once: true });
  byId('pass').addEventListener('pointerdown', () => { void enterLandscape(); }, { once: true });
  const pauseButton = byId('pause');
  const pauseMatch = () => openDialog('pause', 'Paused', 'Resume');
  pauseButton.onpointerdown = event => {
    if (event.pointerType !== 'touch' || event.button !== 0) return;
    event.preventDefault();
    pauseMatch();
  };
  pauseButton.onclick = () => { if (!paused) pauseMatch(); };
  byId('break').oncancel = event => event.preventDefault();
  byId('continue').onclick = () => {
    if (dialogMode === 'half') match.resumeHalf();
    if (dialogMode === 'full') {
      match = newMatch();
      history = [];
      intro = introLength;
    }
    byId('break').close();
    paused = false;
    canvas.focus();
  };

  function openDialog(mode, title, next) {
    paused = true;
    resetInput();
    advance = 0;
    dialogMode = mode;
    byId('break').dataset.mode = mode;
    byId('break-title').textContent = title;
    byId('break-score').textContent = friendlyTeams[0].name + ' ' + match.state.score.join(' - ') + ' ' + friendlyTeams[1].name;
    const details = byId('break-details');
    const { stats } = match.state;
    details.hidden = mode === 'pause';
    if (mode !== 'pause') {
      const total = stats[0].possession + stats[1].possession;
      const possession = total ? Math.round(stats[0].possession * 100 / total) : 50;
      const table = document.createElement('table');
      const rows = [
        [possession + '%', 'Possession', (100 - possession) + '%'],
        [stats[0].shots, 'Shots', stats[1].shots],
        [stats[0].completed, 'Completed passes', stats[1].completed],
        [stats[0].corners, 'Corners', stats[1].corners],
      ];
      for (const [home, label, away] of rows) {
        const row = table.insertRow();
        row.insertCell().textContent = home;
        const heading = document.createElement('th');
        heading.scope = 'row';
        heading.textContent = label;
        row.append(heading);
        row.insertCell().textContent = away;
      }
      const goals = document.createElement('ul');
      for (const goal of match.state.goals) {
        const item = document.createElement('li');
        item.textContent = goal.minute + ' min / ' + friendlyTeams[goal.side].name +
          (goal.number ? ' / No. ' + goal.number : '') + (goal.ownGoal ? ' (own goal)' : '');
        goals.append(item);
      }
      details.replaceChildren(table, goals);
    }
    byId('continue').textContent = next;
    byId('break').showModal();
  }

  engine.runRenderLoop(() => {
    const dt = Math.min(.05, engine.getDeltaTime() / 1000);
    if (!paused && !orientationPaused && (intro > 0 || replay)) {
      intro = Math.max(0, intro - dt);
      if (replay) {
        replay.elapsed += dt;
        if (replay.elapsed >= replay.frames.length * .075) {
          replay = undefined;
          history = [];
        }
      }
    } else if (!paused && !orientationPaused) {
      let { x, y } = input;
      for (const key of keys) {
        const vector = movement.get(key);
        if (vector) { x += vector[0]; y += vector[1]; }
      }
      const magnitude = Math.max(1, Math.hypot(x, y));
      advance += dt;
      while (advance >= 1 / 60) {
        advance -= 1 / 60;
        match.step(1 / 60, { x: x / magnitude, y: y / magnitude });
        if (replay) { advance = 0; break; }
      }
    }
    const state = match.state;
    if (!paused && state.halftime) openDialog('half', 'Half time', 'Start second half');
    if (!paused && state.finished) {
      const difference = state.score[human] - state.score[1 - human];
      const result = difference > 0 ? 'You won' : difference < 0 ? 'You lost' : 'Draw';
      openDialog('full', result, 'Play again');
    }
    if (!paused && !orientationPaused && intro === 0 && !replay && !state.restart && !state.pause) {
      sample += dt;
      if (sample >= .054) {
        sample %= .054;
        history.push(captureFrame(state));
        if (history.length > 65) history.shift();
      }
    }
    const celebration = replay && replay.elapsed < 0;
    const frame = celebration ? replay.end : replay
      ? replay.frames[Math.min(replay.frames.length - 1, Math.floor(replay.elapsed / .075))] : state;
    cinematic.hidden = intro <= 0 && !replay;
    const entrance = intro > 2.55;
    const walking = intro > 4.2 && intro < 7.8;
    const greeting = intro > 2.55 && intro <= 4.2;
    lineups.hidden = intro <= 0 || entrance;
    cinematic.dataset.phase = celebration ? 'goal' : replay ? 'replay' : intro > 7.8 ? 'fixture' : lineups.hidden ? 'stadium' : 'lineups';
    byId('match-cinematic-label').textContent = celebration ? 'Goal' : replay ? 'Goal replay' : walking ? 'Teams entering the pitch' : greeting ? 'Pre-match greeting' : lineups.hidden ? 'Friendly match' : 'Starting lineups';
    byId('match-cinematic-title').textContent = replay ? friendlyTeams[replay.goal.side].name : fixture;
    let heldBallInGloves;
    frame.players.forEach((player, index) => {
      const { root, legs, arms, animate, sample, kickTo, reach, plantFeet, footContact } = avatars[index];
      const reveal = intro > 2.55 && intro < 7.8;
      const lane = player.side ? 1 : -1;
      const captain = index % 11 === 10;
      const lineupX = lane * (1.5 + ((index + 1) % 11) * 1.58);
      const greet = greeting && captain ? Math.min(1, (4.2 - intro) * 2.1) : 0;
      const walk = Math.max(0, Math.min(1, (7.8 - intro) / 3.6));
      const queue = (index + 1) % 11;
      const spread = Math.max(0, Math.min(1, (walk - .36) / .64));
      const entranceX = lane * 1.55 * (1 - spread) + lineupX * spread;
      const entranceZ = 22 + queue * .72 * (1 - spread) - walk * 12.5;
      root.position.set(reveal ? entranceX - lane * greet * .63 : (player.x - 480) * .1, 0,
        reveal ? entranceZ : (player.y - 280) * .1);
      B.Matrix.TranslationToRef(root.position.x + .28, .026, root.position.z + .2, shadowTransform);
      shadowTransform.copyToArray(shadowMatrices, index * 16);
      const heading = reveal ? Math.PI - (walking ? lane * spread * .42 : 0)
        + (greeting && captain ? lane * 1.35 : 0) : Math.atan2(player.dx, player.dy);
      const delta = Math.atan2(Math.sin(heading - root.rotation.y), Math.cos(heading - root.rotation.y));
      root.rotation.y += delta * Math.min(1, dt * 13);
      const effort = walking ? .54 : Math.min(1, (player.motion || 0) / 155);
      const phase = walking ? walk * 33 : (player.stride || 0) * .137;
      if (celebration) {
        if (index === replay.scorer) sample?.('cheer', Math.min(1, (replay.elapsed + 1.25) / 1.13));
        else animate?.('idle');
      } else if (player.kickPose > 0 && Number.isFinite(player.contactX) && !reveal) {
        const progress = 1 - player.kickPose / .28;
        const x = (player.contactX - 480) * .1;
        const z = (player.contactY - 280) * .1;
        if (player.kickHand && reach) {
          reach(new B.Vector3(x, 2.2 - progress * .82, z), .22);
        } else if (sample?.('kick', .53 + progress * .32)) {
          root.rotation.y = heading;
          const foot = footContact();
          if (foot) {
            const contact = Math.max(0, 1 - Math.abs(progress - .32) / .32);
            root.position.x += Math.max(-.38, Math.min(.38, x - foot.x)) * contact;
            root.position.z += Math.max(-.38, Math.min(.38, z - foot.z)) * contact;
          }
        } else if (kickTo) {
          root.rotation.y = heading;
          const drive = Math.min(1, progress / .36) * Math.min(1, (1 - progress) * 3);
          kickTo(new B.Vector3(x + player.dx * progress * .30, .27 + drive * .11, z + player.dy * progress * .30), .5 + drive * .5);
        }
      } else if (!replay && !reveal && state.ball.held && state.ball.owner === state.players[index] && reach) {
        const grip = reach(new B.Vector3(root.position.x + player.dx * .48, 1.24, root.position.z + player.dy * .48), .09);
        if (grip) heldBallInGloves = grip;
        plantFeet?.(0, .25);
      } else {
        const speed = player.motion || 0;
        const motion = walking || speed > 12 && speed < 55 ? 'walk'
          : speed > 160 ? 'sprint' : speed >= 55 ? 'run' : player.keeper ? 'guard' : 'idle';
        const cadence = motion === 'sprint' ? speed / 192 : motion === 'run' ? speed / 125 : speed / 48;
        animate?.(motion, walking ? 1.08 : Math.max(.62, Math.min(1.4, cadence)));
      }
      legs.forEach(({ hip, knee }, side) => {
        const step = Math.sin(phase + side * Math.PI);
        hip.rotation.x = step * effort * .62;
        knee.rotation.x = Math.max(0, -step) * effort * .92;
        arms[side].rotation.x = -step * effort * .58;
      });
      if (player.kickPose > 0) legs[1].hip.rotation.x = -.78 * Math.sin(Math.PI * player.kickPose / .28);
    });
    shadow.thinInstanceBufferUpdated('matrix');
    shadow.thinInstanceRefreshBoundingInfo();
    ball.position.set((frame.ball.x - 480) * .1, frame.ball.held ? 1.2 : .38 + 1.1 * Math.sin(Math.PI * (frame.ball.throwTime ?? 0) / .48),
      (frame.ball.y - 280) * .1);
    if (heldBallInGloves) ball.position.copyFrom(heldBallInGloves);
    marker.setEnabled(cinematic.hidden);
    marker.position.set((state.selected.x - 480) * .1, .04, (state.selected.y - 280) * .1);
    const label = state.restart?.label;
    const setPiece = label && label !== 'Kick-off';
    const target = new B.Vector3(ball.position.x + (state.ball.vx || 0) * .015, 0, ball.position.z * .74);
    if (setPiece && (label === 'Corner kick' || label === 'Penalty')) target.z = ball.position.z * .48;
    B.Vector3.LerpToRef(focus, target, 1 - Math.exp(-dt * 4), focus);
    const portrait = canvas.clientHeight > canvas.clientWidth;
    if (celebration) {
      const at = avatars[replay.scorer].root.position;
      camera.position.set(at.x - 3.9, 2.2, at.z - 4.1);
      camera.setTarget(new B.Vector3(at.x, 1.25, at.z));
    } else if (intro > 0) {
      const progress = 1 - intro / introLength;
      if (entrance && intro < 7.8) {
        camera.position.set(-8 + progress * 13, 2.65, 4.4);
        camera.setTarget(new B.Vector3(0, 1.3, 24.5 - Math.max(0, Math.min(1, (7.8 - intro) / 3.6)) * 15));
      } else camera.position.set(-32 + progress * 27, 12 + progress * 8, -38 + progress * 12);
    } else if (replay) {
      const end = replay.goal.side === 0 ? 1 : -1;
      camera.position.set(focus.x + end * 14, 7.5, focus.z + 13);
    } else if (setPiece) {
      const end = Math.sign(ball.position.x) || 1;
      if (label === 'Corner kick') camera.position.set(ball.position.x + end * 9, 8.8, ball.position.z * 1.16);
      else if (label === 'Goal kick') camera.position.set(ball.position.x + end * 11, 9, ball.position.z - 7);
      else camera.position.set(focus.x - end * 7, 8, focus.z - 15);
    } else {
      camera.position.set(focus.x, portrait ? 24 : 16, focus.z - (portrait ? 28 : 24));
    }
    if (!celebration && !(intro > 2.55 && intro < 7.8)) camera.setTarget(focus);
    const ours = state.ball.owner?.side === human;
    const yours = state.restart?.taker.side === human;
    const held = ours && state.ball.held;
    const kickoff = state.restart?.label === 'Kick-off';
    const canShootRestart = yours && ['Free kick', 'Penalty', 'Corner kick'].includes(state.restart.label);
    const commands = kickoff ? (yours ? { pass: 'pass' } : {}) : state.restart
      ? (yours ? { pass: 'restart', ...(canShootRestart ? { shoot: 'shoot' } : {}) } : {})
      : { through: ours ? 'through' : 'press', shoot: held ? 'clear' : ours ? 'shoot' : 'slide',
          pass: held ? 'throw' : 'pass', sprint: 'sprint' };
    movementZone.hidden = Boolean(kickoff || state.restart || !cinematic.hidden);
    if (movementZone.hidden && stickPointer !== null) releaseStick({ pointerId: stickPointer });
    byId('pass').classList.toggle('kickoff-action', kickoff);
    for (const id of actionIds) {
      const button = byId(id);
      const command = commands[id];
      button.hidden = !cinematic.hidden || !command;
      button.disabled = Boolean((id === 'pass' && !ours && !state.restart) || (id === 'through' && held));
      if (command && button.dataset.command !== command) {
        button.dataset.command = command;
        button.dataset.caption = captions[command] ?? commandLabels[command];
        button.setAttribute('aria-label', commandLabels[command]);
      }
    }
    byId('result').textContent = state.score.join(' - ');
    byId('clock').textContent = Math.floor(90 - state.time) + "'";
    byId('call').textContent = cinematic.hidden ? state.message || '' : '';
    scene.render();
  });
  window.addEventListener('resize', () => engine.resize());
  canvas.focus();
}
