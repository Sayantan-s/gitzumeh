import { randomBytes } from 'node:crypto';

/** URL-safe slug with a random suffix so names never collide or enumerate. */
export function slugify(name: string): string {
  const base =
    name
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'workspace';
  return `${base}-${randomBytes(4).toString('hex')}`;
}
