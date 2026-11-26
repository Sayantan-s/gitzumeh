import { isValidTimezone, toDbDate, fromDbDate } from './schemas.js';

describe('isValidTimezone', () => {
  it.each([
    'UTC',
    'Asia/Kolkata',
    'Asia/Calcutta',
    'America/Argentina/Buenos_Aires',
    'Etc/GMT+5',
  ])('accepts %s', (tz) => {
    expect(isValidTimezone(tz)).toBe(true);
  });
  it.each(['Mars/Base', '', "UTC'; DROP TABLE x;--", '+05:30'])(
    'rejects %s',
    (tz) => {
      expect(isValidTimezone(tz)).toBe(false);
    },
  );
});

describe('db dates', () => {
  it('round-trips YYYY-MM-DD', () => {
    expect(fromDbDate(toDbDate('2026-01-31'))).toBe('2026-01-31');
    expect(toDbDate(null)).toBeNull();
  });
});
