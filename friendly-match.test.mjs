import test from 'node:test';
import assert from 'node:assert/strict';
import { createFriendlyCamera, createFriendlyMatch } from './frontend/public/friendly-match.mjs';

function openPlay() {
  const match = createFriendlyMatch();
  match.action('pass');
  return match;
}

function placeBall(match, properties) {
  Object.assign(match.state.ball, { owner: null, vx: 0, vy: 0, looseFor: 0, shot: false, held: false, needsTouch: false }, properties);
}

test('a goal counts after the whole ball crosses and the conceding side kicks off', () => {
  const match = openPlay();
  placeBall(match, { x: 916, y: 245, vx: 400, shot: true, lastTouch: 0, looseFor: 1 });
  match.step(.02);
  assert.deepEqual(match.state.score, [0, 0]);
  match.step(.02);
  assert.deepEqual(match.state.score, [1, 0]);
  for (let frame = 0; frame < 42; frame++) match.step(.04);
  assert.equal(match.state.restart.label, 'Kick-off');
  assert.equal(match.state.restart.taker.side, 1);
});

test('the last touch decides a throw-in, goal kick or corner', () => {
  const sideline = openPlay();
  placeBall(sideline, { x: 450, y: 524, vy: 200, lastTouch: 0 });
  sideline.step(.02);
  assert.equal(sideline.state.restart.label, 'Throw-in');
  assert.equal(sideline.state.restart.taker.side, 1);
  const stoppedAt = sideline.state.time;
  sideline.step(.15);
  assert.equal(sideline.state.time, stoppedAt);

  for (const lastTouch of [0, 1]) {
    const endline = openPlay();
    placeBall(endline, { x: 924, y: 180, vx: 200, lastTouch });
    endline.step(.02);
    assert.equal(endline.state.restart.label, lastTouch ? 'Corner kick' : 'Goal kick');
    assert.equal(endline.state.restart.taker.keeper, lastTouch === 0);
  }
});

test('the keeper handles an opponent shot inside the box and concedes a corner if the ball is held longer than eight seconds', () => {
  const match = openPlay();
  const keeper = match.state.players.find(player => player.side === 0 && player.keeper);
  placeBall(match, { x: keeper.x + 18, y: keeper.y, lastTouch: 1, shot: true });
  match.step(.02);
  assert.equal(match.state.ball.owner, keeper);
  assert.equal(match.state.ball.held, true);
  for (let frame = 0; frame < 201; frame++) match.step(.04);
  assert.equal(match.state.restart.label, 'Corner kick');
  assert.equal(match.state.restart.taker.side, 1);

  const outside = openPlay();
  const outKeeper = outside.state.players.find(player => player.side === 0 && player.keeper);
  Object.assign(outKeeper, { x: 205, y: 280 });
  placeBall(outside, { x: 211, y: 280, lastTouch: 1, shot: true });
  outside.step(.02);
  assert.equal(outside.state.ball.owner, outKeeper);
  assert.equal(outside.state.ball.held, false);
});

test('a tackle from behind gives a free kick, or a penalty in the defending box', () => {
  for (const x of [130, 320]) {
    const match = openPlay();
    const defender = match.state.selected;
    const opponent = match.state.players.find(player => player.side === 1 && !player.keeper);
    match.step(.16);
    Object.assign(opponent, { x, y: 280, dx: -1, dy: 0 });
    Object.assign(defender, { x: x + 15, y: 280 });
    match.state.ball.owner = opponent;
    match.action('shoot');
    assert.equal(match.state.restart.label, x === 130 ? 'Penalty' : 'Free kick');
    assert.equal(match.state.restart.taker.side, 1);
  }
});

test('the tracking camera crops around play, preserves the pitch edges, and maps taps in both orientations', () => {
  const camera = createFriendlyCamera();
  for (let i = 0; i < 50; i++) camera.update(.04, { ball: { x: 895, y: 235 }, selected: null, wide: false });
  const { x, y, zoom } = camera.state;
  assert.ok(zoom > 1.45);
  assert.ok(x > 620 && x + 480 / zoom <= 960 + 1e-9);
  assert.ok(y - 280 / zoom >= 0);
  for (const rotation of [-1, 0, 1]) {
    const width = rotation ? 560 : 960, height = rotation ? 960 : 560;
    const dx = 31 * zoom, dy = -18 * zoom;
    const point = camera.screenToWorld(width / 2 + (rotation ? -rotation * dy : dx),
      height / 2 + (rotation ? rotation * dx : dy), width, height, rotation);
    assert.ok(Math.abs(point.x - x - 31) < 1e-9);
    assert.ok(Math.abs(point.y - y + 18) < 1e-9);
  }
  for (let i = 0; i < 50; i++) camera.update(.04, { ball: { x: 480, y: 280 }, wide: true });
  assert.ok(camera.state.zoom < 1.001);
});

test('steering the automatically selected nearest defender into the ball wins it', () => {
  const match = openPlay();
  placeBall(match, { x: 460, y: 90, looseFor: 2 });
  match.step(.23);
  match.step(.23);
  const outfield = match.state.players.filter(player => !player.keeper && player.side === 0);
  const [defender, supportA, supportB, far, ...others] = outfield;
  for (const player of others) Object.assign(player, { x: 200, y: 440 });
  const opponent = match.state.players.find(player => !player.keeper && player.side === 1);
  Object.assign(opponent, { x: 400, y: 280, dx: -1, dy: 0 });
  Object.assign(defender, { x: 369, y: 280 });
  Object.assign(supportA, { x: 300, y: 230 });
  Object.assign(supportB, { x: 290, y: 320 });
  Object.assign(far, { x: 125, y: 280 });
  placeBall(match, { owner: opponent, x: 387, y: 280, lastTouch: 1 });
  match.state.selected = far;
  match.step(.02, { x: 1, y: 0 });
  assert.equal(match.state.selected, defender);
  assert.equal(match.state.ball.owner, defender);
  assert.ok(supportA.y < 230 && supportB.y > 320);
});

test('a directional pass hands control to the receiver while the ball is traveling', () => {
  const match = openPlay();
  const [passer, forward, back, wide, ...others] = match.state.players.filter(player => !player.keeper && player.side === 0);
  for (const player of others) Object.assign(player, { x: 190, y: 440 });
  Object.assign(passer, { x: 350, y: 280 });
  Object.assign(forward, { x: 470, y: 280 });
  Object.assign(back, { x: 270, y: 280 });
  Object.assign(wide, { x: 350, y: 410 });
  placeBall(match, { owner: passer, x: 363, y: 280, lastTouch: 0 });
  match.step(.02, { x: 1, y: 0 });
  match.action('through');
  assert.equal(match.state.selected, forward);
  assert.equal(match.state.ball.owner, null);
  assert.ok(match.state.ball.vx > 0);
  match.step(.02);
  assert.equal(match.state.selected, forward);
});

test('an eleven-a-side match preserves its result across halftime and changes ends', () => {
  const match = createFriendlyMatch({ formation: '5-3-2' });
  const { state } = match;
  assert.equal(state.players.filter(player => player.side === 0).length, 11);
  assert.equal(state.players.filter(player => player.side === 1).length, 11);
  assert.deepEqual(state.lineups, ['5-3-2', '4-3-3']);
  const keeper = state.players.find(player => player.side === 0 && player.keeper);
  match.action('pass');
  state.time = 45.01;
  match.step(.02);
  assert.equal(state.halftime, true);
  match.step(.02);
  assert.equal(state.time, 45);
  match.resumeHalf(7);
  assert.equal(state.half, 2);
  assert.equal(state.substitutions.length, 2);
  assert.equal(state.players.find(player => player.side === 0 && player.number === 12)?.side, 0);
  assert.ok(keeper.x > 800);
  assert.equal(state.restart.taker.side, 1);
  for (let i = 0; i < 20; i++) match.step(.04);
  placeBall(match, { x: 44, y: 245, vx: -550, shot: true, lastTouch: 0, looseFor: 1 });
  match.step(.03);
  assert.deepEqual(state.score, [1, 0]);
  assert.equal(state.goals[0].side, 0);
  for (let i = 0; i < 125; i++) match.step(.04);
  state.time = .01;
  match.step(.02);
  assert.equal(state.finished, true);
  assert.deepEqual(state.score, [1, 0]);
});

test('a human kickoff waits for Pass, and holding possession never triggers a pass', () => {
  const match = createFriendlyMatch();
  const taker = match.state.restart.taker;
  match.action('shoot');
  match.action('through');
  for (let i = 0; i < 300; i++) match.step(.04);
  assert.equal(match.state.restart.label, 'Kick-off');
  assert.equal(match.state.ball.owner, taker);
  assert.equal(match.state.stats[0].passes, 0);
  match.action('pass');
  assert.equal(match.state.restart, null);
  assert.equal(match.state.stats[0].passes, 1);

  const carrier = match.state.players.find(player => player.side === 0 && !player.keeper);
  for (const player of match.state.players.filter(player => player.side === 1)) {
    Object.assign(player, { x: 780, y: 100 });
  }
  Object.assign(carrier, { x: 160, y: 280 });
  placeBall(match, { owner: carrier, x: 173, y: 280 });
  for (let i = 0; i < 30; i++) match.step(.02, { x: 0, y: 1 });
  assert.equal(match.state.ball.owner, carrier);
  assert.equal(match.state.stats[0].passes, 1);
});

test('the stick direction can target a wide pass beyond a nearer forward teammate', () => {
  const match = openPlay();
  const [carrier, near, wide, ...others] = match.state.players.filter(player => player.side === 0 && !player.keeper);
  Object.assign(carrier, { x: 325, y: 225 });
  Object.assign(near, { x: 370, y: 225 });
  Object.assign(wide, { x: 330, y: 350 });
  for (const player of others) Object.assign(player, { x: 190, y: 120 });
  placeBall(match, { owner: carrier, x: 338, y: 225 });
  match.step(.02, { x: 0, y: 1 });
  match.action('pass');
  assert.equal(match.state.selected, wide);
  assert.ok(match.state.ball.vy > 200);
});

test('a pass recipient checks toward the ball even while the aiming stick stays held', () => {
  for (const action of ['pass', 'through']) {
    const match = openPlay();
    const { ball, players, stats } = match.state;
    const ourTeam = players.filter(player => player.side === 0 && !player.keeper);
    const [sender, receiver, ...others] = ourTeam;
    for (const player of [...others, ...players.filter(player => player.side === 1)]) {
      Object.assign(player, { x: 730, y: 100 });
    }
    Object.assign(sender, { x: 286, y: 280 });
    Object.assign(receiver, { x: 409, y: 280 });
    placeBall(match, { owner: sender, x: 300, y: 280, lastTouch: 0 });
    match.step(.02, { x: 1, y: 0 });
    match.action(action);
    assert.equal(match.state.selected, receiver);
    const completed = stats[0].completed;
    for (let i = 0; i < 90 && !ball.owner; i++) match.step(.016, { x: 1, y: 0 });
    assert.equal(ball.owner, receiver, action);
    assert.equal(stats[0].completed, completed + 1);
  }
});

test('off-ball teammates split into separate lanes around the controlled player', () => {
  const match = openPlay();
  const [carrier, lower, upper] = match.state.players.filter(player => player.side === 0 && !player.keeper);
  for (const player of match.state.players) {
    if (player.keeper) continue;
    Object.assign(player, { x: 730, y: 100 });
  }
  for (const player of [carrier, lower, upper]) Object.assign(player, { x: 245, y: 280 });
  placeBall(match, { owner: carrier, x: 258, y: 280, lastTouch: 0 });
  for (let i = 0; i < 30; i++) match.step(.016, { x: 1, y: 0 });
  assert.equal(match.state.selected, carrier);
  assert.ok(lower.y < 255 && upper.y > 305);
  assert.ok(Math.hypot(lower.x - upper.x, lower.y - upper.y) > 50);
});

test('3D kick contact holds the ball still until the timed release', () => {
  const cues = [];
  const match = createFriendlyMatch({ contactDelay: .1, onCue: cue => cues.push(cue) });
  match.action('pass');
  const ball = match.state.ball;
  const launch = { x: ball.x, y: ball.y };
  assert.ok(!cues.includes('kick'));
  match.step(.04);
  assert.deepEqual({ x: ball.x, y: ball.y }, launch);
  assert.ok(!cues.includes('kick'));
  match.step(.04);
  match.step(.04);
  assert.notDeepEqual({ x: ball.x, y: ball.y }, launch);
  assert.equal(cues.filter(cue => cue === 'kick').length, 1);
});
