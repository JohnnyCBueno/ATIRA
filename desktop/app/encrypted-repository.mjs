import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';

export async function readEncryptedRepositoryState({ repositoryPath, backupPath, key }) {
  let primaryError = null;
  for (const [source, candidatePath] of [['primary', repositoryPath], ['backup', backupPath]]) {
    try {
      const encoded = await readFile(candidatePath, 'utf8');
      return { state: decryptState(encoded, key), source };
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') continue;
      if (source === 'primary') {
        primaryError = error;
        continue;
      }
      throw new AggregateError([primaryError, error].filter(Boolean), 'Neither the primary nor backup ATIRA repository could be authenticated.');
    }
  }
  if (primaryError) throw primaryError;
  return null;
}

export async function writeEncryptedRepositoryState({ repositoryPath, backupPath, key, state, mirrorBackup = false }) {
  await mkdir(path.dirname(repositoryPath), { recursive: true });
  const suffix = `${process.pid}-${randomBytes(8).toString('hex')}`;
  const primaryTempPath = `${repositoryPath}.${suffix}.tmp`;
  const backupTempPath = `${backupPath}.${suffix}.tmp`;
  try {
    const encoded = encryptState(state, key);
    await durableWrite(primaryTempPath, encoded);

    let current = null;
    try {
      const candidate = await readFile(repositoryPath, 'utf8');
      const previous = decryptState(candidate, key);
      const removesHistory = ['observations', 'days', 'patternRecords', 'peers', 'offers'].some((field) => {
        if (!Array.isArray(previous[field]) || !Array.isArray(state[field])) return false;
        const retainedIds = new Set(state[field].map((item) => item.id));
        return previous[field].some((item) => !retainedIds.has(item.id));
      });
      // A recovery copy must never resurrect history after a completed deletion.
      const changesSyncConsent = ['deviceSyncCursors', 'deviceSyncSuppressedIds', 'deviceSyncDeletedObservationIds', 'placeLabels', 'discoveryFeedback', 'iosFocusConfig'].some((field) => JSON.stringify(previous[field]) !== JSON.stringify(state[field]));
      current = mirrorBackup || removesHistory || changesSyncConsent ? encoded : candidate;
    } catch {
      // A missing or unreadable primary must never replace a last-known-good backup.
    }
    if (mirrorBackup && current == null) current = encoded;
    if (current != null) {
      await durableWrite(backupTempPath, current);
      await rename(backupTempPath, backupPath);
    }

    await rename(primaryTempPath, repositoryPath);
  } finally {
    await Promise.all([
      rm(primaryTempPath, { force: true }),
      rm(backupTempPath, { force: true }),
    ]);
  }
}

function encryptState(state, key) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(state), 'utf8'), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString('base64');
}

function decryptState(encoded, key) {
  const payload = Buffer.from(encoded, 'base64');
  if (payload.length < 29) throw new Error('Encrypted ATIRA repository is incomplete.');
  const nonce = payload.subarray(0, 12);
  const tag = payload.subarray(12, 28);
  const ciphertext = payload.subarray(28);
  const decipher = createDecipheriv('aes-256-gcm', key, nonce);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  return JSON.parse(decrypted);
}

async function durableWrite(filePath, contents) {
  const handle = await open(filePath, 'wx', 0o600);
  try {
    await handle.writeFile(contents, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
}

export function createEncryptedRepositoryStore({
  repositoryPath,
  backupPath,
  getKey,
  ensureEncryptionAvailable = () => {},
  readState = readEncryptedRepositoryState,
  writeState = writeEncryptedRepositoryState,
}) {
  let cachedState;
  let writeQueue = Promise.resolve();
  let pendingRead = null;
  let generation = 0;

  const write = (state) => {
    const snapshot = structuredClone(state);
    generation += 1;
    const pending = writeQueue.then(async () => {
      try {
        ensureEncryptionAvailable();
        const key = await getKey();
        await writeState({ repositoryPath, backupPath, key, state: snapshot });
        cachedState = snapshot;
      } catch (error) {
        cachedState = undefined;
        throw error;
      }
    });
    writeQueue = pending.catch(() => undefined);
    return pending;
  };

  const read = async () => {
    await writeQueue;
    if (cachedState !== undefined) return cachedState === null ? null : structuredClone(cachedState);
    if (!pendingRead) {
      const readGeneration = generation;
      pendingRead = (async () => {
        const key = await getKey();
        const result = await readState({ repositoryPath, backupPath, key });
        if (!result) {
          if (generation === readGeneration) cachedState = null;
          return null;
        }
        if (result.source === 'backup') {
          await write(result.state);
          return result.state;
        }
        if (generation === readGeneration) cachedState = structuredClone(result.state);
        return result.state;
      })().finally(() => { pendingRead = null; });
    }
    const state = await pendingRead;
    if (cachedState !== undefined) return cachedState === null ? null : structuredClone(cachedState);
    return state === null ? null : structuredClone(state);
  };

  return { read, write, flush: () => writeQueue };
}
