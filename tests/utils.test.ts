import { toCsv } from '../src/utils/csv';
import { decrypt, encrypt } from '../src/utils/encryption';

describe('CSV export', () => {
  it('should escape quotes and keep every column', () => {
    expect(toCsv([{ a: 'say "hi", ok' }, { b: { c: 1 } }])).toBe('"a","b"\n"say ""hi"", ok",""\n"","{""c"":1}"');
  });

  it('should stop formulas from running, but keep negative numbers', () => {
    expect(toCsv([{ a: '=1+1', b: -5 }])).toBe('"a","b"\n"\'=1+1","-5"');
  });
});

describe('Document encryption', () => {
  const data = Buffer.from('passport');

  it('should give the file back with the right key', () => {
    const stored = encrypt(data, 'key');
    expect(stored.includes(data)).toBe(false);
    expect(decrypt(stored, 'key').toString()).toBe('passport');
  });

  it('should fail with a wrong key or a changed file', () => {
    const stored = encrypt(data, 'key');
    expect(() => decrypt(stored, 'other')).toThrow();
    stored[stored.length - 1] ^= 1;
    expect(() => decrypt(stored, 'key')).toThrow();
  });
});
