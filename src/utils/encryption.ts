import crypto from 'crypto';

/** AES-256-GCM. The output is: 12-byte nonce, 16-byte tag, then the data. */
const keyFrom = (secret: string) => crypto.scryptSync(secret, 'raksha-documents', 32);

export function encrypt(data: Buffer, secret: string): Buffer {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyFrom(secret), nonce);
  const body = Buffer.concat([cipher.update(data), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), body]);
}

export function decrypt(data: Buffer, secret: string): Buffer {
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyFrom(secret), data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]);
}
