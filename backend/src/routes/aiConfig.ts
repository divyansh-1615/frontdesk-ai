import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';

export async function aiConfigRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/ai-config', { preHandler: [requireAuth] }, async (request) => {
    const { businessId } = request.auth!;
    const [bizRes, kbRes, docsRes] = await Promise.all([
      query(
        `SELECT name, category, description, welcome_message, ai_tone, ai_enabled,
                qualification_questions, escalation_rules, operating_hours, faqs, timezone
         FROM businesses WHERE id = $1`,
        [businessId]
      ),
      query(`SELECT * FROM knowledge_base WHERE business_id = $1 ORDER BY created_at DESC`, [businessId]),
      query(`SELECT id, file_name, mime_type, file_size_bytes, created_at FROM documents WHERE business_id = $1 ORDER BY created_at DESC`, [
        businessId,
      ]),
    ]);
    return {
      business: bizRes.rows[0] ?? null,
      knowledgeBase: kbRes.rows,
      documents: docsRes.rows,
    };
  });

  app.patch('/api/ai-config', { preHandler: [requireAuth] }, async (request, reply) => {
    const { businessId } = request.auth!;
    const schema = z.object({
      name: z.string().min(1).max(120).optional(),
      category: z.string().max(60).optional(),
      description: z.string().max(4000).optional(),
      welcomeMessage: z.string().max(1000).optional(),
      aiTone: z.string().max(200).optional(),
      aiEnabled: z.boolean().optional(),
      qualificationQuestions: z.array(z.string().max(300)).max(10).optional(),
      escalationRules: z.record(z.boolean()).optional(),
      operatingHours: z.record(z.unknown()).optional(),
      faqs: z.array(z.object({ q: z.string(), a: z.string() })).max(30).optional(),
      timezone: z.string().max(64).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const d = parsed.data;
    const res = await query(
      `UPDATE businesses SET
         name = COALESCE($2, name),
         category = COALESCE($3, category),
         description = COALESCE($4, description),
         welcome_message = COALESCE($5, welcome_message),
         ai_tone = COALESCE($6, ai_tone),
         ai_enabled = COALESCE($7, ai_enabled),
         qualification_questions = COALESCE($8, qualification_questions),
         escalation_rules = COALESCE($9, escalation_rules),
         operating_hours = COALESCE($10, operating_hours),
         faqs = COALESCE($11, faqs),
         timezone = COALESCE($12, timezone),
         updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        businessId,
        d.name ?? null,
        d.category ?? null,
        d.description ?? null,
        d.welcomeMessage ?? null,
        d.aiTone ?? null,
        d.aiEnabled ?? null,
        d.qualificationQuestions ? JSON.stringify(d.qualificationQuestions) : null,
        d.escalationRules ? JSON.stringify(d.escalationRules) : null,
        d.operatingHours ? JSON.stringify(d.operatingHours) : null,
        d.faqs ? JSON.stringify(d.faqs) : null,
        d.timezone ?? null,
      ]
    );
    return { business: res.rows[0] };
  });

  app.post('/api/ai-config/knowledge', { preHandler: [requireAuth] }, async (request, reply) => {
    const { businessId } = request.auth!;
    const schema = z.object({
      title: z.string().min(1).max(200),
      content: z.string().min(1).max(20000),
      tags: z.array(z.string()).default([]),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const res = await query(
      `INSERT INTO knowledge_base (business_id, title, content, source_type, tags)
       VALUES ($1, $2, $3, 'manual', $4)
       RETURNING *`,
      [businessId, parsed.data.title, parsed.data.content, parsed.data.tags]
    );
    return reply.code(201).send({ entry: res.rows[0] });
  });

  app.delete('/api/ai-config/knowledge/:id', { preHandler: [requireAuth] }, async (request, reply) => {
    const { businessId } = request.auth!;
    const { id } = request.params as { id: string };
    const res = await query(
      `DELETE FROM knowledge_base WHERE id = $1 AND business_id = $2 RETURNING id`,
      [id, businessId]
    );
    if (res.rows.length === 0) return reply.code(404).send({ error: 'Not found' });
    return { deleted: true };
  });

  app.post('/api/ai-config/documents', { preHandler: [requireAuth] }, async (request, reply) => {
    const { businessId } = request.auth!;
    const file = await request.file();
    if (!file) {
      return reply.code(400).send({ error: 'File upload required' });
    }
    const allowedMimes = ['text/plain', 'text/markdown', 'text/csv', 'application/json'];
    const isTextLike =
      allowedMimes.includes(file.mimetype) ||
      /\.(txt|md|csv|json)$/i.test(file.filename);
    if (!isTextLike) {
      return reply.code(400).send({
        error: 'Supported document formats: .txt, .md, .csv, .json',
      });
    }

    const buf = await file.toBuffer();
    if (buf.length > 1024 * 1024) {
      return reply.code(400).send({ error: 'Document must be under 1MB' });
    }
    const text = buf.toString('utf8').slice(0, 50000);

    const kbRes = await query<{ id: string }>(
      `INSERT INTO knowledge_base (business_id, title, content, source_type)
       VALUES ($1, $2, $3, 'document')
       RETURNING id`,
      [businessId, `Doc: ${file.filename}`, text]
    );

    const docRes = await query(
      `INSERT INTO documents (business_id, file_name, mime_type, file_size_bytes, extracted_text, knowledge_entry_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, file_name, mime_type, file_size_bytes, created_at`,
      [businessId, file.filename, file.mimetype, buf.length, text, kbRes.rows[0].id]
    );

    return reply.code(201).send({ document: docRes.rows[0] });
  });
}
