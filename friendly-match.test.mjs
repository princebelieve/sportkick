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

test('the last touch decides a kick-in, goal clearance or corner', () => {
  const sideline = openPlay();
  placeBall(sideline, { x: 450, y: 524, vy: 200, lastTouch: 0 });
  sideline.step(.02);
  assert.equal(sideline.state.restart.label, 'Kick-in');
  assert.equal(sideline.state.restart.taker.side, 1);
  const stoppedAt = sideline.state.time;
  sideline.step(.15);
  assert.equal(sideline.state.time, stoppedAt);

  for (const lastTouch of [0, 1]) {
    const endline = openPlay();
    placeBall(endline, { x: 924, y: 180, vx: 200, lastTouch });
    endline.step(.02);
    assert.equal(endline.state.restart.label, lastTouch ? 'Corner kick' : 'Goal clearance');
    assert.equal(endline.state.restart.taker.keeper, lastTouch === 0);
  }
});

test('the keeper handles an opponent shot inside the box and must release in four seconds', () => {
  const match = openPlay();
  match.action('keeper');
  const keeper = match.state.selected;
  placeBall(match, { x: keeper.x + 18, y: keeper.y, lastTouch: 1, shot: true });
  match.step(.02);
  assert.equal(match.state.ball.owner, keeper);
  assert.equal(match.state.ball.held, true);
  for (let frame = 0; frame < 101; frame++) match.step(.04);
  assert.equal(match.state.restart.label, 'Indirect free kick');
  assert.equal(match.state.restart.taker.side, 1);

  const outside = openPlay();
  outside.action('keeper');
  const outKeeper = outside.state.selected;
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
