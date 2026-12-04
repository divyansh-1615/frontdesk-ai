import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { env } from '../config/env.js';

describe('HTTP Security & Webhook Guards', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('rejects Telegram webhook calls without valid secret token', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/webhook/telegram',
      headers: { 'x-telegram-bot-api-secret-token': 'wrong-secret' },
      payload: { update_id: 1 },
    });
    expect(res.statusCode).toBe(401);
  });

  it('rejects unauthenticated requests to protected creator routes', async () => {
    const endpoints = ['/api/auth/me', '/api/dashboard/overview', '/api/leads', '/api/services', '/api/byok'];
    for (const url of endpoints) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode).toBe(401);
    }
  });

  it('rejects non-admin access to admin routes', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/admin/overview',
      headers: { 'x-admin-key': 'invalid-key' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('validates initData endpoint rejects invalid payload', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/telegram',
      payload: { initData: 'hash=deadbeef&user=%7B%7D' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('webhook accepts valid secret token format check', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/webhook/telegram',
      headers: { 'x-telegram-bot-api-secret-token': env.TELEGRAM_WEBHOOK_SECRET },
      payload: {},
    });
    expect(res.statusCode).toBe(400); // Missing update_id, passed secret check!
  });
});
