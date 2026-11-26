/** Prisma's known request error codes, read without importing the runtime class. */
export function prismaErrorCode(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^P\d{4}$/.test(code) ? code : undefined;
}

export const isUniqueViolation = (error: unknown) =>
  prismaErrorCode(error) === 'P2002';
export const isNotFound = (error: unknown) =>
  prismaErrorCode(error) === 'P2025';
