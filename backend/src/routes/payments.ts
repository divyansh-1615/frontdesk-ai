import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { createStarsOrderAndInvoiceLink, refundStarsPayment } from '../services/payments.js';

export async function paymentsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/payments', { preHandler: [requireAuth] }, async (request) => {
    const { businessId, creatorId } = request.auth!;
    const [paymentsRes, ordersRes] = await Promise.all([
      query(
        `SELECT p.*, o.order_type, o.item_title
         FROM payments p
         JOIN orders o ON o.id = p.order_id
         WHERE p.business_id = $1 OR o.creator_id = $2
         ORDER BY p.created_at DESC
         LIMIT 100`,
        [businessId, creatorId]
      ),
      query(
        `SELECT * FROM orders
         WHERE business_id = $1 OR creator_id = $2
         ORDER BY created_at DESC
         LIMIT 100`,
        [businessId, creatorId]
      ),
    ]);
    return { payments: paymentsRes.rows, orders: ordersRes.rows };
  });

  app.post('/api/payments/invoice', { preHandler: [requireAuth] }, async (request, reply) => {
    const { businessId, creatorId, telegramId } = request.auth!;
    const schema = z.object({
      orderType: z.enum(['service', 'product', 'credits', 'subscription']),
      itemId: z.string().min(1),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const { orderType, itemId } = parsed.data;

    if (orderType === 'credits') {
      const pkgRes = await query<{ value: Array<{ id: string; name: string; credits: number; stars: number; usd_cents: number }> }>(
        `SELECT value FROM platform_config WHERE key = 'credit_packages'`
      );
      const pkg = (pkgRes.rows[0]?.value ?? []).find((p) => p.id === itemId);
      if (!pkg) return reply.code(404).send({ error: 'Credit package not found' });

      const invoice = await createStarsOrderAndInvoiceLink({
        creatorId,
        buyerTelegramId: telegramId,
        orderType: 'credits',
        itemId: pkg.id,
        title: pkg.name,
        description: `${pkg.credits} AI Credits for Frontdesk AI`,
        amountStars: pkg.stars,
        amountUsdCents: pkg.usd_cents,
        metadata: { credits: pkg.credits },
      });
      return invoice;
    }

    if (orderType === 'subscription') {
      const pricingRes = await query<{ value: { monthly_stars?: number; monthly_usd_cents?: number } }>(
        `SELECT value FROM platform_config WHERE key = 'subscription_pricing'`
      );
      const pricing = pricingRes.rows[0]?.value ?? {};
      const stars = Number(pricing.monthly_stars ?? 75);
      const invoice = await createStarsOrderAndInvoiceLink({
        creatorId,
        buyerTelegramId: telegramId,
        orderType: 'subscription',
        itemId: 'standard_monthly',
        title: 'Frontdesk AI Standard Plan',
        description: 'Monthly creator subscription — 0% commission on all sales',
        amountStars: stars,
        amountUsdCents: Number(pricing.monthly_usd_cents ?? 150),
        subscriptionPeriodSeconds: 2592000, // 30 days per Telegram Bot API spec
      });
      return invoice;
    }

    if (orderType === 'service') {
      const svcRes = await query<{ name: string; description: string; price_stars: number; price_usd_cents: number }>(
        `SELECT name, description, price_stars, price_usd_cents FROM services WHERE id = $1 AND business_id = $2`,
        [itemId, businessId]
      );
      const svc = svcRes.rows[0];
      if (!svc || svc.price_stars <= 0) {
        return reply.code(400).send({ error: 'Service not found or price in Stars is 0' });
      }
      return createStarsOrderAndInvoiceLink({
        businessId,
        buyerTelegramId: telegramId,
        orderType: 'service',
        itemId,
        title: svc.name,
        description: svc.description || svc.name,
        amountStars: svc.price_stars,
        amountUsdCents: svc.price_usd_cents,
      });
    }

    const prodRes = await query<{ title: string; description: string; price_stars: number; price_usd_cents: number }>(
      `SELECT title, description, price_stars, price_usd_cents FROM products WHERE id = $1 AND business_id = $2`,
      [itemId, businessId]
    );
    const prod = prodRes.rows[0];
    if (!prod || prod.price_stars <= 0) {
      return reply.code(400).send({ error: 'Product not found or price in Stars is 0' });
    }
    return createStarsOrderAndInvoiceLink({
      businessId,
      buyerTelegramId: telegramId,
      orderType: 'product',
      itemId,
      title: prod.title,
      description: prod.description || prod.title,
      amountStars: prod.price_stars,
      amountUsdCents: prod.price_usd_cents,
    });
  });

  app.post('/api/payments/:id/refund', { preHandler: [requireAuth] }, async (request, reply) => {
    const { businessId } = request.auth!;
    const { id } = request.params as { id: string };
    const own = await query(`SELECT id FROM payments WHERE id = $1 AND business_id = $2`, [id, businessId]);
    if (own.rows.length === 0) return reply.code(404).send({ error: 'Payment not found' });

    try {
      return await refundStarsPayment(id);
    } catch (err) {
      return reply.code(400).send({ error: err instanceof Error ? err.message : 'Refund failed' });
    }
  });
}
