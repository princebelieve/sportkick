import express from 'express';
import { createHash, randomBytes, randomUUID, scrypt as deriveKey, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { createPaystack } from './payments/paystack.mjs';
import { matchService } from './matches.mjs';
import { passExpiresAt } from './payments/rules.mjs';

const { DATABASE_URL, PAYSTACK_SECRET_KEY, PAYSTACK_WEBHOOK_SECRET, PUBLIC_ORIGIN = process.env.RENDER_EXTERNAL_URL ?? 'http://localhost:3000', PORT = 3000 } = process.env;
const passPrice = Number(process.env.PASS_PRICE_KOBO ?? 10000);
const pool = new pg.Pool({ connectionString: DATABASE_URL });
const mode = PAYSTACK_SECRET_KEY?.startsWith('sk_live_') ? 'live' : 'test';
const paystack = createPaystack({ secretKey: PAYSTACK_SECRET_KEY, signingSecret: PAYSTACK_WEBHOOK_SECRET });
const passColumn = mode === 'live' ? 'live_pass_until' : 'pass_until';
const scrypt = promisify(deriveKey);
const day = 86400000;
if (!DATABASE_URL || !Number.isSafeInteger(passPrice) || passPrice < 10000 || passPrice > 10000000) {
  throw new Error('Configure DATABASE_URL and a valid price in kobo.');
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function transaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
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
  const { rows: [player] } = await pool.query(
    'SELECT players.* FROM sessions JOIN players ON players.id=player_id WHERE token_hash=$1 AND expires_at > now()',
    [hash(token)]
  );
  if (!player) throw new HttpError(401, 'Sign in again.');
  return player;
}

async function balance(db, playerId) {
  const { rows: [row] } = await db.query(
    'SELECT COALESCE(sum(delta), 0) AS balance FROM wallet_entries WHERE player_id=$1 AND mode=$2',
    [playerId, mode]
  );
  return Number(row.balance);
}

async function record(db, reference, playerId, kind, delta) {
  await db.query(
    'INSERT INTO wallet_entries (id,player_id,kind,delta,mode) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING',
    [reference, playerId, kind, delta, mode]
  );
}

async function orderByReference(reference, playerId) {
  if (typeof reference !== 'string') return null;
  const { rows: [row] } = await pool.query(
    'SELECT * FROM payments WHERE reference=$1 AND mode=$2 AND ($3::uuid IS NULL OR player_id=$3)',
    [reference, mode, playerId ?? null]
  );
  return row;
}

async function reconcileCharge(order) {
  if (!order || order.kind === 'withdrawal' || order.status === 'confirmed') return order?.status;
  const payment = await paystack.verify(order);
  if (!payment) return 'pending';
  await transaction(async db => {
    await db.query('SELECT id FROM players WHERE id=$1 FOR UPDATE', [order.player_id]);
    const result = await db.query(
      "UPDATE payments SET status='confirmed' WHERE reference=$1 AND status='pending' RETURNING reference",
      [order.reference]
    );
    if (!result.rowCount) return;
    if (order.kind === 'deposit') {
      await record(db, order.reference, order.player_id, 'deposit', order.amount);
    } else {
      await db.query(
        'UPDATE players SET ' + passColumn + '=GREATEST(' + passColumn + ',$2::timestamptz) WHERE id=$1',
        [order.player_id, passExpiresAt(payment.paid_at)]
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
    await db.query('SELECT id FROM players WHERE id=$1 FOR UPDATE', [order.player_id]);
    const { rows: [current] } = await db.query('SELECT status FROM payments WHERE reference=$1 FOR UPDATE', [order.reference]);
    const old = current.status;
    let next = old;
    if (data.status === 'reversed' && old !== 'reversed') next = 'reversed';
    if (data.status === 'failed' && old === 'pending') next = 'failed';
    if (data.status === 'success' && old === 'pending') next = 'confirmed';
    if (next !== old) {
      await db.query('UPDATE payments SET status=$2 WHERE reference=$1', [order.reference, next]);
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
const match = matchService({ transaction, record, balance, mode, passColumn, HttpError });

async function route(req, res) {
  const path = new URL(req.url, PUBLIC_ORIGIN).pathname;
  if (req.headers.origin === PUBLIC_ORIGIN) {
    res.setHeader('Access-Control-Allow-Origin', PUBLIC_ORIGIN);
    res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') { res.writeHead(204).end(); return; }
  if (req.method === 'GET' && path === '/health') { writeJson(res, 200, { ok: true }); return; }
  if (req.method === 'GET' && path === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(await readFile(new URL('./public/index.html', import.meta.url)));
    return;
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
      const created = await pool.query(
        'INSERT INTO players (id,email,password) VALUES ($1,$2,$3) ON CONFLICT (email) DO NOTHING RETURNING id',
        [playerId, email, password]
      );
      if (!created.rowCount) throw new HttpError(409, 'Account already exists. Sign in.');
    } else {
      const { rows: [player] } = await pool.query('SELECT id,password FROM players WHERE email=$1', [email]);
      const stored = player ? Buffer.from(player.password, 'hex') : null;
      const candidate = await passwordHash(body.password, stored?.subarray(0,16).toString('hex'));
      if (!stored || !timingSafeEqual(stored, candidate)) throw new HttpError(401, 'Email or password is incorrect.');
      playerId = player.id;
    }
    const token = randomBytes(32).toString('hex');
    await pool.query('INSERT INTO sessions VALUES ($1,$2,$3)', [hash(token), playerId, new Date(Date.now() + 7 * day)]);
    writeJson(res, 200, { token });
    return;
  }
  const player = await getPlayer(req);
  const matchRoute = path.match(/^\/api\/match\/(create|view|join|cancel|pick)$/);
  if (req.method === 'POST' && matchRoute) {
    writeJson(res, 200, await match(matchRoute[1], player, body));
    return;
  }
  if (req.method === 'GET' && path === '/api/wallet') {
    const { rows: history } = await pool.query(
      `SELECT reference, kind, amount, status, created_at FROM payments WHERE player_id=$1 AND mode=$2
       UNION ALL SELECT id, kind, delta, 'confirmed', created_at FROM wallet_entries
       WHERE player_id=$1 AND mode=$2 AND kind IN ('match_stake','stake_return','match_win')
       ORDER BY created_at DESC LIMIT 50`,
      [player.id, mode]
    );
    writeJson(res, 200, { mode, available: await balance(pool, player.id), passPrice, passUntil: player[passColumn], history });
    return;
  }
  if (req.method === 'POST' && path === '/api/checkout') {
    if (!['deposit','pass'].includes(body.kind)) throw new HttpError(400, 'Invalid checkout type.');
    const order = { reference: body.kind + '-' + randomUUID(), amount: body.kind === 'pass' ? passPrice : amountInKobo(body.amount) };
    await pool.query(
      'INSERT INTO payments (reference,player_id,kind,amount,mode) VALUES ($1,$2,$3,$4,$5)',
      [order.reference, player.id, body.kind, order.amount, mode]
    );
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
    if ((await balance(pool, player.id)) < amount) throw new HttpError(409, 'Your available balance is too low.');
    if (typeof body.name !== 'string' || body.name.trim().length < 2 || body.name.length > 100 ||
        typeof body.bankCode !== 'string' || !/^\d{3,8}$/.test(body.bankCode) ||
        typeof body.accountNumber !== 'string' || !/^\d{10}$/.test(body.accountNumber) ||
        typeof body.requestId !== 'string' || !/^[0-9a-f-]{36}$/.test(body.requestId)) {
      throw new HttpError(400, 'Enter a Nigerian bank code and a 10-digit bank account.');
    }
    const reference = 'withdraw-' + player.id + '-' + body.requestId;
    const destination = await paystack.registerRecipient(body);
    const recipient = destination.recipient_code;
    if (!recipient) throw new Error('Missing transfer recipient.');
    const inserted = await transaction(async db => {
      await db.query('SELECT id FROM players WHERE id=$1 FOR UPDATE', [player.id]);
      const existing = await db.query('SELECT reference FROM payments WHERE reference=$1', [reference]);
      if (existing.rowCount) return false;
      if (await balance(db, player.id) < amount) throw new HttpError(409, 'Your available balance is too low.');
      await db.query(
        "INSERT INTO payments (reference,player_id,kind,amount,mode,recipient) VALUES ($1,$2,'withdrawal',$3,$4,$5)",
        [reference, player.id, amount, mode, recipient]
      );
      await record(db, reference, player.id, 'withdrawal', -amount);
      return true;
    });
    if (inserted) {
      try {
        const sent = await paystack.transfer({ reference, amount, recipient });
        if (sent.status === 'success') await reconcileTransfer(await orderByReference(reference));
      } catch {
        console.warn('Withdrawal awaiting Paystack reconciliation', reference);
      }
    }
    writeJson(res, 202, { reference });
    return;
  }
  throw new HttpError(404, 'Page not found.');
}

await pool.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => route(req, res).catch(next));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (!err.status) console.error(err.message);
  writeJson(res, err.status ?? 502, { error: err.status ? err.message : 'Could not complete the request. Check your history before retrying.' });
});
app.listen(Number(PORT), '0.0.0.0');

