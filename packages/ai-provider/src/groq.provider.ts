import {
  type AiCompletionRequest,
  type AiCompletionResponse,
  type AiProvider,
  AiProviderError,
  type AiTask,
} from './types';

export interface GroqProviderOptions {
  apiKey: string;
  fastModel?: string;
  smartModel?: string;
  baseUrl?: string;
}

const FAST_TASKS = new Set<AiTask>(['moderation', 'commentary']);

export class GroqAiProvider implements AiProvider {
  readonly name = 'groq';
  private readonly apiKey: string;
  private readonly fastModel: string;
  private readonly smartModel: string;
  private readonly baseUrl: string;

  constructor(options: GroqProviderOptions) {
    this.apiKey = options.apiKey;
    this.fastModel = options.fastModel ?? 'llama-3.1-8b-instant';
    this.smartModel = options.smartModel ?? 'llama-3.3-70b-versatile';
    this.baseUrl =
      options.baseUrl ?? 'https://api.groq.com/openai/v1/chat/completions';
  }

  private resolveModel(task: AiTask): string {
    return FAST_TASKS.has(task) ? this.fastModel : this.smartModel;
  }

  async complete(req: AiCompletionRequest): Promise<AiCompletionResponse> {
    if (!this.apiKey) {
      throw new AiProviderError('GROQ_API_KEY is not configured', this.name);
    }

    const model = this.resolveModel(req.task);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), req.timeoutMs);
    const startedAt = Date.now();

    try {
      const body: Record<string, unknown> = {
        model,
        messages: [
          { role: 'system', content: req.systemPrompt },
          { role: 'user', content: req.userPrompt },
        ],
        max_tokens: req.maxTokens,
        temperature: req.temperature,
      };

      if (req.responseFormat === 'json') {
        body.response_format = { type: 'json_object' };
      }

      const response = await fetch(this.baseUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        throw new AiProviderError(
          `Groq API HTTP ${response.status}: ${errText.slice(0, 200)}`,
          this.name,
          false,
          response.status,
        );
      }

      const json = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = json.choices?.[0]?.message?.content?.trim();
      if (!content) {
        throw new AiProviderError('Groq API returned empty content', this.name);
      }

      return {
        content,
        provider: this.name,
        model,
        latencyMs: Date.now() - startedAt,
      };
    } catch (err: unknown) {
      if (err instanceof AiProviderError) {
        throw err;
      }
      const isAbort =
        err instanceof Error &&
        (err.name === 'AbortError' || err.message.toLowerCase().includes('abort'));
      throw new AiProviderError(
        isAbort
          ? `Groq API request timed out after ${req.timeoutMs}ms`
          : `Groq API request failed: ${err instanceof Error ? err.message : 'unknown error'}`,
        this.name,
        isAbort,
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
