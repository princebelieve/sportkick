const day = 24 * 60 * 60 * 1000;

export function passExpiresAt(paidAt) {
  const confirmed = Date.parse(paidAt);
  if (!Number.isFinite(confirmed)) throw new Error('A confirmed payment timestamp is required.');
  return new Date(confirmed + day).toISOString();
}

export function settlementFor({ matchId, stake, outcome, payments }) {
  if (!Number.isSafeInteger(stake) || stake <= 0 || stake > Number.MAX_SAFE_INTEGER / 2) {
    throw new Error('Stake must be a positive integer in kobo.');
  }
  if (!['home', 'away', 'draw', 'cancelled'].includes(outcome)) {
    throw new Error('A final match result is required.');
  }
  if (
    payments.length > 2 ||
    new Set(payments.map(payment => payment.side)).size !== payments.length ||
    new Set(payments.map(payment => payment.reference)).size !== payments.length ||
    payments.some(payment =>
      !['home', 'away'].includes(payment.side) ||
      !payment.reference ||
      payment.status !== 'confirmed' ||
      payment.amount !== stake
    )
  ) {
    throw new Error('Only distinct, confirmed match stakes may be settled.');
  }
  if (outcome !== 'cancelled' && payments.length !== 2) {
    throw new Error('Both players must fund the match.');
  }
  if (outcome === 'draw' || outcome === 'cancelled') {
    return payments.map(payment => ({
      kind: 'refund',
      reference: 'refund-' + matchId + '-' + payment.side,
      transaction: payment.reference,
      amount: stake,
    }));
  }
  return [{
    kind: 'transfer',
    reference: 'win-' + matchId,
    side: outcome,
    amount: stake * 2,
  }];
}
