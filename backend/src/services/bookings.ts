import { query, withTransaction } from '../db/pool.js';

export interface CreateBookingInput {
  businessId: string;
  serviceId?: string;
  leadId?: string;
  customerTelegramId: number;
  customerName: string;
  slotStart: string; // ISO string
  slotEnd: string;   // ISO string
  timezone?: string;
  notes?: string;
}

export async function createBooking(input: CreateBookingInput) {
  const start = new Date(input.slotStart);
  const end = new Date(input.slotEnd);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    throw new Error('INVALID_SLOT_RANGE');
  }

  try {
    return await withTransaction(async (client) => {
      // Lock overlapping active bookings for this business to prevent race conditions
      const overlap = await client.query(
        `SELECT id FROM bookings
         WHERE business_id = $1
           AND status IN ('pending', 'confirmed')
           AND slot_start < $3
           AND slot_end > $2
         FOR UPDATE`,
        [input.businessId, start.toISOString(), end.toISOString()]
      );

      if (overlap.rows.length > 0) {
        throw new Error('SLOT_ALREADY_BOOKED');
      }

      let meetingLink = '';
      if (input.serviceId) {
        const svcRes = await client.query<{ meeting_link_template: string }>(
          `SELECT meeting_link_template FROM services WHERE id = $1 AND business_id = $2`,
          [input.serviceId, input.businessId]
        );
        meetingLink = svcRes.rows[0]?.meeting_link_template ?? '';
      }

      const res = await client.query(
        `INSERT INTO bookings (
           business_id, service_id, lead_id, customer_telegram_id, customer_name,
           slot_start, slot_end, timezone, status, meeting_link, notes
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', $9, $10)
         RETURNING *`,
        [
          input.businessId,
          input.serviceId ?? null,
          input.leadId ?? null,
          input.customerTelegramId,
          input.customerName,
          start.toISOString(),
          end.toISOString(),
          input.timezone ?? 'UTC',
          meetingLink,
          input.notes ?? '',
        ]
      );

      return res.rows[0];
    });
  } catch (err: unknown) {
    const pgCode = (err as { code?: string })?.code;
    if (pgCode === '23505') {
      throw new Error('SLOT_ALREADY_BOOKED');
    }
    throw err;
  }
}

export async function rescheduleBooking(params: {
  bookingId: string;
  businessId: string;
  newSlotStart: string;
  newSlotEnd: string;
}) {
  const start = new Date(params.newSlotStart);
  const end = new Date(params.newSlotEnd);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    throw new Error('INVALID_SLOT_RANGE');
  }

  return withTransaction(async (client) => {
    const overlap = await client.query(
      `SELECT id FROM bookings
       WHERE business_id = $1
         AND id <> $2
         AND status IN ('pending', 'confirmed')
         AND slot_start < $4
         AND slot_end > $3
       FOR UPDATE`,
      [params.businessId, params.bookingId, start.toISOString(), end.toISOString()]
    );
    if (overlap.rows.length > 0) {
      throw new Error('SLOT_ALREADY_BOOKED');
    }

    const res = await client.query(
      `UPDATE bookings
       SET slot_start = $3, slot_end = $4, status = 'confirmed', updated_at = NOW()
       WHERE id = $1 AND business_id = $2
       RETURNING *`,
      [params.bookingId, params.businessId, start.toISOString(), end.toISOString()]
    );
    return res.rows[0] ?? null;
  });
}

export async function getAvailableSlotsForDate(businessId: string, dateStr: string) {
  const targetDate = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(targetDate.getTime())) {
    throw new Error('INVALID_DATE');
  }
  const dayOfWeek = targetDate.getUTCDay();

  const rulesRes = await query<{
    start_time: string;
    end_time: string;
    slot_duration_minutes: number;
  }>(
    `SELECT start_time, end_time, slot_duration_minutes
     FROM availability_rules
     WHERE business_id = $1 AND day_of_week = $2 AND is_active = TRUE`,
    [businessId, dayOfWeek]
  );

  const rules =
    rulesRes.rows.length > 0
      ? rulesRes.rows
      : [{ start_time: '09:00', end_time: '17:00', slot_duration_minutes: 30 }];

  const dayStart = new Date(`${dateStr}T00:00:00Z`);
  const dayEnd = new Date(`${dateStr}T23:59:59Z`);

  const bookedRes = await query<{ slot_start: string; slot_end: string }>(
    `SELECT slot_start, slot_end FROM bookings
     WHERE business_id = $1
       AND status IN ('pending', 'confirmed')
       AND slot_start >= $2 AND slot_start <= $3`,
    [businessId, dayStart.toISOString(), dayEnd.toISOString()]
  );

  const booked = bookedRes.rows.map((b) => ({
    start: new Date(b.slot_start).getTime(),
    end: new Date(b.slot_end).getTime(),
  }));

  const slots: Array<{ start: string; end: string; available: boolean }> = [];
  for (const rule of rules) {
    const [sh, sm] = rule.start_time.split(':').map(Number);
    const [eh, em] = rule.end_time.split(':').map(Number);
    let cursor = new Date(dayStart);
    cursor.setUTCHours(sh, sm, 0, 0);
    const windowEnd = new Date(dayStart);
    windowEnd.setUTCHours(eh, em, 0, 0);

    const stepMs = rule.slot_duration_minutes * 60 * 1000;
    while (cursor.getTime() + stepMs <= windowEnd.getTime()) {
      const slotEnd = new Date(cursor.getTime() + stepMs);
      const isConflict = booked.some(
        (b) => cursor.getTime() < b.end && slotEnd.getTime() > b.start
      );
      slots.push({
        start: cursor.toISOString(),
        end: slotEnd.toISOString(),
        available: !isConflict,
      });
      cursor = slotEnd;
    }
  }

  return slots;
}
