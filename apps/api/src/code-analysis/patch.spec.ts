import { annotatePatch, rangeIsPlausible } from './patch.js';

const patch = [
  '@@ -10,3 +10,4 @@ export const client = {',
  ' a',
  '-b',
  '+c',
  '+d',
  ' e',
].join('\n');

describe('annotatePatch', () => {
  it('numbers new-file lines and records hunk ranges', () => {
    const a = annotatePatch(patch, 10_000);
    expect(a.ranges).toEqual([[10, 13]]);
    expect(a.text).toContain('+   11| c');
    expect(a.text).toContain('+   12| d');
    expect(a.truncated).toBe(false);
  });

  it('truncates to the budget and says so', () => {
    const a = annotatePatch(patch, 60);
    expect(a.truncated).toBe(true);
    expect(a.text).toContain('[diff truncated');
  });
});

describe('rangeIsPlausible', () => {
  it('accepts ranges inside a hunk and rejects others', () => {
    expect(rangeIsPlausible(11, 12, [[10, 13]])).toBe(true);
    expect(rangeIsPlausible(200, 210, [[10, 13]])).toBe(false);
    expect(rangeIsPlausible(null, null, [])).toBe(true);
    expect(rangeIsPlausible(5, 2, [[1, 10]])).toBe(false);
  });
});
