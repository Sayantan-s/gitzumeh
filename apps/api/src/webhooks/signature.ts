import { createHmac, timingSafeEqual } from 'node:crypto';

/** Verifies GitHub's `X-Hub-Signature-256` over the exact raw request bytes, in constant time. */
export function verifyGitHubSignature(
  secret: string,
  rawBody: Buffer,
  signatureHeader: string | undefined,
): boolean {
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false;
  const expected = Buffer.from(
    `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`,
    'utf8',
  );
  const received = Buffer.from(signatureHeader, 'utf8');
  return (
    expected.length === received.length && timingSafeEqual(expected, received)
  );
}
