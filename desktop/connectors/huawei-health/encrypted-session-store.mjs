import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const PREFIX = 'ATIRA-HUAWEI1:';

export class HuaweiHealthSessionStore {
  #filePath;
  #encryptionKey;

  constructor({ filePath, encryptionKey }) {
    if (!filePath) throw new Error('A HUAWEI Health session file path is required.');
    if (!Buffer.isBuffer(encryptionKey) || encryptionKey.length !== 32) {
      throw new Error('The HUAWEI Health session encryption key must contain 32 bytes.');
    }
    this.#filePath = filePath;
    this.#encryptionKey = encryptionKey;
  }

  async load() {
    try {
      const encoded = await readFile(this.#filePath, 'utf8');
      return decryptSession(encoded.trim(), this.#encryptionKey);
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return null;
      throw error;
    }
  }

  async save(session) {
    await mkdir(path.dirname(this.#filePath), { recursive: true });
    const temporaryPath = `${this.#filePath}.${process.pid}.tmp`;
    await writeFile(temporaryPath, encryptSession(session, this.#encryptionKey), { encoding: 'utf8', mode: 0o600 });
    await rename(temporaryPath, this.#filePath);
  }

  async clear() {
    await rm(this.#filePath, { force: true });
  }
}

export function encryptSession(session, encryptionKey) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey, nonce);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(session), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${Buffer.concat([nonce, tag, ciphertext]).toString('base64')}`;
}

export function decryptSession(encoded, encryptionKey) {
  if (!encoded.startsWith(PREFIX)) throw new Error('HUAWEI Health session is not an ATIRA encrypted record.');
  const payload = Buffer.from(encoded.slice(PREFIX.length), 'base64');
  if (payload.length < 29) throw new Error('Encrypted HUAWEI Health session is incomplete.');
  const nonce = payload.subarray(0, 12);
  const tag = payload.subarray(12, 28);
  const ciphertext = payload.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey, nonce);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8'));
}
