import { FastifyInstance } from 'fastify';
import { env } from '../config/env.js';
import { query } from '../db/pool.js';
import { getFoundingProgramStatus } from '../services/founding.js';

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/health', async (_request, reply) => {
    try {
      await query('SELECT 1');
      const founding = await getFoundingProgramStatus();
      return {
        status: 'ok',
        database: 'connected',
        uptimeSeconds: Math.floor(process.uptime()),
        botUsername: env.TELEGRAM_BOT_USERNAME,
        foundingProgram: founding,
        timestamp: new Date().toISOString(),
      };
    } catch (err) {
      return reply.code(503).send({
        status: 'degraded',
        database: 'disconnected',
        botUsername: env.TELEGRAM_BOT_USERNAME,
        error: err instanceof Error ? err.message : 'Health check failed',
      });
    }
  });
}
