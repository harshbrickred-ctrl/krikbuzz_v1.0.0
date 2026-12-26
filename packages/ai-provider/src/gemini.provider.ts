import {
  type AiCompletionRequest,
  type AiCompletionResponse,
  type AiProvider,
  AiProviderError,
} from './types';

export interface GeminiProviderOptions {
  apiKey: string;
  model?: string;
}

export class GeminiAiProvider implements AiProvider {
  readonly name = 'gemini';
  private readonly apiKey: string;
  private readonly model: string;

  constructor(options: GeminiProviderOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model ?? 'gemini-2.0-flash';
  }

  async complete(req: AiCompletionRequest): Promise<AiCompletionResponse> {
    if (!this.apiKey) {
      throw new AiProviderError('GEMINI_API_KEY is not configured', this.name);
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      this.model,
    )}:generateContent?key=${encodeURIComponent(this.apiKey)}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), req.timeoutMs);
    const startedAt = Date.now();

    try {
      const generationConfig: Record<string, unknown> = {
        maxOutputTokens: req.maxTokens,
        temperature: req.temperature,
      };
      if (req.responseFormat === 'json') {
        generationConfig.responseMimeType = 'application/json';
      }

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: req.systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: req.userPrompt }] }],
          generationConfig,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        throw new AiProviderError(
          `Gemini API HTTP ${response.status}: ${errText.slice(0, 200)}`,
          this.name,
          false,
          response.status,
        );
      }

      const json = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const content = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (!content) {
        throw new AiProviderError('Gemini API returned empty content', this.name);
      }

      return {
        content,
        provider: this.name,
        model: this.model,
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
          ? `Gemini API request timed out after ${req.timeoutMs}ms`
          : `Gemini API request failed: ${err instanceof Error ? err.message : 'unknown error'}`,
        this.name,
        isAbort,
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
