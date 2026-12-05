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
    human, difficulty, formation: settings.get('formation') ?? undefined,
    onCue(cue) {
      if (cue === 'goal' && history.length > 5 && !reducedMotion) {
        replay = { elapsed: 0, frames: history.slice(), goal: match.state.goals.at(-1) };
      }
    },
  });
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const introLength = reducedMotion ? 0 : 4.3;
  let intro = introLength;
  const fixture = friendlyTeams.map(team => team.name).join(' vs ');
  const canvas = byId('pitch');
  const engine = new B.Engine(canvas, true, { stencil: false });
  engine.setHardwareScalingLevel(1 / Math.min(1.35, window.devicePixelRatio || 1));
  const scene = new B.Scene(engine);
  scene.clearColor = new B.Color4(.055, .10, .17, 1);
  const camera = new B.FreeCamera('broadcast', new B.Vector3(0, 20, -27), scene);
  camera.fov = .85;
  camera.minZ = .2;
  camera.maxZ = 190;
  const sky = new B.HemisphericLight('sky', new B.Vector3(0, 1, 0), scene);
  sky.intensity = .86;
  const floodlight = new B.DirectionalLight('floodlight', new B.Vector3(-.45, -1, .4), scene);
  floodlight.intensity = .62;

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
    const shirt = player.keeper ? '#fd784e' : friendlyTeams[player.side].shirt;
    const rig = playerRig(B, scene, stadium, shirt, player.keeper);
    rig.root.scaling.setAll(1.3);
    return rig;
  }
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
  const stick = byId('stick');

  function updateStick(event) {
    const bounds = stick.getBoundingClientRect();
    const x = event.clientX - bounds.left - bounds.width / 2;
    const y = event.clientY - bounds.top - bounds.height / 2;
    const scale = Math.max(23, Math.hypot(x, y));
    input = { x: x / scale, y: y / scale };
    byId('knob').style.transform = 'translate(' + input.x * 22 + 'px,' + input.y * 22 + 'px)';
  }
  stick.onpointerdown = event => {
    if (stickPointer !== null) return;
    stickPointer = event.pointerId;
    stick.setPointerCapture(event.pointerId);
    updateStick(event);
  };
  stick.onpointermove = event => { if (stickPointer === event.pointerId) updateStick(event); };
  function releaseStick(event) {
    if (event.pointerId !== stickPointer) return;
    stickPointer = null;
    input = { x: 0, y: 0 };
    byId('knob').style.transform = '';
  }
  stick.onpointerup = stick.onpointercancel = stick.onlostpointercapture = releaseStick;

  function changeHolds() {
    match.setPressing([...holds.values()].includes('press'));
    match.setSprinting(keys.has('Shift') || [...holds.values()].includes('sprint'));
  }
  function action(id, event) {
    if (paused || orientationPaused || intro > 0 || replay || byId(id).hidden || byId(id).disabled) return;
    if ((id === 'press' || id === 'sprint') && event) {
      holds.set(event.pointerId, id);
      event.currentTarget.setPointerCapture(event.pointerId);
      changeHolds();
      return;
    }
    if (id === 'press' || id === 'sprint') return;
    const command = { restart: 'pass', throw: 'pass', clear: 'shoot' }[id] ?? id;
    match.action(command);
  }

  const actionIds = ['through', 'press', 'shoot', 'slide', 'clear', 'pass', 'throw', 'restart', 'sprint'];
  for (const id of actionIds) {
    const button = byId(id);
    button.onpointerdown = event => { event.preventDefault(); action(id, event); };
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
      const ours = match.state.ball.owner?.side === human;
      if (event.key === 'j') action(match.state.restart?.label === 'Kick-off' ? 'pass' : match.state.restart ? 'restart' : 'pass');
      if (event.key === 'k') action(ours ? 'shoot' : 'slide');
      if (event.key === 'l' && ours) action('through');
    }
    else return;
    event.preventDefault();
  });
  window.addEventListener('keyup', event => { keys.delete(event.key); changeHolds(); });
  window.addEventListener('blur', resetInput);
  canvas.addEventListener('pointerdown', () => { void enterLandscape(); }, { once: true });
  byId('pass').addEventListener('pointerdown', () => { void enterLandscape(); }, { once: true });
  byId('pause').onclick = () => openDialog('pause', 'Paused', 'Resume');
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
        history.push({ players: state.players.map(({ x, y, dx, dy, motion, stride, kickPose }) =>
          ({ x, y, dx, dy, motion, stride, kickPose })), ball: { ...state.ball } });
        if (history.length > 65) history.shift();
      }
    }
    const frame = replay ? replay.frames[Math.min(replay.frames.length - 1, Math.floor(replay.elapsed / .075))] : state;
    cinematic.hidden = intro <= 0 && !replay;
    lineups.hidden = intro <= 0 || intro > 2.55;
    cinematic.dataset.phase = replay ? 'replay' : intro > 3.3 ? 'fixture' : lineups.hidden ? 'stadium' : 'lineups';
    byId('match-cinematic-label').textContent = replay ? 'Goal replay' : lineups.hidden ? 'Friendly match' : 'Starting lineups';
    byId('match-cinematic-title').textContent = replay ? friendlyTeams[replay.goal.side].name : fixture;
    frame.players.forEach((player, index) => {
      const { root, legs, arms } = avatars[index];
      root.position.set((player.x - 480) * .1, 0, (player.y - 280) * .1);
      const heading = Math.atan2(player.dx, player.dy);
      const delta = Math.atan2(Math.sin(heading - root.rotation.y), Math.cos(heading - root.rotation.y));
      root.rotation.y += delta * Math.min(1, dt * 13);
      const effort = Math.min(1, (player.motion || 0) / 155);
      const phase = (player.stride || 0) * .137;
      legs.forEach(({ hip, knee }, side) => {
        const step = Math.sin(phase + side * Math.PI);
        hip.rotation.x = step * effort * .62;
        knee.rotation.x = Math.max(0, -step) * effort * .92;
        arms[side].rotation.x = -step * effort * .58;
      });
      if (player.kickPose > 0) legs[1].hip.rotation.x = -.78 * Math.sin(Math.PI * player.kickPose / .28);
    });
    ball.position.set((frame.ball.x - 480) * .1, .38 + 1.1 * Math.sin(Math.PI * (frame.ball.throwTime ?? 0) / .48),
      (frame.ball.y - 280) * .1);
    marker.setEnabled(cinematic.hidden);
    marker.position.set((state.selected.x - 480) * .1, .04, (state.selected.y - 280) * .1);
    const target = new B.Vector3(ball.position.x + (state.ball.vx || 0) * .012, 0, ball.position.z * .74);
    B.Vector3.LerpToRef(focus, target, 1 - Math.exp(-dt * 4), focus);
    const portrait = canvas.clientHeight > canvas.clientWidth;
    if (intro > 0) {
      const progress = 1 - intro / introLength;
      camera.position.set(-32 + progress * 27, 12 + progress * 8, -38 + progress * 12);
    } else if (replay) {
      const end = replay.goal.side === 0 ? 1 : -1;
      camera.position.set(focus.x + end * 14, 7.5, focus.z + 13);
    } else if (state.restart && state.restart.label !== 'Kick-off') {
      camera.position.set(focus.x, 11, focus.z - 17);
    } else {
      camera.position.set(focus.x, portrait ? 26 : 18, focus.z - (portrait ? 30 : 23));
    }
    camera.setTarget(focus);
    const ours = state.ball.owner?.side === human;
    const yours = state.restart?.taker.side === human;
    const held = ours && state.ball.held;
    const kickoff = state.restart?.label === 'Kick-off';
    const canShootRestart = yours && ['Free kick', 'Penalty', 'Corner kick'].includes(state.restart.label);
    const visible = kickoff ? (yours ? ['pass'] : []) : state.restart
      ? (yours ? ['restart', ...(canShootRestart ? ['shoot'] : [])] : [])
      : [ours ? 'through' : 'press', held ? 'clear' : ours ? 'shoot' : 'slide', held ? 'throw' : 'pass', 'sprint'];
    stick.hidden = kickoff || !cinematic.hidden;
    byId('pass').classList.toggle('kickoff-action', kickoff);
    for (const id of actionIds) {
      const button = byId(id);
      button.hidden = !cinematic.hidden || !visible.includes(id);
      button.disabled = Boolean((state.restart && id !== 'restart' && !(id === 'shoot' && canShootRestart) && !(kickoff && yours && id === 'pass'))
        || (id === 'pass' && !ours) || (id === 'through' && held));
    }
    byId('result').textContent = state.score.join(' - ');
    byId('clock').textContent = Math.floor(90 - state.time) + "'";
    byId('call').textContent = cinematic.hidden ? state.message || '' : '';
    scene.render();
  });
  window.addEventListener('resize', () => engine.resize());
  canvas.focus();
}
