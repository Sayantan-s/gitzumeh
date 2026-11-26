import { redactSecrets } from './secret-redactor.js';

describe('redactSecrets', () => {
  it.each([
    ['aws', 'const key = "AKIAIOSFODNN7EXAMPLE";'],
    ['github', 'token: ghp_aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789'],
    ['stripe', 'STRIPE=sk_live_51HxYzAbCdEfGhIjKlMnOp'],
    ['google', 'key=AIzaSyA1234567890abcdefghijklmnopqrstuv'],
    [
      'jwt',
      'Authorization: eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
    ],
  ])('redacts %s secrets', (_, input) => {
    const r = redactSecrets(input);
    expect(r.redactions).toBeGreaterThan(0);
    expect(r.text).toContain('[REDACTED:');
  });

  it('redacts the value of secret-named assignments but keeps the key', () => {
    const r = redactSecrets('+  DB_PASSWORD = "hunter2-correct-horse"');
    expect(r.text).toContain('DB_PASSWORD');
    expect(r.text).not.toContain('hunter2');
  });

  it('redacts passwords inside connection strings', () => {
    const r = redactSecrets('postgres://admin:s3cr3tP4ss@db.internal:5432/app');
    expect(r.text).toBe(
      'postgres://admin:[REDACTED:connection-string]@db.internal:5432/app',
    );
  });

  it('redacts private key blocks entirely', () => {
    const r = redactSecrets(
      '-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEA\n-----END RSA PRIVATE KEY-----',
    );
    expect(r.text).toBe('[REDACTED:private-key]');
  });

  it('catches high-entropy literals without a known prefix', () => {
    const r = redactSecrets('const k = "q8Zr2vN0xYp4LmW7tS1aKd9FhJ3gB6cE5uR";');
    expect(r.kinds).toContain('high-entropy');
  });

  it('leaves ordinary code alone', () => {
    const code =
      'export function staleTime() { return 5 * 60 * 1000; } // cache for five minutes';
    expect(redactSecrets(code)).toEqual({
      text: code,
      redactions: 0,
      kinds: [],
    });
  });
});
