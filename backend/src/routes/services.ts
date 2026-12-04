import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';

const serviceSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(2000).default(''),
  category: z.string().max(60).default('consultation'),
  priceStars: z.coerce.number().int().min(0).default(0),
  priceUsdCents: z.coerce.number().int().min(0).default(0),
  durationMinutes: z.coerce.number().int().positive().nullable().optional(),
  requiresBooking: z.boolean().default(true),
  availabilityNote: z.string().max(300).default('Flexible slots available'),
  serviceFaqs: z.array(z.object({ q: z.string(), a: z.string() })).default([]),
  meetingLinkTemplate: z.string().max(500).default(''),
  isActive: z.boolean().default(true),
});

export async function servicesRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/services', { preHandler: [requireAuth] }, async (request) => {
    const { businessId } = request.auth!;
    const res = await query(
      `SELECT * FROM services WHERE business_id = $1 ORDER BY sort_order, created_at DESC`,
      [businessId]
    );
    return { services: res.rows };
  });

  app.post('/api/services', { preHandler: [requireAuth] }, async (request, reply) => {
    const { businessId } = request.auth!;
    const parsed = serviceSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const d = parsed.data;
    const res = await query(
      `INSERT INTO services (
         business_id, name, description, category, price_stars, price_usd_cents,
         duration_minutes, requires_booking, availability_note, service_faqs,
         meeting_link_template, is_active
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING *`,
      [
        businessId,
        d.name,
        d.description,
        d.category,
        d.priceStars,
        d.priceUsdCents,
        d.durationMinutes ?? 30,
        d.requiresBooking,
        d.availabilityNote,
        JSON.stringify(d.serviceFaqs),
        d.meetingLinkTemplate,
        d.isActive,
      ]
    );
    return reply.code(201).send({ service: res.rows[0] });
  });

  app.patch('/api/services/:id', { preHandler: [requireAuth] }, async (request, reply) => {
    const { businessId } = request.auth!;
    const { id } = request.params as { id: string };
    const parsed = serviceSchema.partial().safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const d = parsed.data;
    const res = await query(
      `UPDATE services SET
         name = COALESCE($3, name),
         description = COALESCE($4, description),
         category = COALESCE($5, category),
         price_stars = COALESCE($6, price_stars),
         price_usd_cents = COALESCE($7, price_usd_cents),
         duration_minutes = COALESCE($8, duration_minutes),
         requires_booking = COALESCE($9, requires_booking),
         availability_note = COALESCE($10, availability_note),
         service_faqs = COALESCE($11, service_faqs),
         meeting_link_template = COALESCE($12, meeting_link_template),
         is_active = COALESCE($13, is_active),
         updated_at = NOW()
       WHERE id = $1 AND business_id = $2
       RETURNING *`,
      [
        id,
        businessId,
        d.name ?? null,
        d.description ?? null,
        d.category ?? null,
        d.priceStars ?? null,
        d.priceUsdCents ?? null,
        d.durationMinutes === undefined ? null : d.durationMinutes,
        d.requiresBooking ?? null,
        d.availabilityNote ?? null,
        d.serviceFaqs ? JSON.stringify(d.serviceFaqs) : null,
        d.meetingLinkTemplate ?? null,
        d.isActive ?? null,
      ]
    );
    if (res.rows.length === 0) {
      return reply.code(404).send({ error: 'Service not found' });
    }
    return { service: res.rows[0] };
  });

  app.delete('/api/services/:id', { preHandler: [requireAuth] }, async (request, reply) => {
    const { businessId } = request.auth!;
    const { id } = request.params as { id: string };
    const res = await query(
      `DELETE FROM services WHERE id = $1 AND business_id = $2 RETURNING id`,
      [id, businessId]
    );
    if (res.rows.length === 0) {
      return reply.code(404).send({ error: 'Service not found' });
    }
    return { deleted: true };
  });
}
