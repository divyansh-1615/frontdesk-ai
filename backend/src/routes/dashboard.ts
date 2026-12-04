import { FastifyInstance } from 'fastify';
import { query } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { getFoundingProgramStatus } from '../services/founding.js';
import { getCreditSummary } from '../services/credits.js';

export async function dashboardRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/dashboard/overview', { preHandler: [requireAuth] }, async (request) => {
    const { businessId, creatorId } = request.auth!;

    const [
      leadsTotal,
      leadsToday,
      newInquiries,
      bookingsCount,
      servicesCount,
      recentLeads,
      recentNotifications,
      subRes,
      feRes,
      founding,
      credits,
    ] = await Promise.all([
      query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM leads WHERE business_id = $1`, [businessId]),
      query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM leads WHERE business_id = $1 AND created_at >= CURRENT_DATE`,
        [businessId]
      ),
      query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM leads WHERE business_id = $1 AND qualification_status IN ('new', 'qualifying')`,
        [businessId]
      ),
      query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM bookings WHERE business_id = $1 AND status IN ('pending', 'confirmed')`,
        [businessId]
      ),
      query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM services WHERE business_id = $1 AND is_active = TRUE`,
        [businessId]
      ),
      query(
        `SELECT id, customer_name, customer_intent, qualification_status, ai_summary, created_at
         FROM leads WHERE business_id = $1 ORDER BY created_at DESC LIMIT 5`,
        [businessId]
      ),
      query(
        `SELECT id, type, title, body, is_read, created_at
         FROM notifications WHERE creator_id = $1 ORDER BY created_at DESC LIMIT 5`,
        [creatorId]
      ),
      query(`SELECT plan_type, status, price_usd_cents, price_stars, current_period_end FROM subscriptions WHERE creator_id = $1`, [
        creatorId,
      ]),
      query(`SELECT slot_number, granted_at FROM founding_entitlements WHERE creator_id = $1`, [
        creatorId,
      ]),
      getFoundingProgramStatus(),
      getCreditSummary(creatorId),
    ]);

    return {
      metrics: {
        totalLeads: leadsTotal.rows[0]?.cnt ?? 0,
        leadsToday: leadsToday.rows[0]?.cnt ?? 0,
        newInquiries: newInquiries.rows[0]?.cnt ?? 0,
        upcomingBookings: bookingsCount.rows[0]?.cnt ?? 0,
        activeServices: servicesCount.rows[0]?.cnt ?? 0,
        aiCreditsBalance: credits.balance,
      },
      subscription: subRes.rows[0] ?? null,
      foundingEntitlement: feRes.rows[0] ?? null,
      foundingProgram: founding,
      recentLeads: recentLeads.rows,
      recentNotifications: recentNotifications.rows,
    };
  });
}
