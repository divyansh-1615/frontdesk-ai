import { PoolClient } from 'pg';
import { query, withTransaction } from '../db/pool.js';
import { env } from '../config/env.js';
import { generateReferralCode } from '../utils/crypto.js';

export interface CreatorRegistrationInput {
  telegramId: number;
  firstName: string;
  lastName?: string;
  username?: string;
  languageCode?: string;
  referralCodeUsed?: string;
}

export interface CreatorContext {
  userId: string;
  creatorId: string;
  businessId: string;
  telegramId: number;
  isAdmin: boolean;
  isNewCreator: boolean;
  isFoundingCreator: boolean;
  foundingSlotNumber: number | null;
  planType: string;
  subscriptionStatus: string;
}

export interface FoundingProgramStatus {
  enabled: boolean;
  maxSlots: number;
  claimedSlots: number;
  remainingSlots: number;
}

export async function getFoundingProgramStatus(client?: PoolClient): Promise<FoundingProgramStatus> {
  const exec = client ? client.query.bind(client) : query;
  const cfgRes = await exec<{ value: { enabled?: boolean; max_slots?: number } }>(
    `SELECT value FROM platform_config WHERE key = 'founding_program'`
  );
  const cfg = cfgRes.rows[0]?.value ?? { enabled: true, max_slots: 100 };
  const maxSlots = Math.min(100, Math.max(1, Number(cfg.max_slots ?? 100)));
  const enabled = cfg.enabled !== false;

  const countRes = await exec<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt FROM founding_entitlements`
  );
  const claimedSlots = countRes.rows[0]?.cnt ?? 0;
  return {
    enabled,
    maxSlots,
    claimedSlots,
    remainingSlots: Math.max(0, maxSlots - claimedSlots),
  };
}

function makeBusinessSlug(username: string | undefined, telegramId: number): string {
  const base = (username || `creator-${telegramId}`)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return `${base || 'creator'}-${telegramId.toString(36)}`;
}

export async function registerOrGetCreator(input: CreatorRegistrationInput): Promise<CreatorContext> {
  return withTransaction(async (client) => {
    const isAdminEnv =
      env.adminTelegramIdSet.has(input.telegramId) ||
      (input.username ? env.adminUsernameSet.has(input.username.toLowerCase()) : false);

    const userRes = await client.query<{ id: string; is_admin: boolean }>(
      `INSERT INTO users (telegram_id, username, first_name, last_name, language_code, is_admin)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (telegram_id) DO UPDATE SET
         username = COALESCE(EXCLUDED.username, users.username),
         first_name = CASE WHEN EXCLUDED.first_name <> '' THEN EXCLUDED.first_name ELSE users.first_name END,
         last_name = COALESCE(EXCLUDED.last_name, users.last_name),
         is_admin = users.is_admin OR EXCLUDED.is_admin,
         updated_at = NOW()
       RETURNING id, is_admin`,
      [
        input.telegramId,
        input.username ?? null,
        input.firstName || 'Creator',
        input.lastName ?? null,
        input.languageCode ?? 'en',
        isAdminEnv,
      ]
    );
    const user = userRes.rows[0];

    // Check if creator account already exists
    const existingCreator = await client.query<{
      creator_id: string;
      business_id: string;
      slot_number: number | null;
      plan_type: string;
      sub_status: string;
    }>(
      `SELECT
         c.id AS creator_id,
         b.id AS business_id,
         fe.slot_number,
         COALESCE(s.plan_type, 'trial') AS plan_type,
         COALESCE(s.status, 'trialing') AS sub_status
       FROM creator_accounts c
       JOIN businesses b ON b.creator_id = c.id
       LEFT JOIN founding_entitlements fe ON fe.creator_id = c.id
       LEFT JOIN subscriptions s ON s.creator_id = c.id
       WHERE c.user_id = $1`,
      [user.id]
    );

    if (existingCreator.rows.length > 0) {
      const row = existingCreator.rows[0];
      return {
        userId: user.id,
        creatorId: row.creator_id,
        businessId: row.business_id,
        telegramId: input.telegramId,
        isAdmin: user.is_admin,
        isNewCreator: false,
        isFoundingCreator: row.slot_number !== null,
        foundingSlotNumber: row.slot_number,
        planType: row.plan_type,
        subscriptionStatus: row.sub_status,
      };
    }

    // Serialize new creator registration + founding slot assignment to prevent race conditions
    await client.query(`SELECT pg_advisory_xact_lock(7391001)`);

    // Resolve optional referral
    let referrerCreatorId: string | null = null;
    if (input.referralCodeUsed) {
      const refRes = await client.query<{ id: string }>(
        `SELECT id FROM creator_accounts WHERE referral_code = $1`,
        [input.referralCodeUsed.trim().toUpperCase()]
      );
      if (refRes.rows[0]) {
        referrerCreatorId = refRes.rows[0].id;
      }
    }

    const referralCode = generateReferralCode(input.telegramId);
    const creatorRes = await client.query<{ id: string }>(
      `INSERT INTO creator_accounts (user_id, referral_code, referred_by_creator_id)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [user.id, referralCode, referrerCreatorId]
    );
    const creatorId = creatorRes.rows[0].id;

    if (referrerCreatorId && input.referralCodeUsed) {
      await client.query(
        `INSERT INTO referrals (referrer_creator_id, referred_creator_id, referral_code, status)
         VALUES ($1, $2, $3, 'signed_up')
         ON CONFLICT (referred_creator_id) DO NOTHING`,
        [referrerCreatorId, creatorId, input.referralCodeUsed.trim().toUpperCase()]
      );
    }

    // Create default business
    const slug = makeBusinessSlug(input.username, input.telegramId);
    const bizName = input.firstName ? `${input.firstName}'s Front Desk` : 'My Front Desk';
    const bizRes = await client.query<{ id: string }>(
      `INSERT INTO businesses (creator_id, slug, name)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [creatorId, slug, bizName]
    );
    const businessId = bizRes.rows[0].id;

    // Load allowances and pricing
    const allowancesRes = await client.query<{
      value: { founding_monthly_credits?: number; free_trial_credits?: number };
    }>(`SELECT value FROM platform_config WHERE key = 'ai_allowances'`);
    const allowances = allowancesRes.rows[0]?.value ?? {};

    const pricingRes = await client.query<{
      value: { monthly_usd_cents?: number; monthly_stars?: number; trial_days?: number };
    }>(`SELECT value FROM platform_config WHERE key = 'subscription_pricing'`);
    const pricing = pricingRes.rows[0]?.value ?? {};

    // Atomic Founding Creator check
    const foundingStatus = await getFoundingProgramStatus(client);
    let isFoundingCreator = false;
    let foundingSlotNumber: number | null = null;
    let planType = 'trial';
    let subStatus = 'trialing';
    let initialCredits = Number(allowances.free_trial_credits ?? 100);

    if (foundingStatus.enabled && foundingStatus.claimedSlots < foundingStatus.maxSlots) {
      foundingSlotNumber = foundingStatus.claimedSlots + 1;
      await client.query(
        `INSERT INTO founding_entitlements (creator_id, slot_number)
         VALUES ($1, $2)`,
        [creatorId, foundingSlotNumber]
      );
      isFoundingCreator = true;
      planType = 'founding_free';
      subStatus = 'active';
      initialCredits = Number(allowances.founding_monthly_credits ?? 500);

      await client.query(
        `INSERT INTO subscriptions (creator_id, plan_type, status, price_usd_cents, price_stars)
         VALUES ($1, 'founding_free', 'active', 0, 0)`,
        [creatorId]
      );
    } else {
      const trialDays = Number(pricing.trial_days ?? 7);
      const trialEnd = new Date(Date.now() + trialDays * 86400 * 1000);
      await client.query(
        `INSERT INTO subscriptions (creator_id, plan_type, status, price_usd_cents, price_stars, current_period_end)
         VALUES ($1, 'trial', 'trialing', $2, $3, $4)`,
        [
          creatorId,
          Number(pricing.monthly_usd_cents ?? 150),
          Number(pricing.monthly_stars ?? 75),
          trialEnd.toISOString(),
        ]
      );
    }

    // Initialize AI credits
    await client.query(
      `INSERT INTO ai_credit_balances (creator_id, balance, monthly_allowance)
       VALUES ($1, $2, $2)`,
      [creatorId, initialCredits]
    );

    await client.query(
      `INSERT INTO credit_transactions (creator_id, amount, tx_type, idempotency_key, description)
       VALUES ($1, $2, 'allowance', $3, $4)`,
      [
        creatorId,
        initialCredits,
        `init_allowance_${creatorId}`,
        isFoundingCreator
          ? `Founding Creator #${foundingSlotNumber} initial AI credit allowance`
          : 'Welcome trial AI credit allowance',
      ]
    );

    await client.query(
      `INSERT INTO audit_logs (actor_user_id, actor_telegram_id, action, resource_type, resource_id, details)
       VALUES ($1, $2, 'creator.registered', 'creator_account', $3, $4)`,
      [
        user.id,
        input.telegramId,
        creatorId,
        JSON.stringify({ isFoundingCreator, foundingSlotNumber, planType }),
      ]
    );

    return {
      userId: user.id,
      creatorId,
      businessId,
      telegramId: input.telegramId,
      isAdmin: user.is_admin,
      isNewCreator: true,
      isFoundingCreator,
      foundingSlotNumber,
      planType,
      subscriptionStatus: subStatus,
    };
  });
}
