import { createHmac, timingSafeEqual } from 'node:crypto';

const origin = 'https://api.paystack.co';

export function createPaystack({ secretKey, signingSecret = secretKey, fetch: request = globalThis.fetch }) {
  const mode = typeof secretKey === 'string' ? /^sk_(test|live)_.+$/.exec(secretKey)?.[1] : undefined;
  if (!mode || !signingSecret) {
    throw new Error('Set a Paystack secret key for the configured environment.');
  }

  async function call(path, body) {
    const response = await request(origin + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Authorization: 'Bearer ' + secretKey, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    const result = await response.json();
    if (!response.ok || result.status !== true) {
      throw new Error('Paystack request failed with HTTP ' + response.status);
    }
    return result.data;
  }

  return {
    initialize(order, email, callbackUrl) {
      return call('/transaction/initialize', {
        reference: order.reference,
        amount: order.amount,
        currency: 'NGN',
        email,
        callback_url: callbackUrl,
      });
    },
    async verify(order) {
      const transaction = await call('/transaction/verify/' + encodeURIComponent(order.reference));
      if (
        transaction.reference !== order.reference ||
        transaction.domain !== mode ||
        transaction.currency !== 'NGN' ||
        transaction.amount !== order.amount
      ) {
        throw new Error('Paystack verification did not match the stored order.');
      }
      return transaction.status === 'success' ? transaction : null;
    },
    resolveAccount({ accountNumber, bankCode }) {
      const query = new URLSearchParams({ account_number: accountNumber, bank_code: bankCode });
      return call('/bank/resolve?' + query);
    },
    registerRecipient({ name, accountNumber, bankCode }) {
      return call('/transferrecipient', {
        type: 'nuban',
        name,
        account_number: accountNumber,
        bank_code: bankCode,
        currency: 'NGN',
      });
    },
    transfer({ reference, amount, recipient }) {
      return call('/transfer', { source: 'balance', currency: 'NGN', reference, amount, recipient });
    },
    verifyTransfer(reference) {
      return call('/transfer/verify/' + encodeURIComponent(reference));
    },
    refund({ transaction, amount }) {
      return call('/refund', { transaction, amount, currency: 'NGN' });
    },
    authenticateWebhook(rawBody, signature) {
      if (!Buffer.isBuffer(rawBody) || typeof signature !== 'string' || !/^[0-9a-f]{128}$/i.test(signature)) {
        return false;
      }
      const expected = createHmac('sha512', signingSecret).update(rawBody).digest();
      return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
    },
  };
}
