import { query, withTransaction } from '../db/pool.js';

export interface CreditSummary {
  balance: number;
  monthlyAllowance: number;
  lifetimeConsumed: number;
  lastAllowanceResetAt: string;
}

export async function getCreditSummary(creatorId: string): Promise<CreditSummary> {
  const res = await query<{
    balance: number;
    monthly_allowance: number;
    lifetime_consumed: number;
    last_allowance_reset_at: string;
  }>(
    `SELECT balance, monthly_allowance, lifetime_consumed, last_allowance_reset_at
     FROM ai_credit_balances
     WHERE creator_id = $1`,
    [creatorId]
  );
  const row = res.rows[0];
  if (!row) {
    return {
      balance: 0,
      monthlyAllowance: 0,
      lifetimeConsumed: 0,
      lastAllowanceResetAt: new Date().toISOString(),
    };
  }
  return {
    balance: row.balance,
    monthlyAllowance: row.monthly_allowance,
    lifetimeConsumed: row.lifetime_consumed,
    lastAllowanceResetAt: row.last_allowance_reset_at,
  };
}

export async function deductCredits(params: {
  creatorId: string;
  amount: number;
  idempotencyKey: string;
  description: string;
  metadata?: Record<string, unknown>;
}): Promise<{ deducted: boolean; newBalance: number; duplicate?: boolean }> {
  const { creatorId, amount, idempotencyKey, description, metadata = {} } = params;
  if (amount <= 0) {
    const summary = await getCreditSummary(creatorId);
    return { deducted: false, newBalance: summary.balance };
  }

  return withTransaction(async (client) => {
    const dupCheck = await client.query(
      `SELECT id FROM credit_transactions WHERE idempotency_key = $1`,
      [idempotencyKey]
    );
    if (dupCheck.rows.length > 0) {
      const bal = await client.query<{ balance: number }>(
        `SELECT balance FROM ai_credit_balances WHERE creator_id = $1`,
        [creatorId]
      );
      return { deducted: false, newBalance: bal.rows[0]?.balance ?? 0, duplicate: true };
    }

    const balRes = await client.query<{ balance: number }>(
      `SELECT balance FROM ai_credit_balances WHERE creator_id = $1 FOR UPDATE`,
      [creatorId]
    );
    const current = balRes.rows[0]?.balance ?? 0;
    if (current < amount) {
      return { deducted: false, newBalance: current };
    }

    const updated = await client.query<{ balance: number }>(
      `UPDATE ai_credit_balances
       SET balance = balance - $2,
           lifetime_consumed = lifetime_consumed + $2,
           updated_at = NOW()
       WHERE creator_id = $1
       RETURNING balance`,
      [creatorId, amount]
    );

    await client.query(
      `INSERT INTO credit_transactions (creator_id, amount, tx_type, idempotency_key, description, metadata)
       VALUES ($1, $2, 'consumption', $3, $4, $5)`,
      [creatorId, -amount, idempotencyKey, description, JSON.stringify(metadata)]
    );

    return { deducted: true, newBalance: updated.rows[0].balance };
  });
}

export async function grantCredits(params: {
  creatorId: string;
  amount: number;
  txType: 'allowance' | 'purchase' | 'refund' | 'admin_adjustment';
  idempotencyKey: string;
  description: string;
  metadata?: Record<string, unknown>;
}): Promise<{ granted: boolean; newBalance: number; duplicate?: boolean }> {
  const { creatorId, amount, txType, idempotencyKey, description, metadata = {} } = params;
  if (amount <= 0) {
    const summary = await getCreditSummary(creatorId);
    return { granted: false, newBalance: summary.balance };
  }

  return withTransaction(async (client) => {
    const dupCheck = await client.query(
      `SELECT id FROM credit_transactions WHERE idempotency_key = $1`,
      [idempotencyKey]
    );
    if (dupCheck.rows.length > 0) {
      const bal = await client.query<{ balance: number }>(
        `SELECT balance FROM ai_credit_balances WHERE creator_id = $1`,
        [creatorId]
      );
      return { granted: false, newBalance: bal.rows[0]?.balance ?? 0, duplicate: true };
    }

    const updated = await client.query<{ balance: number }>(
      `INSERT INTO ai_credit_balances (creator_id, balance, monthly_allowance)
       VALUES ($1, $2, 0)
       ON CONFLICT (creator_id) DO UPDATE SET
         balance = ai_credit_balances.balance + $2,
         updated_at = NOW()
       RETURNING balance`,
      [creatorId, amount]
    );

    await client.query(
      `INSERT INTO credit_transactions (creator_id, amount, tx_type, idempotency_key, description, metadata)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [creatorId, amount, txType, idempotencyKey, description, JSON.stringify(metadata)]
    );

    return { granted: true, newBalance: updated.rows[0].balance };
  });
}
