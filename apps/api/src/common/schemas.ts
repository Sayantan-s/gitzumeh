import { z } from 'zod';

/** IANA zone names, aliases included (`Asia/Kolkata` and `Asia/Calcutta` both pass). */
export function isValidTimezone(tz: string): boolean {
  if (!/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(tz) && tz !== 'UTC')
    return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const timezoneSchema = z
  .string()
  .max(64)
  .refine(isValidTimezone, { message: 'Invalid IANA timezone' });

export const dateSchema = z.iso.date();
export const idSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[\w-]+$/, 'Invalid id');
export const queryBool = z.stringbool();

/** `YYYY-MM-DD` to a UTC midnight Date for @db.Date columns. */
export const toDbDate = (value: string | null | undefined) =>
  value === undefined
    ? undefined
    : value === null
      ? null
      : new Date(`${value}T00:00:00.000Z`);

export const fromDbDate = (value: Date | null | undefined) =>
  value ? value.toISOString().slice(0, 10) : null;
