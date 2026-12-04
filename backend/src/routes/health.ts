import { FastifyInstance } from 'fastify';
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
        foundingProgram: founding,
        timestamp: new Date().toISOString(),
      };
    } catch (err) {
      return reply.code(503).send({
        status: 'degraded',
        database: 'disconnected',
        error: err instanceof Error ? err.message : 'Health check failed',
      });
    }
  });
}
