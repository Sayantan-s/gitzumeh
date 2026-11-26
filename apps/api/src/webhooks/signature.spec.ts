import { createHmac } from 'node:crypto';
import { verifyGitHubSignature } from './signature.js';

const sign = (secret: string, body: string) =>
  `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

describe('verifyGitHubSignature', () => {
  const body = Buffer.from('{"action":"opened"}');

  it('accepts a valid signature', () => {
    expect(
      verifyGitHubSignature('s3cret', body, sign('s3cret', body.toString())),
    ).toBe(true);
  });

  it('rejects a signature made with another secret', () => {
    expect(
      verifyGitHubSignature('s3cret', body, sign('other', body.toString())),
    ).toBe(false);
  });

  it('rejects a body that changed after signing', () => {
    expect(
      verifyGitHubSignature(
        's3cret',
        Buffer.from('{"action":"closed"}'),
        sign('s3cret', body.toString()),
      ),
    ).toBe(false);
  });

  it.each([undefined, '', 'sha1=abc', 'sha256=short'])(
    'rejects malformed header %s',
    (h) => {
      expect(verifyGitHubSignature('s3cret', body, h)).toBe(false);
    },
  );
});
