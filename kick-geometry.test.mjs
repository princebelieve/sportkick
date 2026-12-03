import assert from 'node:assert/strict';
import test from 'node:test';
import { computerDive, computerShot, keepingDrillShots } from './frontend/public/practice.mjs';
import { goalZone, resolveKick, kickOutcome } from './frontend/public/kick-geometry.mjs';

test('a close dive saves across the old zone boundary', () => {
  const shot = { aim: { x: .37, y: .53 } };
  const dive = { aim: { x: .39, y: .58 } };
  assert.notEqual(goalZone(shot.aim), goalZone(dive.aim));
  assert.equal(resolveKick(shot, dive), false);
});

test('a keeper can miss a shot even when both picks are within the same old zone', () => {
  const shot = { aim: { x: .13, y: .34 } };
  const dive = { aim: { x: .35, y: .54 } };
  assert.equal(goalZone(shot.aim), goalZone(dive.aim));
  assert.equal(resolveKick(shot, dive), true);
});

test('existing zone-only matches keep their original scoring', () => {
  assert.equal(resolveKick({ spot: 1 }, { spot: 1 }), false);
  assert.equal(resolveKick({ spot: 1 }, { spot: 2 }), true);
});

test('the ball can go wide, clear the crossbar, be caught, or be parried', () => {
  const keeper = { aim: { x: .50, y: .55 } };
  assert.equal(kickOutcome({ aim: { x: .05, y: .50 } }, keeper), 'wide');
  assert.equal(kickOutcome({ aim: { x: .50, y: .23 } }, keeper), 'over');
  assert.equal(kickOutcome({ aim: { x: .51, y: .54 } }, keeper), 'caught');
  assert.equal(kickOutcome({ aim: { x: .59, y: .55 } }, keeper), 'saved');
  assert.equal(kickOutcome({ aim: { x: .76, y: .55 } }, keeper), 'goal');
});

test('training keeper can catch or miss the same shot and computer can miss the goal', () => {
  const aim = { x: .29, y: .45 };
  const draws = (...values) => () => values.shift();
  assert.equal(kickOutcome({ aim }, { aim: computerDive(aim, draws(.1, .5, .5)) }), 'caught');
  assert.equal(kickOutcome({ aim }, { aim: computerDive(aim, draws(.9, .95, .95)) }), 'goal');
  const attempt = computerShot(draws(.9, .1, .5));
  assert.equal(kickOutcome({ aim: attempt }, { aim }), 'over');
});

test('one dive rule covers all keeper drill positions and the wrong direction concedes', () => {
  for (const aim of keepingDrillShots) {
    assert.equal(kickOutcome({ aim }, { aim }), 'caught');
    const wrongSide = { x: aim.x < .5 ? .90 : .12, y: aim.y };
    assert.equal(kickOutcome({ aim }, { aim: wrongSide }), 'goal');
  }
});
