import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { env } from '../config/env.js';

export async function referralsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/referrals', { preHandler: [requireAuth] }, async (request) => {
    const { creatorId, businessId } = request.auth!;
    const [creatorRes, bizRes, listRes] = await Promise.all([
      query<{ referral_code: string }>(`SELECT referral_code FROM creator_accounts WHERE id = $1`, [
        creatorId,
      ]),
      query<{ slug: string; name: string; branding_enabled: boolean; custom_brand_footer: string }>(
        `SELECT slug, name, branding_enabled, custom_brand_footer FROM businesses WHERE id = $1`,
        [businessId]
      ),
      query(
        `SELECT r.id, r.status, r.created_at, u.first_name, u.username
         FROM referrals r
         JOIN creator_accounts ca ON ca.id = r.referred_creator_id
         JOIN users u ON u.id = ca.user_id
         WHERE r.referrer_creator_id = $1
         ORDER BY r.created_at DESC`,
        [creatorId]
      ),
    ]);

    const refCode = creatorRes.rows[0]?.referral_code ?? '';
    const biz = bizRes.rows[0];
    return {
      referralCode: refCode,
      referralLink: `https://t.me/${env.TELEGRAM_BOT_USERNAME}?start=ref_${refCode}`,
      frontDeskLink: `https://t.me/${env.TELEGRAM_BOT_USERNAME}?start=biz_${biz?.slug ?? ''}`,
      business: biz,
      referrals: listRes.rows,
    };
  });

  app.patch('/api/settings', { preHandler: [requireAuth] }, async (request, reply) => {
    const { businessId, creatorId } = request.auth!;
    const schema = z.object({
      brandingEnabled: z.boolean().optional(),
      customBrandFooter: z.string().max(200).optional(),
      notificationsEnabled: z.boolean().optional(),
      privacyHideCustomerHandle: z.boolean().optional(),
      onboardingCompleted: z.boolean().optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const d = parsed.data;

    await query(
      `UPDATE businesses SET
         branding_enabled = COALESCE($2, branding_enabled),
         custom_brand_footer = COALESCE($3, custom_brand_footer),
         notifications_enabled = COALESCE($4, notifications_enabled),
         privacy_hide_customer_handle = COALESCE($5, privacy_hide_customer_handle),
         updated_at = NOW()
       WHERE id = $1`,
      [
        businessId,
        d.brandingEnabled ?? null,
        d.customBrandFooter ?? null,
        d.notificationsEnabled ?? null,
        d.privacyHideCustomerHandle ?? null,
      ]
    );

    if (typeof d.onboardingCompleted === 'boolean') {
      await query(`UPDATE creator_accounts SET onboarding_completed = $2 WHERE id = $1`, [
        creatorId,
        d.onboardingCompleted,
      ]);
    }

    return { ok: true };
  });
}
