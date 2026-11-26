import { z } from 'zod';

const optional = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === '' ? undefined : v));

const csv = z.string().transform((v) =>
  v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);

/**
 * Validated at boot: a missing or malformed required variable stops the process
 * before it serves anything. GitHub and Gemini settings are optional so the API can
 * start without them; the features that need them answer DEPENDENCY_UNAVAILABLE.
 */
export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3002),

  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),
  QUEUE_PREFIX: z
    .string()
    .regex(/^[\w-]{1,32}$/)
    .default('devtrack'),

  BETTER_AUTH_SECRET: z
    .string()
    .min(32, 'BETTER_AUTH_SECRET must be at least 32 characters'),
  BETTER_AUTH_URL: z.string().url(),
  WEB_ORIGIN: csv.pipe(z.array(z.string().url()).min(1)),

  TOKEN_ENCRYPTION_KEYS: z.string().min(1),

  GITHUB_APP_ID: optional,
  GITHUB_APP_SLUG: optional,
  GITHUB_APP_CLIENT_ID: optional,
  GITHUB_APP_CLIENT_SECRET: optional,
  GITHUB_APP_PRIVATE_KEY: optional,
  GITHUB_WEBHOOK_SECRET: optional,
  GITHUB_CONNECT_REDIRECT_URL: z
    .string()
    .url()
    .default('http://localhost:3000/settings/github'),

  GEMINI_API_KEY: optional,
  GEMINI_MODEL: z.string().default('gemini-2.5-flash'),
  GEMINI_INPUT_COST_PER_MTOK: z.coerce.number().nonnegative().default(0.3),
  GEMINI_OUTPUT_COST_PER_MTOK: z.coerce.number().nonnegative().default(2.5),

  AI_MONTHLY_TOKEN_LIMIT: z.coerce.number().int().positive().default(2_000_000),
  THROTTLE_LIMIT: z.coerce.number().int().positive().default(300),

  OBSERVE_APP_KEY: optional,
  OBSERVE_APP_SECRET: optional,
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return result.data;
}
