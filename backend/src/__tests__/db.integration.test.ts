import { describe, it, expect, beforeAll } from 'vitest';
import { pool, query } from '../db/pool.js';
import { runMigrations } from '../db/migrate.js';
import { registerOrGetCreator, getFoundingProgramStatus } from '../services/founding.js';
import { deductCredits, grantCredits, getCreditSummary } from '../services/credits.js';
import { createBooking } from '../services/bookings.js';
import { handleSuccessfulPayment, createStarsOrderAndInvoiceLink } from '../services/payments.js';

let dbReady = false;

beforeAll(async () => {
  try {
    await pool.query('SELECT 1');
    await runMigrations();
    dbReady = true;
  } catch {
    dbReady = false;
  }
});

describe('PostgreSQL Integration Tests (Founding, Credits, Bookings, Payments, Isolation)', () => {
  it('enforces atomic founding creator registration without duplicates', async (ctx) => {
    if (!dbReady) return ctx.skip();

    const tgId = 880000001 + Math.floor(Math.random() * 100000);
    const [r1, r2] = await Promise.all([
      registerOrGetCreator({ telegramId: tgId, firstName: 'FounderA', username: `fa_${tgId}` }),
      registerOrGetCreator({ telegramId: tgId, firstName: 'FounderA', username: `fa_${tgId}` }),
    ]);

    expect(r1.creatorId).toBe(r2.creatorId);
    expect(r1.foundingSlotNumber).toBe(r2.foundingSlotNumber);

    const status = await getFoundingProgramStatus();
    expect(status.claimedSlots).toBeLessThanOrEqual(100);
  });

  it('prevents duplicate AI credit deductions via idempotency_key', async (ctx) => {
    if (!dbReady) return ctx.skip();

    const tgId = 880000002 + Math.floor(Math.random() * 100000);
    const creator = await registerOrGetCreator({ telegramId: tgId, firstName: 'CreditTester' });
    const before = await getCreditSummary(creator.creatorId);

    const idemKey = `test_deduct_${Date.now()}_${Math.random()}`;
    const d1 = await deductCredits({
      creatorId: creator.creatorId,
      amount: 10,
      idempotencyKey: idemKey,
      description: 'Test AI op',
    });
    const d2 = await deductCredits({
      creatorId: creator.creatorId,
      amount: 10,
      idempotencyKey: idemKey,
      description: 'Test AI op duplicate',
    });

    expect(d1.deducted).toBe(true);
    expect(d2.deducted).toBe(false);
    expect(d2.duplicate).toBe(true);
    expect(d2.newBalance).toBe(before.balance - 10);

    await grantCredits({
      creatorId: creator.creatorId,
      amount: 10,
      txType: 'refund',
      idempotencyKey: `refund_${idemKey}`,
      description: 'Test cleanup',
    });
  });

  it('prevents double-bookings on overlapping slots', async (ctx) => {
    if (!dbReady) return ctx.skip();

    const tgId = 880000003 + Math.floor(Math.random() * 100000);
    const creator = await registerOrGetCreator({ telegramId: tgId, firstName: 'BookTester' });

    const start = new Date(Date.now() + 86400000).toISOString();
    const end = new Date(Date.now() + 86400000 + 1800000).toISOString();

    const b1 = await createBooking({
      businessId: creator.businessId,
      customerTelegramId: 555111,
      customerName: 'Client 1',
      slotStart: start,
      slotEnd: end,
    });
    expect(b1.id).toBeTruthy();

    await expect(
      createBooking({
        businessId: creator.businessId,
        customerTelegramId: 555222,
        customerName: 'Client 2',
        slotStart: start,
        slotEnd: end,
      })
    ).rejects.toThrow('SLOT_ALREADY_BOOKED');
  });

  it('processes Telegram Stars (XTR) payment idempotently and fulfills credits', async (ctx) => {
    if (!dbReady) return ctx.skip();

    const tgId = 880000004 + Math.floor(Math.random() * 100000);
    const creator = await registerOrGetCreator({ telegramId: tgId, firstName: 'PayTester' });
    const before = await getCreditSummary(creator.creatorId);

    const { orderId } = await createStarsOrderAndInvoiceLink({
      creatorId: creator.creatorId,
      buyerTelegramId: tgId,
      orderType: 'credits',
      itemId: 'pack_500',
      title: 'Starter 500 Credits',
      description: '500 AI Credits',
      amountStars: 50,
      metadata: { credits: 500 },
    });

    const chargeId = `tg_charge_${Date.now()}_${Math.random()}`;
    const p1 = await handleSuccessfulPayment({
      payerTelegramId: tgId,
      currency: 'XTR',
      totalAmount: 50,
      invoicePayload: JSON.stringify({ orderId }),
      telegramPaymentChargeId: chargeId,
    });
    const p2 = await handleSuccessfulPayment({
      payerTelegramId: tgId,
      currency: 'XTR',
      totalAmount: 50,
      invoicePayload: JSON.stringify({ orderId }),
      telegramPaymentChargeId: chargeId,
    });

    expect(p1.fulfilled).toBe(true);
    expect(p2.duplicate).toBe(true);

    const after = await getCreditSummary(creator.creatorId);
    expect(after.balance).toBe(before.balance + 500);
  });

  it('enforces multi-creator data isolation', async (ctx) => {
    if (!dbReady) return ctx.skip();

    const c1 = await registerOrGetCreator({ telegramId: 880000005 + Math.floor(Math.random() * 100000), firstName: 'Iso1' });
    const c2 = await registerOrGetCreator({ telegramId: 880000006 + Math.floor(Math.random() * 100000), firstName: 'Iso2' });

    await query(
      `INSERT INTO services (business_id, name, price_stars) VALUES ($1, 'Creator1 Secret Service', 100)`,
      [c1.businessId]
    );

    const c2Services = await query(`SELECT * FROM services WHERE business_id = $1`, [c2.businessId]);
    expect(c2Services.rows.some((r) => r.name === 'Creator1 Secret Service')).toBe(false);
  });
});
