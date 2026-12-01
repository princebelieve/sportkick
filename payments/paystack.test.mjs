import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { createPaystack } from './paystack.mjs';
import { passExpiresAt, settlementFor } from './rules.mjs';

test('verification checks the stored amount and environment', async () => {
  const order = { reference: 'stake-match-home', amount: 50000 };
  let transaction = { ...order, currency: 'NGN', status: 'success', domain: 'test' };
  const api = createPaystack({
    secretKey: 'sk_test_example',
    fetch: async (url, options) => {
      assert.equal(url, 'https://api.paystack.co/transaction/verify/stake-match-home');
      assert.equal(options.headers.Authorization, 'Bearer sk_test_example');
      return Response.json({ status: true, data: transaction });
    },
  });
  assert.deepEqual(await api.verify(order), transaction);
  transaction = { ...transaction, status: 'pending' };
  assert.equal(await api.verify(order), null);
  transaction = { ...transaction, amount: 1 };
  await assert.rejects(api.verify(order), /did not match/);
  transaction = { ...order, currency: 'NGN', status: 'success', domain: 'live' };
  await assert.rejects(api.verify(order), /did not match/);
});

test('webhook signature covers the original bytes', () => {
  const api = createPaystack({ secretKey: 'sk_test_example' });
  const body = Buffer.from('{"event":"charge.success"}');
  const signature = createHmac('sha512', 'sk_test_example').update(body).digest('hex');
  assert.equal(api.authenticateWebhook(body, signature), true);
  assert.equal(api.authenticateWebhook(Buffer.from('{"event": "charge.success"}'), signature), false);
  assert.equal(api.authenticateWebhook(body, 'bad'), false);
});

test('wins, draws, cancellations and pass expiry use deterministic amounts', () => {
  const payments = ['home', 'away'].map(side => ({ side, reference: side, amount: 50000, status: 'confirmed' }));
  const match = { matchId: 'room', stake: 50000, payments };
  assert.deepEqual(settlementFor({ ...match, outcome: 'away' }), [
    { kind: 'transfer', reference: 'win-room', side: 'away', amount: 100000 },
  ]);
  assert.deepEqual(settlementFor({ ...match, outcome: 'draw' }).map(job => job.amount), [50000, 50000]);
  assert.equal(settlementFor({ ...match, outcome: 'cancelled', payments: payments.slice(0, 1) }).length, 1);
  assert.throws(() => settlementFor({ ...match, outcome: 'home', payments: payments.slice(0, 1) }));
  assert.equal(passExpiresAt('2026-12-01T17:30:00+01:00'), '2026-12-02T16:30:00.000Z');
});

test('a live key verifies live transactions without a mode setting', async () => {
  const order = { reference: 'stake-live-home', amount: 50000 };
  const transaction = { ...order, currency: 'NGN', status: 'success', domain: 'live' };
  const api = createPaystack({
    secretKey: 'sk_live_example',
    fetch: async () => Response.json({ status: true, data: transaction }),
  });
  assert.deepEqual(await api.verify(order), transaction);
  assert.throws(() => createPaystack({ secretKey: 'pk_test_example' }), /secret key/);
});

test('bank verification and recipient registration send the Nigerian destination', async () => {
  const calls = [];
  const api = createPaystack({
    secretKey: 'sk_test_example',
    fetch: async (url, options) => {
      calls.push({ url, options });
      return Response.json({ status: true, data: { account_name: 'Example Name', recipient_code: 'RCP_example' } });
    },
  });
  const details = { accountNumber: '0123456789', bankCode: '058' };
  const { account_name: name } = await api.resolveAccount(details);
  await api.registerRecipient({ ...details, name });
  assert.match(calls[0].url, /bank\/resolve\?account_number=0123456789&bank_code=058$/);
  assert.deepEqual(JSON.parse(calls[1].options.body), {
    type: 'nuban', name: 'Example Name', account_number: '0123456789', bank_code: '058', currency: 'NGN',
  });
});
