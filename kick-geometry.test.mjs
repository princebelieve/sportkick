import assert from 'node:assert/strict';
import test from 'node:test';
import { goalZone, resolveKick } from './frontend/public/kick-geometry.mjs';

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
