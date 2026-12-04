import { env } from '../config/env.js';
import { query } from '../db/pool.js';
import { registerOrGetCreator, getFoundingProgramStatus } from './founding.js';
import { getCreditSummary } from './credits.js';
import { processCustomerInquiry } from './ai/qualification.js';
import {
  callTelegramApi,
  handlePreCheckoutQuery,
  handleSuccessfulPayment,
} from './payments.js';
import { logError, logInfo } from '../utils/logger.js';

export interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    from?: {
      id: number;
      is_bot?: boolean;
      first_name: string;
      last_name?: string;
      username?: string;
      language_code?: string;
    };
    chat: {
      id: number;
      type: 'private' | 'group' | 'supergroup' | 'channel';
      title?: string;
      username?: string;
    };
    text?: string;
    successful_payment?: {
      currency: string;
      total_amount: number;
      invoice_payload: string;
      telegram_payment_charge_id: string;
      provider_payment_charge_id?: string;
      is_recurring?: boolean;
    };
  };
  callback_query?: {
    id: string;
    from: {
      id: number;
      first_name: string;
      last_name?: string;
      username?: string;
    };
    message?: {
      chat: { id: number };
      message_id: number;
    };
    data?: string;
  };
  pre_checkout_query?: {
    id: string;
    from: { id: number };
    currency: string;
    total_amount: number;
    invoice_payload: string;
  };
}

import { createStarsOrderAndInvoiceLink } from './payments.js';

async function setCustomerActiveBusiness(customerTelegramId: number, businessId: string): Promise<void> {
  await query(
    `INSERT INTO customer_sessions (customer_telegram_id, business_id, updated_at)
     VALUES ($1, $2, NOW())
     ON CONFLICT (customer_telegram_id) DO UPDATE SET
       business_id = EXCLUDED.business_id,
       updated_at = NOW()`,
    [customerTelegramId, businessId]
  );
}

async function getCustomerActiveBusiness(customerTelegramId: number): Promise<string | null> {
  const res = await query<{ business_id: string }>(
    `SELECT business_id FROM customer_sessions WHERE customer_telegram_id = $1`,
    [customerTelegramId]
  );
  return res.rows[0]?.business_id ?? null;
}

async function sendMsg(chatId: number, text: string, extra: Record<string, unknown> = {}) {
  if (!env.TELEGRAM_BOT_TOKEN) return;
  await callTelegramApi('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'Markdown',
    ...extra,
  }).catch((err) => logError('Failed to send Telegram message', err, { chatId }));
}

function miniAppButton(label = 'Open Frontdesk Dashboard') {
  return {
    inline_keyboard: [[{ text: label, web_app: { url: env.MINI_APP_URL } }]],
  };
}

export async function processTelegramUpdate(update: TelegramUpdate): Promise<void> {
  // Idempotent update deduplication
  const dedup = await query(
    `INSERT INTO processed_webhook_updates (update_id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING update_id`,
    [update.update_id]
  );
  if (dedup.rows.length === 0) {
    return;
  }

  if (update.pre_checkout_query) {
    await handlePreCheckoutQuery(update.pre_checkout_query);
    return;
  }

  const msg = update.message;
  if (msg?.successful_payment && msg.from) {
    const res = await handleSuccessfulPayment({
      payerTelegramId: msg.from.id,
      currency: msg.successful_payment.currency,
      totalAmount: msg.successful_payment.total_amount,
      invoicePayload: msg.successful_payment.invoice_payload,
      telegramPaymentChargeId: msg.successful_payment.telegram_payment_charge_id,
      providerPaymentChargeId: msg.successful_payment.provider_payment_charge_id,
      isRecurring: msg.successful_payment.is_recurring,
    });
    if (res.fulfilled) {
      await sendMsg(
        msg.chat.id,
        'Payment received! Your order has been confirmed and activated.'
      );
    }
    return;
  }

  if (update.callback_query) {
    const cq = update.callback_query;
    if (env.TELEGRAM_BOT_TOKEN) {
      await callTelegramApi('answerCallbackQuery', { callback_query_id: cq.id }).catch(() => {});
    }
    const chatId = cq.message?.chat.id ?? cq.from.id;
    if (cq.data?.startsWith('setup_biz')) {
      await sendMsg(
        chatId,
        'Tap below to open your Frontdesk AI Mini App and finish configuring your business, services, and AI assistant in under 2 minutes:',
        { reply_markup: miniAppButton('Launch Setup Wizard') }
      );
    }
    return;
  }

  if (!msg || !msg.from || msg.from.is_bot || !msg.text) {
    return;
  }

  const text = msg.text.trim();
  const from = msg.from;

  // Handle group/supergroup mentions or commands cleanly
  if (msg.chat.type === 'group' || msg.chat.type === 'supergroup') {
    if (text.startsWith('/start') || text.includes(`@${env.TELEGRAM_BOT_USERNAME}`)) {
      const grpRes = await query<{ business_id: string; slug: string; name: string }>(
        `SELECT g.business_id, b.slug, b.name
         FROM groups g JOIN businesses b ON b.id = g.business_id
         WHERE g.telegram_chat_id = $1 AND g.is_active = TRUE`,
        [msg.chat.id]
      );
      if (grpRes.rows[0]) {
        const b = grpRes.rows[0];
        await sendMsg(
          msg.chat.id,
          `Hi ${from.first_name}! Message me directly for *${b.name}* inquiries, bookings, and services:\nhttps://t.me/${env.TELEGRAM_BOT_USERNAME}?start=biz_${b.slug}`
        );
      }
    }
    return;
  }

  if (msg.chat.type !== 'private') return;

  // Parse /start deep links
  if (text.startsWith('/start')) {
    const arg = text.split(/\s+/)[1] || '';

    // Direct service deep-link: /start svc_<serviceId>
    if (arg.startsWith('svc_')) {
      const serviceId = arg.slice(4);
      const svcRes = await query<{
        id: string;
        business_id: string;
        biz_name: string;
        name: string;
        description: string;
        price_stars: number;
      }>(
        `SELECT s.id, s.business_id, b.name AS biz_name, s.name, s.description, s.price_stars
         FROM services s JOIN businesses b ON b.id = s.business_id
         WHERE s.id = $1 AND s.is_active = TRUE`,
        [serviceId]
      );
      const svc = svcRes.rows[0];
      if (!svc) {
        await sendMsg(msg.chat.id, 'Sorry, that service is no longer available.');
        return;
      }
      await setCustomerActiveBusiness(from.id, svc.business_id);
      const buttons: Array<Array<{ text: string; url?: string; callback_data?: string }>> = [];
      if (svc.price_stars > 0) {
        const inv = await createStarsOrderAndInvoiceLink({
          businessId: svc.business_id,
          buyerTelegramId: from.id,
          orderType: 'service',
          itemId: svc.id,
          title: svc.name,
          description: svc.description || svc.name,
          amountStars: svc.price_stars,
        });
        buttons.push([{ text: `Pay ${svc.price_stars} Stars`, url: inv.invoiceLink }]);
      }
      await sendMsg(
        msg.chat.id,
        `*${svc.biz_name} — ${svc.name}*\n${svc.description || ''}\n\nPrice: *${svc.price_stars} Stars*\n\nReply with any question to chat with our AI receptionist!`,
        buttons.length ? { reply_markup: { inline_keyboard: buttons } } : {}
      );
      return;
    }

    // Customer front desk deep-link: /start biz_<slug>
    if (arg.startsWith('biz_')) {
      const slug = arg.slice(4);
      const bizRes = await query<{
        id: string;
        name: string;
        welcome_message: string;
        branding_enabled: boolean;
      }>(`SELECT id, name, welcome_message, branding_enabled FROM businesses WHERE slug = $1`, [slug]);

      const biz = bizRes.rows[0];
      if (!biz) {
        await sendMsg(msg.chat.id, 'Sorry, that creator front desk could not be found.');
        return;
      }

      await setCustomerActiveBusiness(from.id, biz.id);
      const servicesRes = await query<{ name: string; price_stars: number; price_usd_cents: number }>(
        `SELECT name, price_stars, price_usd_cents FROM services WHERE business_id = $1 AND is_active = TRUE LIMIT 5`,
        [biz.id]
      );

      const svcLines = servicesRes.rows.length
        ? '\n\n*Available Services:*\n' +
          servicesRes.rows
            .map((s) => `• ${s.name} — ${s.price_stars} Stars (~$${(s.price_usd_cents / 100).toFixed(2)})`)
            .join('\n')
        : '';

      const footer = biz.branding_enabled
        ? `\n\n_Create your own AI Front Desk → @${env.TELEGRAM_BOT_USERNAME}_`
        : '';

      await sendMsg(
        msg.chat.id,
        `*${biz.name}*\n${biz.welcome_message}${svcLines}\n\nJust reply with your question and I'll help you right away!${footer}`
      );
      return;
    }

    // Creator registration (optionally with referral code)
    const referralCode = arg.startsWith('ref_') ? arg.slice(4) : undefined;
    const ctx = await registerOrGetCreator({
      telegramId: from.id,
      firstName: from.first_name,
      lastName: from.last_name,
      username: from.username,
      languageCode: from.language_code,
      referralCodeUsed: referralCode,
    });
    const founding = await getFoundingProgramStatus();

    const badge = ctx.isFoundingCreator
      ? `🎉 *Founding Creator #${ctx.foundingSlotNumber}/100* — Permanent FREE access unlocked!`
      : `✨ *Trial Active* (${founding.remainingSlots} founding slots remaining).`;

    await sendMsg(
      msg.chat.id,
      `Welcome to *Frontdesk AI*, ${from.first_name}!\n\n${badge}\n\n*0% commission. Keep 100% of what you earn.*\n\nUse /setup to configure your business or open your Mini App dashboard below:`,
      { reply_markup: miniAppButton('Open Frontdesk Dashboard') }
    );
    logInfo('Creator /start handled', { telegramId: from.id, isNew: ctx.isNewCreator });
    return;
  }

  // Standard Creator Commands
  if (text.startsWith('/help')) {
    await sendMsg(
      msg.chat.id,
      `*Frontdesk AI Commands*\n\n` +
        `/start — Register & open your Front Desk\n` +
        `/setup — Guided business setup\n` +
        `/dashboard — Open Mini App Dashboard\n` +
        `/services — View & manage your services\n` +
        `/book — Booking & availability link\n` +
        `/credits — Check AI credit balance & BYOK\n` +
        `/upgrade — Subscription & Founding status\n` +
        `/settings — Channel, group & AI settings\n` +
        `/support — Contact support`
    );
    return;
  }

  if (text.startsWith('/dashboard')) {
    await sendMsg(msg.chat.id, 'Open your Frontdesk AI Dashboard:', {
      reply_markup: miniAppButton('Open Dashboard'),
    });
    return;
  }

  if (text.startsWith('/setup')) {
    await sendMsg(
      msg.chat.id,
      `Let's set up your AI Front Desk in 3 quick steps:\n\n1. Add your business description & FAQs\n2. Create your paid services or digital products\n3. Connect your Telegram channel or group\n\nTap below to launch the setup:`,
      { reply_markup: miniAppButton('Configure My Business') }
    );
    return;
  }

  if (text.startsWith('/services')) {
    const ctx = await registerOrGetCreator({
      telegramId: from.id,
      firstName: from.first_name,
      username: from.username,
    });
    const svcs = await query<{ name: string; price_stars: number; is_active: boolean }>(
      `SELECT name, price_stars, is_active FROM services WHERE business_id = $1`,
      [ctx.businessId]
    );
    const list = svcs.rows.length
      ? svcs.rows.map((s) => `• ${s.name} (${s.price_stars} Stars) ${s.is_active ? '✅' : '⏸️'}`).join('\n')
      : 'No services yet. Add your first service in the dashboard!';
    await sendMsg(msg.chat.id, `*Your Services:*\n${list}`, {
      reply_markup: miniAppButton('Manage Services'),
    });
    return;
  }

  if (text.startsWith('/book')) {
    const ctx = await registerOrGetCreator({
      telegramId: from.id,
      firstName: from.first_name,
      username: from.username,
    });
    const biz = await query<{ slug: string }>(`SELECT slug FROM businesses WHERE id = $1`, [
      ctx.businessId,
    ]);
    await sendMsg(
      msg.chat.id,
      `Share this link with clients so they can chat with your AI receptionist and book slots:\nhttps://t.me/${env.TELEGRAM_BOT_USERNAME}?start=biz_${biz.rows[0]?.slug}`,
      { reply_markup: miniAppButton('Open Bookings Calendar') }
    );
    return;
  }

  if (text.startsWith('/credits')) {
    const ctx = await registerOrGetCreator({
      telegramId: from.id,
      firstName: from.first_name,
      username: from.username,
    });
    const summary = await getCreditSummary(ctx.creatorId);
    await sendMsg(
      msg.chat.id,
      `*AI Credits*\n• Available: *${summary.balance}*\n• Monthly Allowance: ${summary.monthlyAllowance}\n• Lifetime Used: ${summary.lifetimeConsumed}\n\nYou can also connect your own Gemini or OpenAI key (BYOK) in the dashboard.`,
      { reply_markup: miniAppButton('Credits & BYOK') }
    );
    return;
  }

  if (text.startsWith('/upgrade')) {
    const ctx = await registerOrGetCreator({
      telegramId: from.id,
      firstName: from.first_name,
      username: from.username,
    });
    const founding = await getFoundingProgramStatus();
    const statusText = ctx.isFoundingCreator
      ? `You are *Founding Creator #${ctx.foundingSlotNumber}* — you have permanent FREE access to the core platform!`
      : `Plan: *${ctx.planType}* (${ctx.subscriptionStatus}).\nStandard Plan: $1.50/mo (or 75 Stars/mo) with *0% commission*.\nFounding slots remaining: ${founding.remainingSlots}/100.`;
    await sendMsg(msg.chat.id, statusText, {
      reply_markup: miniAppButton('Manage Subscription'),
    });
    return;
  }

  if (text.startsWith('/settings')) {
    await sendMsg(msg.chat.id, 'Manage your profile, channels, groups, and notifications:', {
      reply_markup: miniAppButton('Open Settings'),
    });
    return;
  }

  if (text.startsWith('/support')) {
    const cfg = await query<{ value: { support_handle?: string } }>(
      `SELECT value FROM platform_config WHERE key = 'support_settings'`
    );
    const handle = cfg.rows[0]?.value?.support_handle || '@FrontdeskAISupport';
    await sendMsg(msg.chat.id, `Need help? Reach our support team at ${handle}.`);
    return;
  }

  // Non-command message: if user is in an active customer front-desk session, route to AI Lead Qualification Engine
  const activeBizId = await getCustomerActiveBusiness(from.id);
  if (activeBizId) {
    const result = await processCustomerInquiry({
      businessId: activeBizId,
      customerTelegramId: from.id,
      customerName: [from.first_name, from.last_name].filter(Boolean).join(' '),
      customerUsername: from.username,
      messageText: text,
      source: 'direct_bot',
    });

    if (result.reply) {
      const extra: Record<string, unknown> = {};
      if (result.matchedServiceId) {
        const svcRes = await query<{ id: string; name: string; description: string; price_stars: number }>(
          `SELECT id, name, description, price_stars FROM services WHERE id = $1 AND is_active = TRUE`,
          [result.matchedServiceId]
        );
        const svc = svcRes.rows[0];
        if (svc && svc.price_stars > 0) {
          const inv = await createStarsOrderAndInvoiceLink({
            businessId: activeBizId,
            buyerTelegramId: from.id,
            orderType: 'service',
            itemId: svc.id,
            title: svc.name,
            description: svc.description || svc.name,
            amountStars: svc.price_stars,
          });
          extra.reply_markup = {
            inline_keyboard: [[{ text: `Book / Pay ${svc.price_stars} Stars (${svc.name})`, url: inv.invoiceLink }]],
          };
        }
      }
      await sendMsg(msg.chat.id, result.reply, extra);
    }
    return;
  }

  // Otherwise, guide creator to their dashboard or customer test
  await sendMsg(
    msg.chat.id,
    `Got it! Open your Frontdesk AI dashboard to manage leads, services, bookings, and AI settings, or use /help for commands.`,
    { reply_markup: miniAppButton('Open Dashboard') }
  );
}
