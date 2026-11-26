import { activityLevel, weighted } from './activity-score.js';

describe('activity score v1', () => {
  it('weights merged PRs above commits', () => {
    expect(
      weighted({
        commits: 0,
        prsOpened: 0,
        prsMerged: 1,
        prsClosed: 0,
        reviews: 0,
      }),
    ).toBeGreaterThan(
      weighted({
        commits: 2,
        prsOpened: 0,
        prsMerged: 0,
        prsClosed: 0,
        reviews: 0,
      }),
    );
  });

  it('maps to levels 0-4 relative to the busiest day', () => {
    expect(activityLevel(0, 10)).toBe(0);
    expect(activityLevel(0.1, 10)).toBe(1);
    expect(activityLevel(5, 10)).toBe(2);
    expect(activityLevel(10, 10)).toBe(4);
    expect(activityLevel(3, 0)).toBe(0);
  });
});
