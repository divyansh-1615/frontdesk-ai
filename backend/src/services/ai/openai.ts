import { AiCompletionRequest, AiCompletionResponse, AiProviderAdapter, AiProviderName, estimateTokens } from './types.js';

export class OpenAiAdapter implements AiProviderAdapter {
  constructor(
    private readonly apiKey: string,
    private readonly baseUrl = 'https://api.openai.com/v1',
    private readonly providerName: AiProviderName = 'openai',
    private readonly timeoutMs = 20000
  ) {}

  async complete(req: AiCompletionRequest): Promise<AiCompletionResponse> {
    const cleanBase = (this.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const url = `${cleanBase}/chat/completions`;
    const model = req.model || 'gpt-4o-mini';

    const body: Record<string, unknown> = {
      model,
      messages: req.messages,
      temperature: req.temperature ?? 0.4,
      max_tokens: req.maxTokens ?? 800,
      ...(req.jsonMode ? { response_format: { type: 'json_object' } } : {}),
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errBody = await res.text();
        throw new Error(`OpenAI API error ${res.status}: ${errBody.slice(0, 300)}`);
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
      };

      const text = data.choices?.[0]?.message?.content ?? '';
      const inputTokens =
        data.usage?.prompt_tokens ?? estimateTokens(req.messages.map((m) => m.content).join(' '));
      const outputTokens = data.usage?.completion_tokens ?? estimateTokens(text);

      return {
        text,
        inputTokens,
        outputTokens,
        totalTokens: data.usage?.total_tokens ?? inputTokens + outputTokens,
        provider: this.providerName,
        model,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
