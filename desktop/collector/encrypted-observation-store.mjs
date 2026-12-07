import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { open, readFile, rename, rm } from 'node:fs/promises';

const prefix = 'ATIRA1:';

export function parseEncryptionKey(value) {
  if (!value) return null;
  const key = Buffer.from(value, 'hex');
  if (key.length !== 32) throw new Error('ATIRA collector encryption key must contain 32 bytes.');
  return key;
}

export function encryptObservationLine(observation, key) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(observation), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${prefix}${Buffer.concat([nonce, tag, ciphertext]).toString('base64')}`;
}

export function decryptObservationLine(line, key) {
  if (!line.startsWith(prefix)) throw new Error('Observation record is not an ATIRA encrypted record.');
  const payload = Buffer.from(line.slice(prefix.length), 'base64');
  if (payload.length < 29) throw new Error('Encrypted observation record is incomplete.');
  const nonce = payload.subarray(0, 12);
  const tag = payload.subarray(12, 28);
  const ciphertext = payload.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', key, nonce);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8'));
}

export async function appendEncryptedObservation(filePath, observation, key) {
  const handle = await open(filePath, 'a', 0o600);
  try {
    await handle.writeFile(`${encryptObservationLine(observation, key)}\n`, 'utf8');
    await handle.sync();
  } finally { await handle.close(); }
}

export async function loadEncryptedObservations(filePath, key, onDamagedRecord = () => {}) {
  const contents = await readFile(filePath, 'utf8');
  const observations = [];
  for (const line of contents.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { observations.push(decryptObservationLine(line, key)); } catch { onDamagedRecord(); }
  }
  return observations;
}

export async function rewriteEncryptedObservations(filePath, observations, key) {
  const body = observations.map((observation) => encryptObservationLine(observation, key)).join('\n');
  await atomicWriteObservationStore(filePath, body ? `${body}\n` : '');
}

export async function atomicWriteObservationStore(filePath, body) {
  const temporaryPath = `${filePath}.${randomBytes(8).toString('hex')}.tmp`;
  let handle;
  try {
    handle = await open(temporaryPath, 'wx', 0o600);
    await handle.writeFile(body, 'utf8');
    await handle.sync();
    await handle.close();
    handle = null;
    await rename(temporaryPath, filePath);
  } finally {
    if (handle) await handle.close();
    await rm(temporaryPath, { force: true });
  }
}
