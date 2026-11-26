import { addDays, daysBetween, eachDay, localDate } from './dates.js';

describe('dates', () => {
  it('formats the local calendar date in a zone', () => {
    const instant = new Date('2026-01-01T20:00:00Z');
    expect(localDate(instant, 'UTC')).toBe('2026-01-01');
    expect(localDate(instant, 'Asia/Kolkata')).toBe('2026-01-02');
    expect(localDate(instant, 'America/Los_Angeles')).toBe('2026-01-01');
  });

  it('adds days across month and leap boundaries', () => {
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(daysBetween('2026-01-01', '2026-12-31')).toBe(364);
    expect(eachDay('2026-03-07', '2026-03-09')).toEqual([
      '2026-03-07',
      '2026-03-08',
      '2026-03-09',
    ]);
  });
});
