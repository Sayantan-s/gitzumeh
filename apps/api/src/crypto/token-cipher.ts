import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * AES-256-GCM for credentials at rest, with a versioned keyring so keys can rotate.
 * Layout: [12-byte IV][16-byte auth tag][ciphertext]; the key version is stored
 * beside the ciphertext. The keyring is the seam where KMS envelope encryption
 * replaces local keys in production.
 */
export class TokenCipher {
  private readonly keys: Map<string, Buffer>;
  readonly currentVersion: string;

  constructor(keyring: string) {
    const entries = keyring
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((entry) => {
        const idx = entry.indexOf(':');
        if (idx <= 0)
          throw new Error(
            'TOKEN_ENCRYPTION_KEYS entries must look like "<version>:<base64 key>"',
          );
        const version = entry.slice(0, idx);
        const key = Buffer.from(entry.slice(idx + 1), 'base64');
        if (key.length !== 32)
          throw new Error(`Encryption key ${version} must decode to 32 bytes`);
        return [version, key] as const;
      });
    if (entries.length === 0) throw new Error('TOKEN_ENCRYPTION_KEYS is empty');
    this.keys = new Map(entries);
    this.currentVersion = entries[0][0];
  }

  encrypt(plaintext: string): {
    ciphertext: Uint8Array<ArrayBuffer>;
    keyVersion: string;
  } {
    const key = this.keys.get(this.currentVersion)!;
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const body = Buffer.concat([
      cipher.update(plaintext, 'utf8'),
      cipher.final(),
    ]);
    const out = Buffer.concat([iv, cipher.getAuthTag(), body]);
    return { ciphertext: new Uint8Array(out), keyVersion: this.currentVersion };
  }

  decrypt(ciphertext: Uint8Array, keyVersion: string): string {
    const key = this.keys.get(keyVersion);
    if (!key) throw new Error(`Unknown encryption key version ${keyVersion}`);
    const buf = Buffer.from(ciphertext);
    const decipher = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
    decipher.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([
      decipher.update(buf.subarray(28)),
      decipher.final(),
    ]).toString('utf8');
  }

  needsRotation(keyVersion: string | null | undefined) {
    return keyVersion !== this.currentVersion;
  }
}
