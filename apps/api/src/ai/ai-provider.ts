import type { z } from 'zod';

/** A block of untrusted data (code, PR text) passed to the model inside clear delimiters. */
export interface UntrustedSection {
  label: string;
  content: string;
}

export interface StructuredRequest<T> {
  /** Trusted instructions only. Never repository content. */
  system: string;
  /** What to do with the sections, also trusted. */
  task: string;
  sections: UntrustedSection[];
  schema: z.ZodType<T>;
  maxOutputTokens: number;
  temperature?: number;
  signal?: AbortSignal;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface StructuredResult<T> {
  data: T;
  usage: TokenUsage;
  provider: string;
  model: string;
}

export type AiFailureKind =
  | 'NOT_CONFIGURED'
  | 'RATE_LIMITED'
  | 'TRANSIENT'
  | 'REJECTED'
  | 'INVALID_OUTPUT';

export class AiProviderError extends Error {
  constructor(
    readonly kind: AiFailureKind,
    message: string,
    readonly usage?: TokenUsage,
  ) {
    super(message);
    this.name = 'AiProviderError';
  }

  get retryable() {
    return this.kind === 'RATE_LIMITED' || this.kind === 'TRANSIENT';
  }
}

/**
 * The provider abstraction (ai-development-guidelines.md §10). Domain modules depend
 * on this interface, never on an SDK. The model gets no tools and no credentials.
 */
export interface AiProvider {
  readonly name: string;
  readonly model: string;
  readonly configured: boolean;
  generateStructured<T>(
    request: StructuredRequest<T>,
  ): Promise<StructuredResult<T>>;
  estimateCostUsd(usage: TokenUsage): number;
}

export const AI_PROVIDER = Symbol('AI_PROVIDER');

/** Wraps untrusted content so the model can tell data from instructions. */
export function renderSections(sections: UntrustedSection[]): string {
  return sections
    .map((s) => {
      // A section can't close its own delimiter early.
      const safe = s.content.replaceAll('<<<END_UNTRUSTED', '<<<END-UNTRUSTED');
      return `<<<BEGIN_UNTRUSTED ${s.label}>>>\n${safe}\n<<<END_UNTRUSTED ${s.label}>>>`;
    })
    .join('\n\n');
}
