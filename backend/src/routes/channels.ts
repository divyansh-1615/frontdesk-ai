import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { callTelegramApi } from '../services/payments.js';
import { env } from '../config/env.js';

export async function channelsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/channels', { preHandler: [requireAuth] }, async (request) => {
    const { businessId } = request.auth!;
    const [channelsRes, groupsRes] = await Promise.all([
      query(`SELECT * FROM channels WHERE business_id = $1 ORDER BY created_at DESC`, [businessId]),
      query(`SELECT * FROM groups WHERE business_id = $1 ORDER BY created_at DESC`, [businessId]),
    ]);
    return { channels: channelsRes.rows, groups: groupsRes.rows };
  });

  app.post('/api/channels/connect', { preHandler: [requireAuth] }, async (request, reply) => {
    const { businessId } = request.auth!;
    const schema = z.object({
      chatIdentifier: z.string().min(1), // @username or numeric chat ID
      kind: z.enum(['channel', 'group']),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    let chatId = Number(parsed.data.chatIdentifier);
    let title = parsed.data.chatIdentifier;
    let username: string | null = parsed.data.chatIdentifier.startsWith('@')
      ? parsed.data.chatIdentifier.slice(1)
      : null;
    let botIsAdmin = false;
    let permissions: Record<string, unknown> = {};
    let chatType = parsed.data.kind === 'channel' ? 'channel' : 'supergroup';

    if (env.TELEGRAM_BOT_TOKEN) {
      try {
        const chat = await callTelegramApi<{
          id: number;
          title?: string;
          username?: string;
          type: string;
        }>('getChat', { chat_id: parsed.data.chatIdentifier });
        chatId = chat.id;
        title = chat.title || title;
        username = chat.username ?? username;
        chatType = chat.type;

        const me = await callTelegramApi<{ id: number }>('getMe', {});
        const member = await callTelegramApi<{ status: string; can_post_messages?: boolean; can_delete_messages?: boolean }>(
          'getChatMember',
          { chat_id: chat.id, user_id: me.id }
        );
        botIsAdmin = member.status === 'administrator' || member.status === 'creator';
        permissions = member;
      } catch (err) {
        return reply.code(400).send({
          error:
            err instanceof Error
              ? `Could not verify Telegram chat: ${err.message}. Ensure the bot is added to the ${parsed.data.kind}.`
              : 'Failed to verify chat',
        });
      }
    } else if (Number.isNaN(chatId)) {
      chatId = -1000000000 - Math.floor(Math.random() * 1000000);
    }

    if (parsed.data.kind === 'channel') {
      const res = await query(
        `INSERT INTO channels (business_id, telegram_chat_id, title, username, bot_is_admin, permissions)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (business_id, telegram_chat_id) DO UPDATE SET
           title = EXCLUDED.title,
           username = EXCLUDED.username,
           bot_is_admin = EXCLUDED.bot_is_admin,
           permissions = EXCLUDED.permissions,
           updated_at = NOW()
         RETURNING *`,
        [businessId, chatId, title, username, botIsAdmin, JSON.stringify(permissions)]
      );
      return reply.code(201).send({ channel: res.rows[0] });
    }

    const res = await query(
      `INSERT INTO groups (business_id, telegram_chat_id, title, chat_type, username, bot_is_admin, permissions)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (business_id, telegram_chat_id) DO UPDATE SET
         title = EXCLUDED.title,
         username = EXCLUDED.username,
         bot_is_admin = EXCLUDED.bot_is_admin,
         permissions = EXCLUDED.permissions,
         updated_at = NOW()
       RETURNING *`,
      [businessId, chatId, title, chatType, username, botIsAdmin, JSON.stringify(permissions)]
    );
    return reply.code(201).send({ group: res.rows[0] });
  });

  app.delete('/api/channels/:kind/:id', { preHandler: [requireAuth] }, async (request, reply) => {
    const { businessId } = request.auth!;
    const { kind, id } = request.params as { kind: 'channel' | 'group'; id: string };
    const table = kind === 'channel' ? 'channels' : 'groups';
    const res = await query(`DELETE FROM ${table} WHERE id = $1 AND business_id = $2 RETURNING id`, [
      id,
      businessId,
    ]);
    if (res.rows.length === 0) return reply.code(404).send({ error: 'Not found' });
    return { deleted: true };
  });
}
