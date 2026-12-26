import { GeminiAiProvider } from './gemini.provider';
import { GroqAiProvider } from './groq.provider';
import { MockAiProvider } from './mock.provider';
import type { AiProvider } from './types';

export * from './types';
export * from './groq.provider';
export * from './gemini.provider';
export * from './mock.provider';

export function createAiProvider(
  env: Record<string, string | undefined> = process.env,
): AiProvider {
  const selected = (env.AI_PROVIDER ?? 'groq').toLowerCase();

  if (selected === 'mock') {
    return new MockAiProvider();
  }

  if (selected === 'gemini') {
    return new GeminiAiProvider({
      apiKey: env.GEMINI_API_KEY ?? '',
    });
  }

  return new GroqAiProvider({
    apiKey: env.GROQ_API_KEY ?? '',
    fastModel: env.GROQ_MODEL_FAST || 'llama-3.1-8b-instant',
    smartModel: env.GROQ_MODEL_SMART || 'llama-3.3-70b-versatile',
  });
}
