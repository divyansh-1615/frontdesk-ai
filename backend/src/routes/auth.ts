import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { env } from '../config/env.js';
import { query } from '../db/pool.js';
import {
  validateTelegramInitData,
  validateTelegramWidgetAuth,
  TelegramWidgetUser,
  signSessionToken,
} from '../utils/crypto.js';
import { registerOrGetCreator, getFoundingProgramStatus } from '../services/founding.js';
import { getCreditSummary } from '../services/credits.js';
import { requireAuth } from '../middleware/auth.js';

const telegramAuthSchema = z.object({
  initData: z.string().min(1),
});

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/auth/telegram', async (request, reply) => {
    const parsed = telegramAuthSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'initData is required' });
    }

    const validated = validateTelegramInitData(parsed.data.initData, env.TELEGRAM_BOT_TOKEN);
    if (!validated) {
      return reply.code(401).send({ error: 'Invalid or expired Telegram initData' });
    }

    const referralCodeUsed = validated.startParam?.startsWith('ref_')
      ? validated.startParam.slice(4)
      : undefined;

    const ctx = await registerOrGetCreator({
      telegramId: validated.user.id,
      firstName: validated.user.first_name,
      lastName: validated.user.last_name,
      username: validated.user.username,
      languageCode: validated.user.language_code,
      referralCodeUsed,
    });

    const token = signSessionToken({
      userId: ctx.userId,
      creatorId: ctx.creatorId,
      businessId: ctx.businessId,
      telegramId: ctx.telegramId,
      isAdmin: ctx.isAdmin,
    });

    const [founding, credits] = await Promise.all([
      getFoundingProgramStatus(),
      getCreditSummary(ctx.creatorId),
    ]);

    return {
      token,
      creator: ctx,
      foundingProgram: founding,
      credits,
    };
  });

  app.post('/api/auth/telegram-widget', async (request, reply) => {
    const widgetData = request.body as TelegramWidgetUser;
    if (!validateTelegramWidgetAuth(widgetData, env.TELEGRAM_BOT_TOKEN)) {
      return reply.code(401).send({ error: 'Invalid or expired Telegram Login Widget payload' });
    }

    const ctx = await registerOrGetCreator({
      telegramId: widgetData.id,
      firstName: widgetData.first_name,
      lastName: widgetData.last_name,
      username: widgetData.username,
    });

    const token = signSessionToken({
      userId: ctx.userId,
      creatorId: ctx.creatorId,
      businessId: ctx.businessId,
      telegramId: ctx.telegramId,
      isAdmin: ctx.isAdmin,
    });

    const [founding, credits] = await Promise.all([
      getFoundingProgramStatus(),
      getCreditSummary(ctx.creatorId),
    ]);

    return { token, creator: ctx, foundingProgram: founding, credits };
  });

  app.get('/api/auth/me', { preHandler: [requireAuth] }, async (request) => {
    const auth = request.auth!;
    const [bizRes, subRes, founding, credits, creatorRes] = await Promise.all([
      query(`SELECT * FROM businesses WHERE id = $1`, [auth.businessId]),
      query(`SELECT * FROM subscriptions WHERE creator_id = $1`, [auth.creatorId]),
      getFoundingProgramStatus(),
      getCreditSummary(auth.creatorId),
      query<{ referral_code: string; onboarding_completed: boolean }>(
        `SELECT referral_code, onboarding_completed FROM creator_accounts WHERE id = $1`,
        [auth.creatorId]
      ),
    ]);

    const feRes = await query<{ slot_number: number; granted_at: string }>(
      `SELECT slot_number, granted_at FROM founding_entitlements WHERE creator_id = $1`,
      [auth.creatorId]
    );

    return {
      auth,
      business: bizRes.rows[0] ?? null,
      subscription: subRes.rows[0] ?? null,
      foundingEntitlement: feRes.rows[0] ?? null,
      foundingProgram: founding,
      credits,
      referralCode: creatorRes.rows[0]?.referral_code ?? '',
      onboardingCompleted: creatorRes.rows[0]?.onboarding_completed ?? false,
      botUsername: env.TELEGRAM_BOT_USERNAME,
    };
  });
}
