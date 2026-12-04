import express from 'express';
import { createHash, randomBytes, randomUUID, scrypt as deriveKey, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import { MongoClient } from 'mongodb';
import { createPaystack } from './payments/paystack.mjs';
import { matchService } from './matches.mjs';
import { passExpiresAt } from './payments/rules.mjs';

const { MONGODB_URI, PAYSTACK_SECRET_KEY, PAYSTACK_WEBHOOK_SECRET, PUBLIC_ORIGIN = process.env.RENDER_EXTERNAL_URL ?? 'http://localhost:3000', PORT = 3000 } = process.env;
const operatorKey = process.env.PAYOUT_REVIEW_KEY;
const bankField = mode => mode === 'live' ? 'liveBankDestination' : 'testBankDestination';
const passPrice = Number(process.env.PASS_PRICE_KOBO ?? 10000);

const mode = PAYSTACK_SECRET_KEY?.startsWith('sk_live_') ? 'live' : 'test';
const paystack = PAYSTACK_SECRET_KEY && createPaystack({ secretKey: PAYSTACK_SECRET_KEY, signingSecret: PAYSTACK_WEBHOOK_SECRET || undefined });
const passColumn = mode === 'live' ? 'live_pass_until' : 'pass_until';
const scrypt = promisify(deriveKey);
const day = 86400000;
if (!Number.isSafeInteger(passPrice) || passPrice < 10000 || passPrice > 10000000) {
  throw new Error('Configure a valid pass price in kobo.');
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const client = MONGODB_URI && new MongoClient(MONGODB_URI);
const database = client && client.db('spotkick');
const store = { collection: name => database.collection(name), options: {} };

function transaction(fn) {
  return client.withSession(session => session.withTransaction(() => fn({
    collection: store.collection,
    options: { session },
  })));
}

// Serialize all ledger mutations for a player, including balance checks.
async function lockPlayers(db, ids) {
  for (const id of [...new Set(ids)].sort()) {
    await db.collection('players').updateOne({ _id: id }, { $inc: { ledgerVersion: 1 } }, db.options);
  }
}

function hash(value) {
  return createHash('sha256').update(value).digest('hex');
}

async function credentials(email, password) {
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
      typeof password !== 'string' || password.length < 12 || password.length > 128) {
    throw new HttpError(400, 'Enter an email and a password of 12 to 128 characters.');
  }
  return email.trim().toLowerCase();
}

async function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  return Buffer.concat([Buffer.from(salt, 'hex'), await scrypt(password, salt, 64)]);
}

function writeJson(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 65536) throw new HttpError(413, 'Request too large.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function parse(raw) {
  try {
    const body = JSON.parse(raw);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new HttpError(400, 'Invalid JSON.');
  }
}

async function getPlayer(req) {
  const token = req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!token) throw new HttpError(401, 'Sign in to open your wallet.');
  const session = await database.collection('sessions').findOne({ _id: hash(token), expires_at: { $gt: new Date() } });
  const player = session && await database.collection('players').findOne({ _id: session.player_id });
  if (!player) throw new HttpError(401, 'Sign in again.');
  return { ...player, id: player._id };
}

async function balance(db, playerId) {
  const [row] = await db.collection('wallet_entries').aggregate([
    { $match: { player_id: playerId, mode } },
    { $group: { _id: null, balance: { $sum: '$delta' } } },
  ], db.options).toArray();
  return row?.balance ?? 0;
}

async function record(db, reference, playerId, kind, delta) {
  await db.collection('wallet_entries').updateOne({ _id: reference }, {
    $setOnInsert: { player_id: playerId, kind, delta, mode, created_at: new Date() },
  }, { ...db.options, upsert: true });
}

async function orderByReference(reference, playerId) {
  if (typeof reference !== 'string') return null;
  const query = { reference, mode };
  if (playerId) query.player_id = playerId;
  return database.collection('payments').findOne(query);
}

async function reconcileCharge(order) {
  if (!order || order.kind === 'withdrawal' || order.status === 'confirmed') return order?.status;
  const payment = await paystack.verify(order);
  if (!payment) return 'pending';
  await transaction(async db => {
    await lockPlayers(db, [order.player_id]);
    const result = await db.collection('payments').updateOne(
      { reference: order.reference, status: 'pending' },
      { $set: { status: 'confirmed' } },
      db.options
    );
    if (!result.modifiedCount) return;
    if (order.kind === 'deposit') {
      await record(db, order.reference, order.player_id, 'deposit', order.amount);
    } else {
      await db.collection('players').updateOne(
        { _id: order.player_id },
        { $max: { [passColumn]: new Date(passExpiresAt(payment.paid_at)) } },
        db.options
      );
    }
  });
  return 'confirmed';
}

async function reconcileTransfer(order, event) {
  if (!order || order.kind !== 'withdrawal') return null;
  const data = event ?? await paystack.verifyTransfer(order.reference);
  if (data.reference !== order.reference || data.amount !== order.amount || data.currency !== 'NGN' || data.domain !== mode) {
    throw new Error('Paystack transfer did not match the stored withdrawal.');
  }
  return transaction(async db => {
    await lockPlayers(db, [order.player_id]);
    const current = await db.collection('payments').findOne({ reference: order.reference }, db.options);
    const old = current.status;
    let next = old;
    if (data.status === 'reversed' && old !== 'reversed') next = 'reversed';
    if (['failed', 'rejected', 'blocked', 'abandoned'].includes(data.status) && old === 'pending') next = 'failed';
    if (data.status === 'success' && old === 'pending') next = 'confirmed';
    await db.collection('payments').updateOne(
      { reference: order.reference },
      { $set: { status: next, providerStatus: data.status } },
      db.options
    );
    if (next !== old) {
      if (next === 'reversed' || next === 'failed') {
        await record(db, 'release-' + order.reference, order.player_id, 'withdrawal_release', order.amount);
      }
    }
    return next;
  });
}

function amountInKobo(value) {
  if (!Number.isSafeInteger(value) || value < 10000 || value > 10000000) {
    throw new HttpError(400, 'Enter an amount from ₦100 to ₦100,000.');
  }
  return value;
}
const match = matchService({ store, transaction, record, balance, lockPlayers, mode, passColumn, HttpError });

function requireOperator(req) {
  const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  if (!operatorKey || operatorKey.length < 32 || !token ||
      !timingSafeEqual(Buffer.from(hash(token), 'hex'), Buffer.from(hash(operatorKey), 'hex'))) {
    throw new HttpError(401, 'Withdrawal review access is required.');
  }
}

function bankDetails(body) {
  const { accountNumber, bankCode } = body;
  if (typeof accountNumber !== 'string' || !/^\d{10}$/.test(accountNumber) ||
      typeof bankCode !== 'string' || !/^\d{3,8}$/.test(bankCode)) {
    throw new HttpError(400, 'Enter a Nigerian bank code and a 10-digit account number.');
  }
  return { accountNumber, bankCode };
}

async function resolveBank(details) {
  const result = await paystack.resolveAccount(details);
  if (typeof result?.account_name !== 'string' || !result.account_name.trim() ||
      result.account_number !== details.accountNumber) {
    throw new HttpError(422, 'Paystack could not confirm this bank account.');
  }
  return result.account_name;
}

function publicBank(destination) {
  return destination ? { name: destination.name, lastFour: destination.lastFour, bankCode: destination.bankCode } : null;
}

async function route(req, res) {
  const path = new URL(req.url, PUBLIC_ORIGIN).pathname;
  if (req.headers.origin === PUBLIC_ORIGIN) {
    res.setHeader('Access-Control-Allow-Origin', PUBLIC_ORIGIN);
    res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') { res.writeHead(204).end(); return; }
  if (req.method === 'GET' && path === '/health') {
    if (client) await readyDatabase();
    writeJson(res, 200, { ok: true });
    return;
  }
  // In the deployed split, Render serves API operations only; Vercel serves user-facing pages.
  if (process.env.RENDER_EXTERNAL_URL && !path.startsWith('/api/')) {
    writeJson(res, 404, { error: 'Not found.' });
    return;
  }
  const asset = req.method === 'GET' && {
    '/': ['index.html', 'text/html'],
    '/operations/withdrawals': ['withdrawal-review.html', 'text/html'],
    '/sw.js': ['sw.js', 'text/javascript'],
    '/friendly-match.mjs': ['friendly-match.mjs', 'text/javascript'],
    '/game-audio.mjs': ['game-audio.mjs', 'text/javascript'],
    '/assets/audio/entrance.mp3': ['assets/audio/entrance.mp3', 'audio/mpeg'],
    '/assets/audio/crowd.mp3': ['assets/audio/crowd.mp3', 'audio/mpeg'],
    '/assets/audio/kick.mp3': ['assets/audio/kick.mp3', 'audio/mpeg'],
    '/assets/audio/goal.mp3': ['assets/audio/goal.mp3', 'audio/mpeg'],
    '/assets/audio/save.mp3': ['assets/audio/save.mp3', 'audio/mpeg'],
    '/assets/audio/miss.mp3': ['assets/audio/miss.mp3', 'audio/mpeg'],
    '/assets/audio/whistle.mp3': ['assets/audio/whistle.mp3', 'audio/mpeg'],
    '/practice.mjs': ['practice.mjs', 'text/javascript'],
    '/football-scene.mjs': ['football-scene.mjs', 'text/javascript'],
    '/kick-geometry.mjs': ['kick-geometry.mjs', 'text/javascript'],
    '/assets/WhatsApp%20Image%202026-12-03%20at%2012.43.12%20AM.jpeg': ['assets/WhatsApp%20Image%202026-12-03%20at%2012.43.12%20AM.jpeg', 'image/jpeg'],
    '/assets/wide-stadium.png': ['assets/wide-stadium.png', 'image/png'],
    '/assets/shooter-motion.webp': ['assets/shooter-motion.webp', 'image/webp'],
    '/assets/keeper-motion.webp': ['assets/keeper-motion.webp', 'image/webp'],
    '/assets/football.webp': ['assets/football.webp', 'image/webp'],
  }[path];
  if (Array.isArray(asset)) {
    const file = await readFile(new URL('./frontend/public/' + asset[0], import.meta.url));
    res.writeHead(200, { 'Content-Type': asset[1] + '; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(file);
    return;
  }
  if (!path.startsWith('/api/')) throw new HttpError(404, 'Page not found.');
  if (!client) throw new HttpError(503, 'The player database is not configured. Offline practice is available.');
  const paymentRoute = path.startsWith('/api/paystack/') || path.startsWith('/api/bank/') ||
    ['/api/checkout', '/api/refresh', '/api/withdraw', '/api/operations/withdrawals'].includes(path);
  if (paymentRoute && !paystack) throw new HttpError(503, 'Payments are not configured.');
  await readyDatabase();
  if (req.method === 'POST' && path === '/api/paystack/transfer-approval') {
    const body = parse(await readBody(req));
    const order = await orderByReference(body.reference);
    const valid = order?.kind === 'withdrawal' && order.status === 'pending' &&
      Date.now() - order.created_at.getTime() < 45 * 60 * 1000 &&
      body.amount === order.amount && body.recipient === order.recipient &&
      body.currency === 'NGN' && body.source === 'balance';
    writeJson(res, valid ? 200 : 400, { approved: Boolean(valid) });
    return;
  }
  if (path === '/api/operations/withdrawals') {
    requireOperator(req);
    if (req.method === 'GET') {
      const withdrawals = await database.collection('payments').find(
        { kind: 'withdrawal', status: 'pending', mode },
        { projection: { _id: 0, reference: 1, amount: 1, status: 1, created_at: 1, providerStatus: 1, lastFour: 1 } }
      ).sort({ created_at: 1 }).limit(100).toArray();
      writeJson(res, 200, { withdrawals });
      return;
    }
    if (req.method === 'POST') {
      const body = parse(await readBody(req));
      const order = await orderByReference(body.reference);
      if (order?.kind !== 'withdrawal') throw new HttpError(404, 'Withdrawal not found.');
      const status = await reconcileTransfer(order);
      writeJson(res, 200, { reference: order.reference, status });
      return;
    }
    throw new HttpError(405, 'Use GET to list or POST to reconcile.');
  }
  if (req.method === 'POST' && path === '/api/paystack/webhook') {
    const raw = await readBody(req);
    if (!paystack.authenticateWebhook(raw, req.headers['x-paystack-signature'])) {
      throw new HttpError(401, 'Invalid signature.');
    }
    const event = parse(raw);
    const order = await orderByReference(event.data?.reference);
    if (event.event === 'charge.success') await reconcileCharge(order);
    if (['transfer.success', 'transfer.failed', 'transfer.reversed'].includes(event.event)) await reconcileTransfer(order, event.data);
    writeJson(res, 200, { received: true });
    return;
  }
  const body = req.method === 'POST' ? parse(await readBody(req)) : {};
  if (req.method === 'POST' && ['/api/register','/api/login'].includes(path)) {
    const email = await credentials(body.email, body.password);
    let playerId;
    if (path === '/api/register') {
      playerId = randomUUID();
      const password = (await passwordHash(body.password)).toString('hex');
      try {
        await database.collection('players').insertOne({ _id: playerId, email, password });
      } catch (error) {
        if (error.code === 11000) throw new HttpError(409, 'Account already exists. Sign in.');
        throw error;
      }
    } else {
      const player = await database.collection('players').findOne({ email });
      const stored = player ? Buffer.from(player.password, 'hex') : null;
      const candidate = await passwordHash(body.password, stored?.subarray(0,16).toString('hex'));
      if (!stored || !timingSafeEqual(stored, candidate)) throw new HttpError(401, 'Email or password is incorrect.');
      playerId = player._id;
    }
    const token = randomBytes(32).toString('hex');
    await database.collection('sessions').insertOne({ _id: hash(token), player_id: playerId, expires_at: new Date(Date.now() + 7 * day) });
    writeJson(res, 200, { token });
    return;
  }
  const player = await getPlayer(req);
  const matchRoute = path.match(/^\/api\/match\/(create|view|join|cancel|pick)$/);
  if (req.method === 'POST' && matchRoute) {
    if (!paystack && ['create', 'join'].includes(matchRoute[1]) && Number(body.stake) > 0) {
      throw new HttpError(503, 'Staked matches require payments to be configured. Free matches are available.');
    }
    writeJson(res, 200, await match(matchRoute[1], player, body));
    return;
  }
  if (req.method === 'POST' && path === '/api/bank/resolve') {
    const details = bankDetails(body);
    writeJson(res, 200, { name: await resolveBank(details), lastFour: details.accountNumber.slice(-4) });
    return;
  }
  if (req.method === 'POST' && path === '/api/bank/save') {
    const details = bankDetails(body);
    const name = await resolveBank(details);
    if (body.confirmedName !== name) throw new HttpError(409, 'Confirm the account name before saving.');
    const { recipient_code: recipient } = await paystack.registerRecipient({ ...details, name });
    if (!recipient) throw new Error('Missing Paystack recipient.');
    const destination = { recipient, name, lastFour: details.accountNumber.slice(-4), bankCode: details.bankCode };
    await database.collection('players').updateOne({ _id: player.id }, { $set: { [bankField(mode)]: destination } });
    writeJson(res, 200, { bank: publicBank(destination) });
    return;
  }
  if (req.method === 'GET' && path === '/api/wallet') {
    const filter = { player_id: player.id, mode };
    const [payments, movements] = await Promise.all([
      database.collection('payments').find(filter, {
        projection: { _id: 0, reference: 1, kind: 1, amount: 1, status: 1, created_at: 1, providerStatus: 1 },
      }).sort({ created_at: -1 }).limit(50).toArray(),
      database.collection('wallet_entries').find({
        ...filter, kind: { $in: ['match_stake', 'stake_return', 'match_win'] },
      }).sort({ created_at: -1 }).limit(50).toArray(),
    ]);
    const history = [...payments, ...movements.map(entry => ({
      reference: entry._id, kind: entry.kind, amount: entry.delta,
      status: 'confirmed', created_at: entry.created_at,
    }))].sort((a, b) => b.created_at - a.created_at).slice(0, 50);
    writeJson(res, 200, { mode, available: await balance(store, player.id), passPrice, passUntil: player[passColumn], bank: publicBank(player[bankField(mode)]), history });
    return;
  }
  if (req.method === 'POST' && path === '/api/checkout') {
    if (!['deposit','pass'].includes(body.kind)) throw new HttpError(400, 'Invalid checkout type.');
    if (body.kind === 'pass' && player[passColumn] > new Date()) {
      throw new HttpError(409, 'Your 24-hour board pass is already active.');
    }
    const order = { reference: body.kind + '-' + randomUUID(), amount: body.kind === 'pass' ? passPrice : amountInKobo(body.amount) };
    await database.collection('payments').insertOne({
      ...order, player_id: player.id, kind: body.kind, mode, status: 'pending', created_at: new Date(),
    });
    const checkout = await paystack.initialize(order, player.email, new URL('/', PUBLIC_ORIGIN).href);
    writeJson(res, 200, { url: checkout.authorization_url });
    return;
  }
  if (req.method === 'POST' && path === '/api/refresh') {
    const order = await orderByReference(body.reference, player.id);
    if (!order) throw new HttpError(404, 'Transaction not found.');
    const status = order.kind === 'withdrawal' ? await reconcileTransfer(order) : await reconcileCharge(order);
    writeJson(res, 200, { status });
    return;
  }
  if (req.method === 'POST' && path === '/api/withdraw') {
    const amount = amountInKobo(body.amount);
    if ((await balance(store, player.id)) < amount) throw new HttpError(409, 'Your available balance is too low.');
    if (typeof body.requestId !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(body.requestId)) {
      throw new HttpError(400, 'Invalid withdrawal request.');
    }
    const reference = 'withdraw-' + player.id + '-' + body.requestId;
    const destination = player[bankField(mode)];
    if (!destination) throw new HttpError(409, 'Confirm and save a bank account first.');
    const { recipient, lastFour } = destination;
    const inserted = await transaction(async db => {
      await lockPlayers(db, [player.id]);
      const existing = await db.collection('payments').findOne({ reference }, db.options);
      if (existing) return false;
      if (await balance(db, player.id) < amount) throw new HttpError(409, 'Your available balance is too low.');
      await db.collection('payments').insertOne({
        reference, player_id: player.id, kind: 'withdrawal', amount, mode, recipient, lastFour,
        status: 'pending', created_at: new Date(),
      }, db.options);
      await record(db, reference, player.id, 'withdrawal', -amount);
      return true;
    });
    if (inserted) {
      try {
        const sent = await paystack.transfer({ reference, amount, recipient });
        const order = await orderByReference(reference);
        if (sent.status === 'success') await reconcileTransfer(order);
        else await database.collection('payments').updateOne(
          { reference, status: 'pending', providerStatus: { $exists: false } },
          { $set: { providerStatus: sent.status } }
        );
      } catch {
        console.warn('Withdrawal awaiting Paystack reconciliation', reference);
      }
    }
    writeJson(res, 202, { reference });
    return;
  }
  throw new HttpError(404, 'Page not found.');
}

let databaseReady;
function readyDatabase() {
  databaseReady ??= initializeDatabase().catch(error => {
    databaseReady = undefined;
    throw error;
  });
  return databaseReady;
}

async function initializeDatabase() {
  await client.connect();
  await Promise.all([
  database.collection('players').createIndex({ email: 1 }, { unique: true }),
  database.collection('sessions').createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 }),
  database.collection('payments').createIndex({ reference: 1 }, { unique: true }),
  database.collection('payments').createIndex({ player_id: 1, mode: 1, created_at: -1 }),
  database.collection('wallet_entries').createIndex({ player_id: 1, mode: 1, created_at: -1 }),
  database.createCollection('matches').catch(error => {
    if (error.code !== 48) throw error;
  }),
  ]);
}
const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => route(req, res).catch(next));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (!err.status) console.error(err.message);
  writeJson(res, err.status ?? 502, { error: err.status ? err.message : 'Could not complete the request. Check your history before retrying.' });
});
app.listen(Number(PORT), '0.0.0.0');
