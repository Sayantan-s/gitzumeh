import { GoogleGenAI } from '@google/genai';
import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { AppConfig } from '../config/app-config.service.js';
import {
  AiProviderError,
  renderSections,
  type AiProvider,
  type StructuredRequest,
  type StructuredResult,
  type TokenUsage,
} from './ai-provider.js';

const REQUEST_TIMEOUT_MS = 120_000;

/** Gemini implementation of AiProvider, using the official `@google/genai` SDK with JSON-schema structured output. */
@Injectable()
export class GeminiProvider implements AiProvider {
  readonly name = 'gemini';
  readonly model: string;
  private readonly logger = new Logger(GeminiProvider.name);
  private readonly client: GoogleGenAI | null;
  private readonly inputCost: number;
  private readonly outputCost: number;

  constructor(config: AppConfig) {
    const apiKey = config.get('GEMINI_API_KEY');
    this.model = config.get('GEMINI_MODEL');
    this.inputCost = config.get('GEMINI_INPUT_COST_PER_MTOK');
    this.outputCost = config.get('GEMINI_OUTPUT_COST_PER_MTOK');
    this.client = apiKey ? new GoogleGenAI({ apiKey }) : null;
  }

  get configured() {
    return this.client !== null;
  }

  estimateCostUsd(usage: TokenUsage) {
    return (
      (usage.inputTokens * this.inputCost +
        usage.outputTokens * this.outputCost) /
      1_000_000
    );
  }

  async generateStructured<T>(
    req: StructuredRequest<T>,
  ): Promise<StructuredResult<T>> {
    if (!this.client)
      throw new AiProviderError(
        'NOT_CONFIGURED',
        'Gemini is not configured (GEMINI_API_KEY).',
      );
    const jsonSchema = toGeminiSchema(req.schema);
    const signal = req.signal
      ? AbortSignal.any([req.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)])
      : AbortSignal.timeout(REQUEST_TIMEOUT_MS);

    let response;
    try {
      response = await this.client.models.generateContent({
        model: this.model,
        contents: [
          {
            role: 'user',
            parts: [{ text: `${req.task}\n\n${renderSections(req.sections)}` }],
          },
        ],
        config: {
          systemInstruction: req.system,
          responseMimeType: 'application/json',
          responseJsonSchema: jsonSchema,
          maxOutputTokens: req.maxOutputTokens,
          temperature: req.temperature ?? 0.2,
          abortSignal: signal,
        },
      });
    } catch (error) {
      throw classifyGeminiError(error);
    }

    const usage: TokenUsage = {
      inputTokens: response.usageMetadata?.promptTokenCount ?? 0,
      outputTokens:
        (response.usageMetadata?.candidatesTokenCount ?? 0) +
        (response.usageMetadata?.thoughtsTokenCount ?? 0),
    };
    const finish = response.candidates?.[0]?.finishReason;
    const text = response.text;
    if (!text) {
      throw new AiProviderError(
        finish === 'SAFETY' || finish === 'PROHIBITED_CONTENT'
          ? 'REJECTED'
          : 'INVALID_OUTPUT',
        `Empty response (${finish ?? 'unknown'})`,
        usage,
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new AiProviderError(
        'INVALID_OUTPUT',
        `Response was not valid JSON (${finish ?? 'unknown'})`,
        usage,
      );
    }
    // The model's output is untrusted until it passes the schema.
    const result = req.schema.safeParse(parsed);
    if (!result.success) {
      this.logger.warn('Gemini output failed schema validation', {
        issues: result.error.issues
          .slice(0, 5)
          .map((i) => `${i.path.join('.')}: ${i.message}`),
      });
      throw new AiProviderError(
        'INVALID_OUTPUT',
        'Response did not match the schema',
        usage,
      );
    }
    return { data: result.data, usage, provider: this.name, model: this.model };
  }
}

/** Zod → JSON Schema for Gemini's `responseJsonSchema` (drops keywords it doesn't need). */
export function toGeminiSchema(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, {
    target: 'draft-7',
    unrepresentable: 'any',
  }) as Record<string, unknown>;
  delete json.$schema;
  return json;
}

function classifyGeminiError(error: unknown): AiProviderError {
  const e = error as { status?: number; name?: string; message?: string };
  if (e?.name === 'AbortError' || e?.name === 'TimeoutError')
    return new AiProviderError('TRANSIENT', 'Gemini request timed out');
  const status = typeof e?.status === 'number' ? e.status : undefined;
  if (status === 429)
    return new AiProviderError('RATE_LIMITED', 'Gemini rate limit');
  if (status !== undefined && status >= 500)
    return new AiProviderError('TRANSIENT', `Gemini server error ${status}`);
  if (status === undefined)
    return new AiProviderError('TRANSIENT', 'Gemini network error');
  return new AiProviderError(
    'REJECTED',
    `Gemini rejected the request (${status})`,
  );
}
