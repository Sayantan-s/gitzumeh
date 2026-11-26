/**
 * Best-effort, multi-layer secret redaction before anything reaches the provider
 * (ai-code-analysis.md §6). It redacts the value, not just the key name. It is not a
 * guarantee that no secret can pass, and must never be described as one.
 */
export interface RedactionResult {
  text: string;
  redactions: number;
  kinds: string[];
}

const PATTERNS: { kind: string; re: RegExp; group?: number }[] = [
  {
    kind: 'private-key',
    re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  },
  { kind: 'aws-access-key', re: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/g },
  {
    kind: 'github-token',
    re: /\b(gh[pousr]_[A-Za-z0-9]{30,255}|github_pat_[A-Za-z0-9_]{40,255})\b/g,
  },
  { kind: 'slack-token', re: /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/g },
  { kind: 'stripe-key', re: /\b(sk|rk)_(live|test)_[A-Za-z0-9]{16,}\b/g },
  { kind: 'google-api-key', re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { kind: 'openai-key', re: /\bsk-(proj-)?[A-Za-z0-9_-]{20,}\b/g },
  { kind: 'anthropic-key', re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g },
  {
    kind: 'jwt',
    re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  },
  {
    kind: 'connection-string',
    re: /\b([a-z][a-z0-9+.-]*:\/\/[^\s:/@'"]+:)([^\s@'"]+)(@)/gi,
    group: 2,
  },
  { kind: 'bearer', re: /(\bBearer\s+)([A-Za-z0-9._~+/-]{16,}=*)/g, group: 2 },
  // key = "value" / key: value for secret-looking names
  {
    kind: 'assignment',
    re: /((?:password|passwd|pwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|client[_-]?secret|auth)[A-Za-z0-9_-]*["']?\s*[:=]\s*["'`]?)([^\s"'`,;]{6,})/gi,
    group: 2,
  },
];

const PLACEHOLDER = (kind: string) => `[REDACTED:${kind}]`;

function shannonEntropy(s: string): number {
  const counts = new Map<string, number>();
  for (const ch of s) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let h = 0;
  for (const c of counts.values()) {
    const p = c / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

/** Long, random-looking quoted literals: likely keys even without a known prefix. */
const HIGH_ENTROPY = /(["'`])([A-Za-z0-9+/=_-]{32,})\1/g;

export function redactSecrets(input: string): RedactionResult {
  let text = input;
  let redactions = 0;
  const kinds = new Set<string>();

  for (const { kind, re, group } of PATTERNS) {
    text = text.replace(re, (...args: unknown[]) => {
      const match = args[0] as string;
      if (match.includes('[REDACTED:')) return match;
      redactions++;
      kinds.add(kind);
      if (group === undefined) return PLACEHOLDER(kind);
      const groups = args.slice(1, -2) as (string | undefined)[];
      // Rebuild the match with only the secret group replaced.
      return groups
        .map((g, i) => (i + 1 === group ? PLACEHOLDER(kind) : (g ?? '')))
        .join('');
    });
  }

  text = text.replace(HIGH_ENTROPY, (match, quote: string, value: string) => {
    if (
      value.includes('REDACTED') ||
      /^[a-z]+$/i.test(value) ||
      /^[0-9]+$/.test(value)
    )
      return match;
    if (shannonEntropy(value) < 4.2) return match;
    redactions++;
    kinds.add('high-entropy');
    return `${quote}${PLACEHOLDER('high-entropy')}${quote}`;
  });

  return { text, redactions, kinds: [...kinds] };
}
