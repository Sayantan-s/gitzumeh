import { decodeCursor, encodeCursor, toPage } from './pagination.js';

describe('pagination', () => {
  it('round-trips cursors', () => {
    const d = new Date('2026-01-01T00:00:00.000Z');
    expect(decodeCursor(encodeCursor(d, 'abc'))).toEqual({
      value: d.toISOString(),
      id: 'abc',
    });
  });

  it('rejects tampered cursors', () => {
    expect(() => decodeCursor('not-a-cursor')).toThrow();
  });

  it('uses the extra row only to signal another page', () => {
    const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const page = toPage(rows, 2);
    expect(page.items.map((r) => r.id)).toEqual(['a', 'b']);
    expect(page.hasMore).toBe(true);
    expect(toPage(rows, 3).hasMore).toBe(false);
  });
});
