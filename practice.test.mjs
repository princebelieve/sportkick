import assert from 'node:assert/strict';
import test from 'node:test';
import { playPracticeKick, startPractice } from './frontend/public/practice.mjs';

test('practice alternates five shots for each side and stops at ten', () => {
  let state = startPractice();
  for (let kick = 0; kick < 10; kick++) state = playPracticeKick(state, 0, 1);
  assert.deepEqual(state, { kick: 10, player: 5, computer: 5, last: 'Computer scored' });
  assert.equal(playPracticeKick(state, 0, 1), state);
});

test('matching zones are saved and invalid zones do not advance the match', () => {
  const initial = startPractice();
  assert.equal(playPracticeKick(initial, -1), initial);
  const next = playPracticeKick(initial, 4, 4);
  assert.equal(next.last, 'Computer saved');
  assert.equal(playPracticeKick(next, 4, 4).last, 'You saved');
});
