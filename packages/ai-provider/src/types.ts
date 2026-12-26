export type AiTask =
  | 'commentary'
  | 'moderation'
  | 'ask_intent'
  | 'ask_answer'
  | 'innings_summary';

export interface AiCompletionRequest {
  task: AiTask;
  systemPrompt: string;
  userPrompt: string;
  maxTokens: number;
  temperature: number;
  timeoutMs: number;
  responseFormat?: 'text' | 'json';
}

export interface AiCompletionResponse {
  content: string;
  provider: string;
  model: string;
  latencyMs: number;
}

export interface AiProvider {
  readonly name: string;
  complete(req: AiCompletionRequest): Promise<AiCompletionResponse>;
}

export class AiProviderError extends Error {
  constructor(
    message: string,
    public readonly provider: string,
    public readonly isTimeout = false,
    public readonly statusCode?: number,
  ) {
    super(message);
    this.name = 'AiProviderError';
  }
}
