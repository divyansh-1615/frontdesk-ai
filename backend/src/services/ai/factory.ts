import { query } from '../../db/pool.js';
import { env } from '../../config/env.js';
import { decryptSecret } from '../../utils/crypto.js';
import { deductCredits, getCreditSummary } from '../credits.js';
import { GeminiAdapter } from './gemini.js';
import { OpenAiAdapter } from './openai.js';
import { AiCompletionRequest, AiCompletionResponse, AiProviderAdapter, AiProviderName } from './types.js';

export function createAdapter(
  provider: AiProviderName,
  apiKey: string,
  baseUrl?: string
): AiProviderAdapter {
  if (provider === 'gemini') {
    return new GeminiAdapter(apiKey);
  }
  return new OpenAiAdapter(apiKey, baseUrl || 'https://api.openai.com/v1', provider);
}

async function withRetry<T>(fn: () => Promise<T>, retries = 2): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : '';
      const isRetryable = msg.includes('429') || msg.includes('500') || msg.includes('503') || msg.includes('abort');
      if (!isRetryable || i === retries) break;
      await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
  }
  throw lastErr;
}

export async function runCreatorAiCompletion(params: {
  creatorId: string;
  operationId: string;
  request: Omit<AiCompletionRequest, 'model'> & { model?: string };
}): Promise<{ response: AiCompletionResponse; usedByok: boolean; creditsCharged: number }> {
  const { creatorId, operationId, request } = params;

  // 1. Check BYOK config
  const byokRes = await query<{
    id: string;
    provider: AiProviderName;
    model: string;
    base_url: string;
    encrypted_api_key: string;
    key_iv: string;
    key_auth_tag: string;
    is_enabled: boolean;
  }>(
    `SELECT id, provider, model, base_url, encrypted_api_key, key_iv, key_auth_tag, is_enabled
     FROM byok_configs
     WHERE creator_id = $1 AND is_enabled = TRUE`,
    [creatorId]
  );

  if (byokRes.rows.length > 0) {
    const cfg = byokRes.rows[0];
    const apiKey = decryptSecret(cfg.encrypted_api_key, cfg.key_iv, cfg.key_auth_tag);
    const adapter = createAdapter(cfg.provider, apiKey, cfg.base_url);
    const response = await withRetry(() =>
      adapter.complete({
        ...request,
        model: request.model || cfg.model,
      })
    );

    await query(
      `UPDATE byok_configs
       SET usage_requests = usage_requests + 1,
           usage_tokens = usage_tokens + $2,
           updated_at = NOW()
       WHERE id = $1`,
      [cfg.id, response.totalTokens]
    );

    return { response, usedByok: true, creditsCharged: 0 };
  }

  // 2. Platform-funded AI credits
  const defaultsRes = await query<{
    value: { provider?: AiProviderName; model?: string; max_tokens?: number };
  }>(`SELECT value FROM platform_config WHERE key = 'ai_defaults'`);
  const defaults = defaultsRes.rows[0]?.value ?? {};

  const provider: AiProviderName = defaults.provider || (env.PLATFORM_GEMINI_API_KEY ? 'gemini' : 'openai');
  const apiKey = provider === 'gemini' ? env.PLATFORM_GEMINI_API_KEY : env.PLATFORM_OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error('NO_AI_KEY_CONFIGURED');
  }

  const creditSummary = await getCreditSummary(creatorId);
  if (creditSummary.balance < 1) {
    throw new Error('INSUFFICIENT_AI_CREDITS');
  }

  const model = request.model || defaults.model || (provider === 'gemini' ? 'gemini-2.5-flash' : 'gpt-4o-mini');
  const adapter = createAdapter(provider, apiKey);
  const response = await withRetry(() =>
    adapter.complete({
      ...request,
      model,
      maxTokens: request.maxTokens ?? defaults.max_tokens ?? 800,
    })
  );

  // Deduct credits only after successful AI completion
  const creditsToCharge = Math.max(1, Math.ceil(response.totalTokens / 1000));
  const actualCharge = Math.min(creditsToCharge, creditSummary.balance);
  await deductCredits({
    creatorId,
    amount: actualCharge,
    idempotencyKey: `ai_op_${operationId}`,
    description: `AI Front Desk (${response.provider}/${response.model}, ${response.totalTokens} tokens)`,
    metadata: {
      provider: response.provider,
      model: response.model,
      inputTokens: response.inputTokens,
      outputTokens: response.outputTokens,
      totalTokens: response.totalTokens,
    },
  });

  return { response, usedByok: false, creditsCharged: actualCharge };
}

export async function testAiConnection(params: {
  provider: AiProviderName;
  apiKey: string;
  model: string;
  baseUrl?: string;
}): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  const start = Date.now();
  try {
    const adapter = createAdapter(params.provider, params.apiKey, params.baseUrl);
    const res = await adapter.complete({
      model: params.model,
      messages: [{ role: 'user', content: 'Reply with exactly: OK' }],
      maxTokens: 10,
      temperature: 0,
    });
    return {
      ok: true,
      latencyMs: Date.now() - start,
      message: `Connected (${res.provider}/${res.model})`,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: err instanceof Error ? err.message : 'Connection failed',
    };
  }
}
