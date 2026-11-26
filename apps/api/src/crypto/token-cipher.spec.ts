import { randomBytes } from 'node:crypto';
import { TokenCipher } from './token-cipher.js';

const key = () => randomBytes(32).toString('base64');

describe('TokenCipher', () => {
  it('round-trips and never stores the plaintext', () => {
    const cipher = new TokenCipher(`v1:${key()}`);
    const { ciphertext, keyVersion } = cipher.encrypt('ghu_secret_token');
    expect(Buffer.from(ciphertext).toString('utf8')).not.toContain(
      'ghu_secret_token',
    );
    expect(cipher.decrypt(ciphertext, keyVersion)).toBe('ghu_secret_token');
  });

  it('encrypts with the newest key and still decrypts with older ones', () => {
    const v1 = key();
    const old = new TokenCipher(`v1:${v1}`).encrypt('legacy');
    const rotated = new TokenCipher(`v2:${key()},v1:${v1}`);
    expect(rotated.encrypt('x').keyVersion).toBe('v2');
    expect(rotated.decrypt(old.ciphertext, 'v1')).toBe('legacy');
    expect(rotated.needsRotation('v1')).toBe(true);
  });

  it('rejects tampered ciphertext', () => {
    const cipher = new TokenCipher(`v1:${key()}`);
    const { ciphertext } = cipher.encrypt('value');
    ciphertext[ciphertext.length - 1] ^= 0xff;
    expect(() => cipher.decrypt(ciphertext, 'v1')).toThrow();
  });

  it('rejects keys that are not 32 bytes', () => {
    expect(() => new TokenCipher('v1:c2hvcnQ=')).toThrow(/32 bytes/);
  });
});
