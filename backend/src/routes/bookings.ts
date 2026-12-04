import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { createBooking, getAvailableSlotsForDate, rescheduleBooking } from '../services/bookings.js';

export async function bookingsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/bookings', { preHandler: [requireAuth] }, async (request) => {
    const { businessId } = request.auth!;
    const [bookingsRes, rulesRes] = await Promise.all([
      query(
        `SELECT b.*, s.name AS service_name
         FROM bookings b
         LEFT JOIN services s ON s.id = b.service_id
         WHERE b.business_id = $1
         ORDER BY b.slot_start ASC
         LIMIT 100`,
        [businessId]
      ),
      query(
        `SELECT * FROM availability_rules WHERE business_id = $1 ORDER BY day_of_week, start_time`,
        [businessId]
      ),
    ]);
    return { bookings: bookingsRes.rows, availabilityRules: rulesRes.rows };
  });

  app.get('/api/bookings/slots', { preHandler: [requireAuth] }, async (request, reply) => {
    const { businessId } = request.auth!;
    const { date } = request.query as { date?: string };
    if (!date) return reply.code(400).send({ error: 'date (YYYY-MM-DD) is required' });
    try {
      const slots = await getAvailableSlotsForDate(businessId, date);
      return { slots };
    } catch {
      return reply.code(400).send({ error: 'Invalid date format' });
    }
  });

  app.post('/api/bookings', { preHandler: [requireAuth] }, async (request, reply) => {
    const { businessId } = request.auth!;
    const schema = z.object({
      serviceId: z.string().uuid().optional(),
      leadId: z.string().uuid().optional(),
      customerTelegramId: z.coerce.number().int(),
      customerName: z.string().min(1).max(120),
      slotStart: z.string(),
      slotEnd: z.string(),
      timezone: z.string().default('UTC'),
      notes: z.string().max(1000).default(''),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    try {
      const booking = await createBooking({
        businessId,
        ...parsed.data,
      });
      return reply.code(201).send({ booking });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'SLOT_ALREADY_BOOKED') {
        return reply.code(409).send({ error: 'This time slot is already booked.' });
      }
      return reply.code(400).send({ error: msg || 'Failed to create booking' });
    }
  });

  app.patch('/api/bookings/:id', { preHandler: [requireAuth] }, async (request, reply) => {
    const { businessId } = request.auth!;
    const { id } = request.params as { id: string };
    const schema = z.object({
      status: z.enum(['pending', 'confirmed', 'completed', 'canceled']).optional(),
      slotStart: z.string().optional(),
      slotEnd: z.string().optional(),
      meetingLink: z.string().max(500).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    if (parsed.data.slotStart && parsed.data.slotEnd) {
      try {
        const updated = await rescheduleBooking({
          bookingId: id,
          businessId,
          newSlotStart: parsed.data.slotStart,
          newSlotEnd: parsed.data.slotEnd,
        });
        if (!updated) return reply.code(404).send({ error: 'Booking not found' });
        return { booking: updated };
      } catch (err) {
        if (err instanceof Error && err.message === 'SLOT_ALREADY_BOOKED') {
          return reply.code(409).send({ error: 'Requested new slot is already booked' });
        }
        return reply.code(400).send({ error: 'Invalid reschedule request' });
      }
    }

    const res = await query(
      `UPDATE bookings
       SET status = COALESCE($3, status),
           meeting_link = COALESCE($4, meeting_link),
           updated_at = NOW()
       WHERE id = $1 AND business_id = $2
       RETURNING *`,
      [id, businessId, parsed.data.status ?? null, parsed.data.meetingLink ?? null]
    );
    if (res.rows.length === 0) return reply.code(404).send({ error: 'Booking not found' });
    return { booking: res.rows[0] };
  });

  app.post('/api/bookings/availability', { preHandler: [requireAuth] }, async (request, reply) => {
    const { businessId } = request.auth!;
    const schema = z.object({
      dayOfWeek: z.coerce.number().int().min(0).max(6),
      startTime: z.string().regex(/^\d{2}:\d{2}$/),
      endTime: z.string().regex(/^\d{2}:\d{2}$/),
      slotDurationMinutes: z.coerce.number().int().min(10).max(240).default(30),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const d = parsed.data;
    const res = await query(
      `INSERT INTO availability_rules (business_id, day_of_week, start_time, end_time, slot_duration_minutes)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (business_id, day_of_week, start_time) DO UPDATE SET
         end_time = EXCLUDED.end_time,
         slot_duration_minutes = EXCLUDED.slot_duration_minutes,
         is_active = TRUE
       RETURNING *`,
      [businessId, d.dayOfWeek, d.startTime, d.endTime, d.slotDurationMinutes]
    );
    return reply.code(201).send({ rule: res.rows[0] });
  });
}
