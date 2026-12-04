import { env } from '../config/env.js';
import { query, withTransaction } from '../db/pool.js';
import { grantCredits } from './credits.js';
import { logError, logInfo } from '../utils/logger.js';

export async function callTelegramApi<T = unknown>(
  method: string,
  payload: Record<string, unknown>
): Promise<T> {
  if (!env.TELEGRAM_BOT_TOKEN) {
    throw new Error('TELEGRAM_BOT_TOKEN_NOT_SET');
  }
  const url = `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as { ok: boolean; result?: T; description?: string };
  if (!data.ok) {
    throw new Error(`Telegram API ${method} failed: ${data.description || 'Unknown error'}`);
  }
  return data.result as T;
}

export async function createStarsOrderAndInvoiceLink(params: {
  businessId?: string;
  creatorId?: string;
  buyerTelegramId: number;
  orderType: 'service' | 'product' | 'credits' | 'subscription';
  itemId: string;
  title: string;
  description: string;
  amountStars: number;
  amountUsdCents?: number;
  subscriptionPeriodSeconds?: number;
  metadata?: Record<string, unknown>;
}): Promise<{ orderId: string; invoiceLink: string }> {
  const orderRes = await query<{ id: string }>(
    `INSERT INTO orders (
       business_id, creator_id, buyer_telegram_id, order_type, item_id,
       item_title, amount_stars, amount_usd_cents, status, metadata
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', $9)
     RETURNING id`,
    [
      params.businessId ?? null,
      params.creatorId ?? null,
      params.buyerTelegramId,
      params.orderType,
      params.itemId,
      params.title,
      params.amountStars,
      params.amountUsdCents ?? 0,
      JSON.stringify(params.metadata ?? {}),
    ]
  );
  const orderId = orderRes.rows[0].id;

  const invoicePayload: Record<string, unknown> = {
    title: params.title.slice(0, 32),
    description: (params.description || params.title).slice(0, 255),
    payload: JSON.stringify({ orderId }),
    provider_token: '', // Required empty string for Telegram Stars (XTR)
    currency: 'XTR',
    prices: [{ label: params.title.slice(0, 32), amount: params.amountStars }],
  };

  if (params.subscriptionPeriodSeconds) {
    invoicePayload.subscription_period = params.subscriptionPeriodSeconds;
  }

  let invoiceLink = '';
  if (env.TELEGRAM_BOT_TOKEN) {
    invoiceLink = await callTelegramApi<string>('createInvoiceLink', invoicePayload);
  } else {
    invoiceLink = `https://t.me/${env.TELEGRAM_BOT_USERNAME}?start=pay_${orderId}`;
  }

  return { orderId, invoiceLink };
}

export async function handlePreCheckoutQuery(preCheckout: {
  id: string;
  from: { id: number };
  currency: string;
  total_amount: number;
  invoice_payload: string;
}): Promise<void> {
  try {
    const parsed = JSON.parse(preCheckout.invoice_payload) as { orderId?: string };
    if (!parsed.orderId || preCheckout.currency !== 'XTR') {
      await callTelegramApi('answerPreCheckoutQuery', {
        pre_checkout_query_id: preCheckout.id,
        ok: false,
        error_message: 'Invalid order payload or currency.',
      });
      return;
    }

    const orderRes = await query<{ id: string; amount_stars: number; status: string }>(
      `SELECT id, amount_stars, status FROM orders WHERE id = $1`,
      [parsed.orderId]
    );
    const order = orderRes.rows[0];
    if (!order || order.status !== 'pending' || order.amount_stars !== preCheckout.total_amount) {
      await callTelegramApi('answerPreCheckoutQuery', {
        pre_checkout_query_id: preCheckout.id,
        ok: false,
        error_message: 'Order is no longer valid or amount mismatch.',
      });
      return;
    }

    await callTelegramApi('answerPreCheckoutQuery', {
      pre_checkout_query_id: preCheckout.id,
      ok: true,
    });
  } catch (err) {
    logError('Pre-checkout validation failed', err);
    if (env.TELEGRAM_BOT_TOKEN) {
      await callTelegramApi('answerPreCheckoutQuery', {
        pre_checkout_query_id: preCheckout.id,
        ok: false,
        error_message: 'Unable to validate checkout. Please try again.',
      }).catch(() => {});
    }
  }
}

export async function handleSuccessfulPayment(params: {
  payerTelegramId: number;
  currency: string;
  totalAmount: number;
  invoicePayload: string;
  telegramPaymentChargeId: string;
  providerPaymentChargeId?: string;
  isRecurring?: boolean;
}): Promise<{ fulfilled: boolean; duplicate?: boolean; orderId?: string }> {
  let parsed: { orderId?: string } = {};
  try {
    parsed = JSON.parse(params.invoicePayload) as { orderId?: string };
  } catch {
    return { fulfilled: false };
  }

  if (!parsed.orderId) return { fulfilled: false };

  const result = await withTransaction(async (client) => {
    const dupRes = await client.query(
      `SELECT id FROM payments WHERE telegram_payment_charge_id = $1`,
      [params.telegramPaymentChargeId]
    );
    if (dupRes.rows.length > 0) {
      return { fulfilled: false, duplicate: true, orderId: parsed.orderId };
    }

    const orderRes = await client.query<{
      id: string;
      business_id: string | null;
      creator_id: string | null;
      buyer_telegram_id: number;
      order_type: 'service' | 'product' | 'credits' | 'subscription';
      item_id: string;
      item_title: string;
      amount_stars: number;
      metadata: Record<string, unknown>;
    }>(`SELECT * FROM orders WHERE id = $1 FOR UPDATE`, [parsed.orderId]);

    const order = orderRes.rows[0];
    if (!order) return { fulfilled: false };

    await client.query(
      `INSERT INTO payments (
         order_id, business_id, payer_telegram_id, currency, amount,
         provider, telegram_payment_charge_id, provider_payment_charge_id,
         is_recurring, status, raw_payload
       )
       VALUES ($1, $2, $3, $4, $5, 'telegram_stars', $6, $7, $8, 'succeeded', $9)`,
      [
        order.id,
        order.business_id,
        params.payerTelegramId,
        params.currency,
        params.totalAmount,
        params.telegramPaymentChargeId,
        params.providerPaymentChargeId ?? null,
        Boolean(params.isRecurring),
        JSON.stringify(params),
      ]
    );

    await client.query(
      `UPDATE orders SET status = 'fulfilled', updated_at = NOW() WHERE id = $1`,
      [order.id]
    );

    return { fulfilled: true, order };
  });

  if (!('order' in result) || !result.order) {
    return { fulfilled: result.fulfilled, duplicate: result.duplicate, orderId: result.orderId };
  }

  const order = result.order;
  logInfo('Stars payment fulfilled', { orderId: order.id, type: order.order_type });

  // Post-commit fulfillment actions
  if (order.order_type === 'credits' && order.creator_id) {
    const credits = Number(order.metadata?.credits ?? 500);
    await grantCredits({
      creatorId: order.creator_id,
      amount: credits,
      txType: 'purchase',
      idempotencyKey: `stars_credits_${params.telegramPaymentChargeId}`,
      description: `Purchased ${order.item_title} (${credits} credits)`,
      metadata: { orderId: order.id, chargeId: params.telegramPaymentChargeId },
    });
  } else if (order.order_type === 'subscription' && order.creator_id) {
    const periodEnd = new Date(Date.now() + 30 * 86400 * 1000).toISOString();
    await query(
      `UPDATE subscriptions
       SET plan_type = 'standard_paid',
           status = 'active',
           price_stars = $2,
           telegram_subscription_charge_id = $3,
           current_period_start = NOW(),
           current_period_end = $4,
           updated_at = NOW()
       WHERE creator_id = $1`,
      [order.creator_id, params.totalAmount, params.telegramPaymentChargeId, periodEnd]
    );
  } else if (order.order_type === 'product' && env.TELEGRAM_BOT_TOKEN) {
    const prodRes = await query<{
      title: string;
      external_url: string | null;
      telegram_file_id: string | null;
      file_name: string | null;
    }>(`SELECT title, external_url, telegram_file_id, file_name FROM products WHERE id = $1`, [
      order.item_id,
    ]);
    const prod = prodRes.rows[0];
    if (prod) {
      await query(`UPDATE products SET download_count = download_count + 1 WHERE id = $1`, [
        order.item_id,
      ]);
      const deliveryUrl = `${env.PUBLIC_URL}/api/products/download/${order.id}`;
      await callTelegramApi('sendMessage', {
        chat_id: order.buyer_telegram_id,
        text: `Payment confirmed for *${prod.title}*!\n\nYour download link: ${prod.external_url || deliveryUrl}`,
        parse_mode: 'Markdown',
      }).catch(() => {});
    }
  } else if (order.order_type === 'service' && order.business_id) {
    const bizRes = await query<{ creator_id: string; name: string }>(
      `SELECT creator_id, name FROM businesses WHERE id = $1`,
      [order.business_id]
    );
    const biz = bizRes.rows[0];
    if (biz) {
      await query(
        `INSERT INTO notifications (creator_id, type, title, body, metadata)
         VALUES ($1, 'payment_received', $2, $3, $4)`,
        [
          biz.creator_id,
          `New Service Payment: ${order.item_title}`,
          `Received ${params.totalAmount} Stars from Telegram user ${order.buyer_telegram_id}.`,
          JSON.stringify({ orderId: order.id }),
        ]
      );
    }
  }

  return { fulfilled: true, orderId: order.id };
}

export async function refundStarsPayment(paymentId: string): Promise<{ refunded: boolean }> {
  const payRes = await query<{
    id: string;
    order_id: string;
    payer_telegram_id: number;
    telegram_payment_charge_id: string | null;
    status: string;
  }>(`SELECT id, order_id, payer_telegram_id, telegram_payment_charge_id, status FROM payments WHERE id = $1`, [
    paymentId,
  ]);

  const payment = payRes.rows[0];
  if (!payment || payment.status !== 'succeeded' || !payment.telegram_payment_charge_id) {
    throw new Error('PAYMENT_NOT_REFUNDABLE');
  }

  if (env.TELEGRAM_BOT_TOKEN) {
    await callTelegramApi('refundStarPayment', {
      user_id: payment.payer_telegram_id,
      telegram_payment_charge_id: payment.telegram_payment_charge_id,
    });
  }

  await withTransaction(async (client) => {
    await client.query(`UPDATE payments SET status = 'refunded', updated_at = NOW() WHERE id = $1`, [
      payment.id,
    ]);
    await client.query(`UPDATE orders SET status = 'refunded', updated_at = NOW() WHERE id = $1`, [
      payment.order_id,
    ]);
  });

  return { refunded: true };
}
