import { FastifyInstance } from 'fastify';
import { query } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { getCreditSummary } from '../services/credits.js';

export async function creditsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/credits', { preHandler: [requireAuth] }, async (request) => {
    const { creatorId } = request.auth!;
    const [summary, txRes, pkgRes] = await Promise.all([
      getCreditSummary(creatorId),
      query(
        `SELECT id, amount, tx_type, description, metadata, created_at
         FROM credit_transactions
         WHERE creator_id = $1
         ORDER BY created_at DESC
         LIMIT 50`,
        [creatorId]
      ),
      query<{ value: unknown[] }>(
        `SELECT value FROM platform_config WHERE key = 'credit_packages'`
      ),
    ]);

    return {
      summary,
      transactions: txRes.rows,
      packages: pkgRes.rows[0]?.value ?? [],
    };
  });
}
