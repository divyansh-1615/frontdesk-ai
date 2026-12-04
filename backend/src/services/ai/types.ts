export type AiProviderName = 'gemini' | 'openai' | 'openai_compatible';

export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiCompletionRequest {
  messages: AiChatMessage[];
  model: string;
  temperature?: number;
  maxTokens?: number;
  jsonMode?: boolean;
}

export interface AiCompletionResponse {
  text: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  provider: AiProviderName;
  model: string;
}

export interface AiProviderAdapter {
  complete(req: AiCompletionRequest): Promise<AiCompletionResponse>;
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}
