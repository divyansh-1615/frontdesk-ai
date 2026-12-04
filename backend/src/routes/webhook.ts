import crypto from 'node:crypto';
import { FastifyInstance } from 'fastify';
import { env } from '../config/env.js';
import { processTelegramUpdate, TelegramUpdate } from '../services/telegramBot.js';
import { logError } from '../utils/logger.js';

export async function webhookRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/webhook/telegram', async (request, reply) => {
    const secretHeader = request.headers['x-telegram-bot-api-secret-token'];
    const expected = env.TELEGRAM_WEBHOOK_SECRET;

    if (expected) {
      if (typeof secretHeader !== 'string') {
        return reply.code(401).send({ error: 'Missing webhook secret token' });
      }
      const a = Buffer.from(secretHeader);
      const b = Buffer.from(expected);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return reply.code(401).send({ error: 'Invalid webhook secret token' });
      }
    }

    const update = request.body as TelegramUpdate;
    if (!update || typeof update.update_id !== 'number') {
      return reply.code(400).send({ error: 'Invalid Telegram update payload' });
    }

    try {
      await processTelegramUpdate(update);
      return { ok: true };
    } catch (err) {
      logError('Webhook processing error', err, { updateId: update.update_id });
      // Return 200 so Telegram does not infinitely retry malformed business logic errors,
      // while logging the failure for inspection.
      return { ok: true, warning: 'Processed with error' };
    }
  });
}
