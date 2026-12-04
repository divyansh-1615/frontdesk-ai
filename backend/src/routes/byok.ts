import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { query } from '../db/pool.js';
import { requireAuth } from '../middleware/auth.js';
import { encryptSecret, maskApiKey } from '../utils/crypto.js';
import { testAiConnection } from '../services/ai/factory.js';

export async function byokRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/byok', { preHandler: [requireAuth] }, async (request) => {
    const { creatorId } = request.auth!;
    const res = await query(
      `SELECT id, provider, model, base_url, masked_key, is_enabled,
              last_tested_at, last_test_status, usage_requests, usage_tokens, updated_at
       FROM byok_configs
       WHERE creator_id = $1`,
      [creatorId]
    );
    return { config: res.rows[0] ?? null };
  });

  app.put('/api/byok', { preHandler: [requireAuth] }, async (request, reply) => {
    const { creatorId } = request.auth!;
    const schema = z.object({
      provider: z.enum(['gemini', 'openai', 'openai_compatible']),
      model: z.string().min(1).max(120),
      baseUrl: z.string().max(300).default(''),
      apiKey: z.string().min(8).max(300).optional(),
      isEnabled: z.boolean().default(true),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });
    const d = parsed.data;

    if (d.apiKey) {
      const { ciphertext, iv, authTag } = encryptSecret(d.apiKey.trim());
      const masked = maskApiKey(d.apiKey.trim());
      const res = await query(
        `INSERT INTO byok_configs (
           creator_id, provider, model, base_url, encrypted_api_key,
           key_iv, key_auth_tag, masked_key, is_enabled
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (creator_id) DO UPDATE SET
           provider = EXCLUDED.provider,
           model = EXCLUDED.model,
           base_url = EXCLUDED.base_url,
           encrypted_api_key = EXCLUDED.encrypted_api_key,
           key_iv = EXCLUDED.key_iv,
           key_auth_tag = EXCLUDED.key_auth_tag,
           masked_key = EXCLUDED.masked_key,
           is_enabled = EXCLUDED.is_enabled,
           updated_at = NOW()
         RETURNING id, provider, model, base_url, masked_key, is_enabled, last_tested_at, last_test_status, usage_requests, usage_tokens`,
        [creatorId, d.provider, d.model, d.baseUrl, ciphertext, iv, authTag, masked, d.isEnabled]
      );
      return { config: res.rows[0] };
    }

    const res = await query(
      `UPDATE byok_configs
       SET provider = $2, model = $3, base_url = $4, is_enabled = $5, updated_at = NOW()
       WHERE creator_id = $1
       RETURNING id, provider, model, base_url, masked_key, is_enabled, last_tested_at, last_test_status, usage_requests, usage_tokens`,
      [creatorId, d.provider, d.model, d.baseUrl, d.isEnabled]
    );
    if (res.rows.length === 0) {
      return reply.code(400).send({ error: 'API key is required for initial BYOK setup' });
    }
    return { config: res.rows[0] };
  });

  app.post('/api/byok/test', { preHandler: [requireAuth] }, async (request, reply) => {
    const { creatorId } = request.auth!;
    const schema = z.object({
      provider: z.enum(['gemini', 'openai', 'openai_compatible']),
      model: z.string().min(1),
      baseUrl: z.string().optional(),
      apiKey: z.string().min(8),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.flatten() });

    const result = await testAiConnection(parsed.data);
    await query(
      `UPDATE byok_configs
       SET last_tested_at = NOW(), last_test_status = $2
       WHERE creator_id = $1`,
      [creatorId, result.ok ? 'ok' : 'failed']
    );
    return result;
  });

  app.delete('/api/byok', { preHandler: [requireAuth] }, async (request) => {
    const { creatorId } = request.auth!;
    await query(`DELETE FROM byok_configs WHERE creator_id = $1`, [creatorId]);
    return { deleted: true };
  });
}
