import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { processCustomerInquiry } from '../services/ai/qualification.js';
import { callTelegramApi } from '../services/payments.js';
import { env } from '../config/env.js';

export async function leadsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/leads', { preHandler: [requireAuth] }, async (request) => {
    const { businessId } = request.auth!;
    const q = request.query as { status?: string; search?: string };

    const conditions: string[] = ['l.business_id = $1'];
    const params: unknown[] = [businessId];

    if (q.status && q.status !== 'all') {
      params.push(q.status);
      conditions.push(`l.qualification_status = $${params.length}`);
    }
    if (q.search) {
      params.push(`%${q.search.trim()}%`);
      conditions.push(
        `(l.customer_name ILIKE $${params.length} OR l.ai_summary ILIKE $${params.length} OR l.initial_inquiry ILIKE $${params.length})`
      );
    }

    const res = await query(
      `SELECT l.*, s.name AS matched_service_name
       FROM leads l
       LEFT JOIN services s ON s.id = l.matched_service_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY l.updated_at DESC
       LIMIT 100`,
      params
    );

    return { leads: res.rows };
  });

  app.get('/api/leads/:id', { preHandler: [requireAuth] }, async (request, reply) => {
    const { businessId } = request.auth!;
    const { id } = request.params as { id: string };

    const leadRes = await query(
      `SELECT * FROM leads WHERE id = $1 AND business_id = $2`,
      [id, businessId]
    );
    if (leadRes.rows.length === 0) {
      return reply.code(404).send({ error: 'Lead not found' });
    }

    const convRes = await query<{ id: string; human_takeover: boolean; status: string }>(
      `SELECT id, human_takeover, status FROM conversations WHERE lead_id = $1 AND business_id = $2`,
      [id, businessId]
    );
    const messages = convRes.rows[0]
      ? (
          await query(
            `SELECT id, sender_role, content, created_at FROM messages WHERE conversation_id = $1 ORDER BY created_at ASC`,
            [convRes.rows[0].id]
          )
        ).rows
      : [];

    return {
      lead: leadRes.rows[0],
      conversation: convRes.rows[0] ?? null,
      messages,
    };
  });

  app.patch('/api/leads/:id', { preHandler: [requireAuth] }, async (request, reply) => {
    const { businessId } = request.auth!;
    const { id } = request.params as { id: string };
    const schema = z.object({
      qualificationStatus: z
        .enum(['new', 'qualifying', 'qualified', 'converted', 'escalated', 'archived'])
        .optional(),
      followUpStatus: z
        .enum(['pending', 'contacted', 'scheduled', 'completed', 'closed'])
        .optional(),
      creatorNotes: z.string().max(4000).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }

    const res = await query(
      `UPDATE leads
       SET qualification_status = COALESCE($3, qualification_status),
           follow_up_status = COALESCE($4, follow_up_status),
           creator_notes = COALESCE($5, creator_notes),
           updated_at = NOW()
       WHERE id = $1 AND business_id = $2
       RETURNING *`,
      [
        id,
        businessId,
        parsed.data.qualificationStatus ?? null,
        parsed.data.followUpStatus ?? null,
        parsed.data.creatorNotes ?? null,
      ]
    );

    if (res.rows.length === 0) {
      return reply.code(404).send({ error: 'Lead not found' });
    }
    return { lead: res.rows[0] };
  });

  app.post('/api/leads/:id/takeover', { preHandler: [requireAuth] }, async (request, reply) => {
    const { businessId } = request.auth!;
    const { id } = request.params as { id: string };
    const schema = z.object({
      humanTakeover: z.boolean().optional(),
      replyText: z.string().max(4000).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }

    const convRes = await query<{ id: string; customer_telegram_id: number }>(
      `SELECT id, customer_telegram_id FROM conversations WHERE lead_id = $1 AND business_id = $2`,
      [id, businessId]
    );
    if (convRes.rows.length === 0) {
      return reply.code(404).send({ error: 'Conversation not found' });
    }
    const conv = convRes.rows[0];

    if (typeof parsed.data.humanTakeover === 'boolean') {
      await query(`UPDATE conversations SET human_takeover = $2 WHERE id = $1`, [
        conv.id,
        parsed.data.humanTakeover,
      ]);
    }

    if (parsed.data.replyText) {
      await query(
        `INSERT INTO messages (conversation_id, sender_role, content) VALUES ($1, 'creator', $2)`,
        [conv.id, parsed.data.replyText]
      );
      if (env.TELEGRAM_BOT_TOKEN) {
        await callTelegramApi('sendMessage', {
          chat_id: conv.customer_telegram_id,
          text: parsed.data.replyText,
        }).catch(() => {});
      }
    }

    return { ok: true };
  });

  // Test/simulate an inquiry through the AI Lead Qualification Engine
  app.post('/api/leads/simulate', { preHandler: [requireAuth] }, async (request, reply) => {
    const { businessId } = request.auth!;
    const schema = z.object({
      customerName: z.string().min(1).max(100).default('Test Customer'),
      messageText: z.string().min(1).max(2000),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }

    const result = await processCustomerInquiry({
      businessId,
      customerTelegramId: 900000000 + Math.floor(Math.random() * 999999),
      customerName: parsed.data.customerName,
      messageText: parsed.data.messageText,
      source: 'simulator',
    });

    return result;
  });
}
