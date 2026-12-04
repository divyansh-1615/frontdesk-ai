import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { requireAdmin } from '../middleware/auth.js';
import { getFoundingProgramStatus } from '../services/founding.js';

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/admin/overview', { preHandler: [requireAdmin] }, async () => {
    const [
      creatorsTotal,
      founding,
      payingCreators,
      activeSubs,
      mrrRes,
      aiUsageRes,
      creditPurchasesRes,
      referralsTotal,
      recentPayments,
      configsRes,
    ] = await Promise.all([
      query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM creator_accounts`),
      getFoundingProgramStatus(),
      query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM subscriptions WHERE plan_type = 'standard_paid' AND status = 'active'`
      ),
      query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM subscriptions WHERE status IN ('active', 'trialing')`
      ),
      query<{ mrr_cents: number }>(
        `SELECT COALESCE(SUM(price_usd_cents), 0)::int AS mrr_cents FROM subscriptions WHERE plan_type = 'standard_paid' AND status = 'active'`
      ),
      query<{ total_consumed: number }>(
        `SELECT COALESCE(SUM(lifetime_consumed), 0)::int AS total_consumed FROM ai_credit_balances`
      ),
      query<{ cnt: number; stars_sum: number }>(
        `SELECT COUNT(*)::int AS cnt, COALESCE(SUM(amount_stars), 0)::int AS stars_sum
         FROM orders WHERE order_type = 'credits' AND status = 'fulfilled'`
      ),
      query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM referrals`),
      query(
        `SELECT p.id, p.amount, p.currency, p.status, p.payer_telegram_id, p.created_at, o.order_type, o.item_title
         FROM payments p JOIN orders o ON o.id = p.order_id
         ORDER BY p.created_at DESC LIMIT 20`
      ),
      query<{ key: string; value: unknown }>(`SELECT key, value FROM platform_config`),
    ]);

    const configMap: Record<string, unknown> = {};
    for (const row of configsRes.rows) {
      configMap[row.key] = row.value;
    }

    const totalAiCreditsConsumed = aiUsageRes.rows[0]?.total_consumed ?? 0;

    return {
      metrics: {
        totalCreators: creatorsTotal.rows[0]?.cnt ?? 0,
        foundingCreators: founding.claimedSlots,
        remainingFoundingSlots: founding.remainingSlots,
        payingCreators: payingCreators.rows[0]?.cnt ?? 0,
        activeSubscriptions: activeSubs.rows[0]?.cnt ?? 0,
        mrrUsdCents: mrrRes.rows[0]?.mrr_cents ?? 0,
        aiCreditsConsumed: totalAiCreditsConsumed,
        estimatedAiInfraCostUsd: Number(((totalAiCreditsConsumed * 0.0005)).toFixed(4)),
        creditPurchasesCount: creditPurchasesRes.rows[0]?.cnt ?? 0,
        creditPurchasesStars: creditPurchasesRes.rows[0]?.stars_sum ?? 0,
        totalReferrals: referralsTotal.rows[0]?.cnt ?? 0,
      },
      recentPayments: recentPayments.rows,
      config: configMap,
    };
  });

  app.put('/api/admin/config/:key', { preHandler: [requireAdmin] }, async (request, reply) => {
    const { key } = request.params as { key: string };
    const allowedKeys = [
      'founding_program',
      'subscription_pricing',
      'ai_allowances',
      'credit_packages',
      'ai_defaults',
      'support_settings',
    ];
    if (!allowedKeys.includes(key)) {
      return reply.code(400).send({ error: 'Invalid config key' });
    }
    const schema = z.object({ value: z.unknown() });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid config value' });

    await query(
      `INSERT INTO platform_config (key, value, updated_by, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (key) DO UPDATE SET
         value = EXCLUDED.value,
         updated_by = EXCLUDED.updated_by,
         updated_at = NOW()`,
      [key, JSON.stringify(parsed.data.value), request.auth?.telegramId ?? null]
    );

    await query(
      `INSERT INTO audit_logs (actor_telegram_id, action, resource_type, resource_id, details)
       VALUES ($1, 'admin.config_updated', 'platform_config', $2, $3)`,
      [request.auth?.telegramId ?? null, key, JSON.stringify(parsed.data.value)]
    );

    return { ok: true, key, value: parsed.data.value };
  });
}
