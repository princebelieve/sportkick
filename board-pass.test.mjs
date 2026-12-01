import test from 'node:test';
import assert from 'node:assert/strict';
import { matchService } from './matches.mjs';

test('each player needs an active pass to stake, while a free match needs neither', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const players = { home: {}, away: {} };
  let room;
  const debits = [];
  const store = { collection: name => name === 'players'
    ? { findOne: async ({ _id }) => players[_id] }
    : {
        findOne: async ({ _id }) => room?._id === _id ? room : null,
        insertOne: async value => { room = value; },
        updateOne: async (_, { $set }) => { Object.assign(room, $set); },
      }, options: {} };
  const match = matchService({
    store, transaction: fn => fn(store), record: async (_, ref) => debits.push(ref),
    balance: async () => 50000, lockPlayers: async () => {}, mode: 'test',
    passColumn: 'pass_until', HttpError: class extends Error { constructor(status, message) { super(message); this.status = status; } },
  });
  await assert.rejects(match('create', { id: 'home' }, { id, stake: 10000 }), /board pass/);
  players.home.pass_until = new Date(Date.now() + 60000);
  await match('create', { id: 'home' }, { id, stake: 10000 });
  players.away.pass_until = new Date(Date.now() - 60000);
  await assert.rejects(match('join', { id: 'away' }, { id, stake: 10000 }), /board pass/);
  players.away.pass_until = new Date(Date.now() + 60000);
  await match('join', { id: 'away' }, { id, stake: 10000 });
  assert.equal(debits.length, 2);
  room = undefined;
  players.home = players.away = {};
  await match('create', { id: 'home' }, { id, stake: 0 });
  await match('join', { id: 'away' }, { id, stake: 0 });
  assert.equal(room.status, 'active');
  assert.equal(debits.length, 2);
});
