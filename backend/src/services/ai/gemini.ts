import { AiCompletionRequest, AiCompletionResponse, AiProviderAdapter, estimateTokens } from './types.js';

export class GeminiAdapter implements AiProviderAdapter {
  constructor(private readonly apiKey: string, private readonly timeoutMs = 20000) {}

  async complete(req: AiCompletionRequest): Promise<AiCompletionResponse> {
    const systemMsg = req.messages.find((m) => m.role === 'system')?.content;
    const contents = req.messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

    const model = req.model || 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;

    const body: Record<string, unknown> = {
      contents,
      generationConfig: {
        temperature: req.temperature ?? 0.4,
        maxOutputTokens: req.maxTokens ?? 800,
        ...(req.jsonMode ? { responseMimeType: 'application/json' } : {}),
      },
    };
    if (systemMsg) {
      body.systemInstruction = { parts: [{ text: systemMsg }] };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errBody = await res.text();
        throw new Error(`Gemini API error ${res.status}: ${errBody.slice(0, 300)}`);
      }

      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
      };

      const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
      const inputTokens =
        data.usageMetadata?.promptTokenCount ??
        estimateTokens(req.messages.map((m) => m.content).join(' '));
      const outputTokens = data.usageMetadata?.candidatesTokenCount ?? estimateTokens(text);

      return {
        text,
        inputTokens,
        outputTokens,
        totalTokens: data.usageMetadata?.totalTokenCount ?? inputTokens + outputTokens,
        provider: 'gemini',
        model,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
