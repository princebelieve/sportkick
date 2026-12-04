import test from 'node:test';
import assert from 'node:assert/strict';
import { kickTimeline, kickArrival, simulateKick } from './frontend/public/kick-geometry.mjs';
import { matchService } from './matches.mjs';

const point = { x: .78, y: .44 };
const ball = { x: .41, y: .91 };

test('same target and same dive direction catch early but concede when late', () => {
  const shot = { aim: point, ball };
  const early = simulateKick(shot, { aim: point, diveAt: .44 });
  assert.equal(early.outcome, 'caught');
  assert.ok(early.impactPhase <= kickTimeline.arrival);
  assert.equal(simulateKick(shot, { aim: point, diveAt: .72 }).outcome, 'goal');
  assert.equal(simulateKick(shot, { aim: { x: .2, y: .44 }, diveAt: .44 }).outcome, 'goal');
  assert.equal(simulateKick({ aim: { x: .91, y: .2 }, ball }, { spot: 4 }).outcome, 'over');
});

test('server owns the shot clock, hides the target until contact, and commits exactly one result', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  let time = 10_000;
  let room = { _id: id, home: 'a', away: 'b', status: 'active', mode: 'test', timedKicks: true, picks: {}, kicks: [] };
  const store = { options: {}, collection: () => ({
    findOne: async () => room,
    updateOne: async (_, { $set }) => { room = { ...room, ...$set }; },
  }) };
  class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
  const match = matchService({ store, transaction: fn => fn(store), mode: 'test', HttpError, now: () => time });
  const move = { id, kick: 0, spot: 2, aim: point };
  await assert.rejects(match('pick', { id: 'b' }, move), /Wait for the shooter/);
  await assert.rejects(match('pick', { id: 'a' }, { ...move, ball, speed: 9 }), /valid action speed/);
  const shot = await match('pick', { id: 'a' }, { ...move, ball, speed: .9 });
  const start = shot.liveKick.startsAt;
  assert.equal((await match('view', { id: 'b' }, { id })).liveKick.aim, undefined);
  time = start + kickTimeline.duration * .48;
  const dive = await match('pick', { id: 'b' }, { ...move, diveAt: .01, speed: 1.2 });
  assert.deepEqual(dive.liveKick.aim, point);
  assert.equal(dive.liveKick.visibleDive.diveAt, .48);
  assert.equal(dive.liveKick.shotSpeed, .9);
  assert.equal(dive.liveKick.visibleDive.speed, 1.2);
  assert.equal(dive.kicks.length, 0);
  time = start + kickTimeline.duration * kickTimeline.arrival + 1;
  assert.equal((await match('view', { id: 'a' }, { id })).kicks.length, 0);
  time = start + kickTimeline.duration * kickArrival(point, .9) + 1;
  const settled = await match('view', { id: 'a' }, { id });
  assert.equal(settled.kicks[0].shotSpeed, .9);
  assert.equal(settled.kicks[0].diveSpeed, 1.2);
  assert.equal(settled.kicks[0].outcome, 'caught');
  assert.equal((await match('view', { id: 'b' }, { id })).kicks.length, 1);
});
