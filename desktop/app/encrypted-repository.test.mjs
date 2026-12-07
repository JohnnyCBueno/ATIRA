import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createEncryptedRepositoryStore, readEncryptedRepositoryState, writeEncryptedRepositoryState } from './encrypted-repository.mjs';

test('writes atomically and retains the previous valid state as a backup', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'atira-repository-'));
  const repositoryPath = path.join(directory, 'repository.atira');
  const backupPath = path.join(directory, 'repository.backup.atira');
  const key = randomBytes(32);
  try {
    await writeEncryptedRepositoryState({ repositoryPath, backupPath, key, state: { revision: 1 } });
    await writeEncryptedRepositoryState({ repositoryPath, backupPath, key, state: { revision: 2 } });
    assert.deepEqual(await readEncryptedRepositoryState({ repositoryPath, backupPath, key }), { state: { revision: 2 }, source: 'primary' });

    await writeFile(repositoryPath, (await readFile(repositoryPath, 'utf8')).slice(0, 40), 'utf8');
    assert.deepEqual(await readEncryptedRepositoryState({ repositoryPath, backupPath, key }), { state: { revision: 1 }, source: 'backup' });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('does not overwrite a good backup when the primary is unreadable', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'atira-repository-'));
  const repositoryPath = path.join(directory, 'repository.atira');
  const backupPath = path.join(directory, 'repository.backup.atira');
  const key = randomBytes(32);
  try {
    await writeEncryptedRepositoryState({ repositoryPath, backupPath, key, state: { revision: 1 } });
    await writeEncryptedRepositoryState({ repositoryPath, backupPath, key, state: { revision: 2 } });
    await writeFile(repositoryPath, 'damaged', 'utf8');
    await writeEncryptedRepositoryState({ repositoryPath, backupPath, key, state: { revision: 3 } });
    assert.deepEqual(await readEncryptedRepositoryState({ repositoryPath, backupPath, key }), { state: { revision: 3 }, source: 'primary' });
    await writeFile(repositoryPath, 'damaged-again', 'utf8');
    assert.deepEqual(await readEncryptedRepositoryState({ repositoryPath, backupPath, key }), { state: { revision: 1 }, source: 'backup' });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('a completed deletion cannot be undone by recovery from backup', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'atira-deletion-test-'));
  const repositoryPath = path.join(directory, 'repository.atira');
  const backupPath = path.join(directory, 'repository.backup.atira');
  const key = randomBytes(32);
  try {
    await writeEncryptedRepositoryState({ repositoryPath, backupPath, key, state: { observations: [{ id: 'private' }], days: [{ id: 'day' }] } });
    await writeEncryptedRepositoryState({ repositoryPath, backupPath, key, state: { observations: [], days: [] } });
    await writeFile(repositoryPath, 'damaged', 'utf8');
    assert.deepEqual((await readEncryptedRepositoryState({ repositoryPath, backupPath, key })).state, { observations: [], days: [] });
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('revoked peer keys and sync consent cannot be resurrected from backup', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'atira-consent-test-'));
  const repositoryPath = path.join(directory, 'repository.atira'); const backupPath = path.join(directory, 'repository.backup.atira'); const key = randomBytes(32);
  try {
    await writeEncryptedRepositoryState({ repositoryPath, backupPath, key, state: { peers: [{ id: 'peer', key: 'private' }], offers: [], revokedPairIds: [] } });
    await writeEncryptedRepositoryState({ repositoryPath, backupPath, key, state: { peers: [], offers: [], revokedPairIds: ['peer'] }, mirrorBackup: true });
    await writeFile(repositoryPath, 'damaged', 'utf8'); const result = await readEncryptedRepositoryState({ repositoryPath, backupPath, key }); assert.deepEqual(result.state.peers, []); assert.deepEqual(result.state.revokedPairIds, ['peer']);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('backup preserves latest sequence and local deletion tombstones', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'atira-sync-cursor-test-'));
  const repositoryPath = path.join(directory, 'repository.atira'); const backupPath = path.join(directory, 'repository.backup.atira'); const key = randomBytes(32);
  try {
    await writeEncryptedRepositoryState({ repositoryPath, backupPath, key, state: { deviceSyncCursors: { pair: { sequence: 1 } } } });
    await writeEncryptedRepositoryState({ repositoryPath, backupPath, key, state: { deviceSyncCursors: { pair: { sequence: 2 } }, deviceSyncDeletedObservationIds: ['deleted'] } });
    await writeFile(repositoryPath, 'damaged', 'utf8'); const result = await readEncryptedRepositoryState({ repositoryPath, backupPath, key }); assert.equal(result.state.deviceSyncCursors.pair.sequence, 2); assert.deepEqual(result.state.deviceSyncDeletedObservationIds, ['deleted']);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('repository store coalesces cold reads, caches writes, and invalidates cache on failed writes', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'atira-repo-store-'));
  const repositoryPath = path.join(directory, 'repository.atira');
  const backupPath = path.join(directory, 'repository.backup.atira');
  const key = randomBytes(32);
  let diskReads = 0;
  let shouldFailWrite = false;
  try {
    await writeEncryptedRepositoryState({ repositoryPath, backupPath, key, state: { revision: 1, items: ['a'] } });
    const store = createEncryptedRepositoryStore({
      repositoryPath,
      backupPath,
      getKey: async () => key,
      readState: async (args) => {
        diskReads += 1;
        return readEncryptedRepositoryState(args);
      },
      writeState: async (args) => {
        if (shouldFailWrite) throw new Error('Simulated disk full');
        return writeEncryptedRepositoryState(args);
      },
    });

    // Parallel cold reads only decrypt disk once, and subsequent reads stay cached.
    const cold = await Promise.all([store.read(), store.read(), store.read()]);
    assert.equal(diskReads, 1);
    assert.deepEqual(cold[0], { revision: 1, items: ['a'] });
    // Returned snapshots are isolated clones.
    cold[0].items.push('mutated');
    assert.deepEqual(await store.read(), { revision: 1, items: ['a'] });
    assert.equal(diskReads, 1);

    // Successful writes update the cache without another disk read.
    await store.write({ revision: 2, items: ['a', 'b'] });
    assert.deepEqual(await store.read(), { revision: 2, items: ['a', 'b'] });
    assert.equal(diskReads, 1);

    // Failed writes invalidate the cache so the next read re-verifies disk.
    shouldFailWrite = true;
    await assert.rejects(() => store.write({ revision: 3, items: ['unpersisted'] }), /Simulated disk full/);
    shouldFailWrite = false;
    assert.deepEqual(await store.read(), { revision: 2, items: ['a', 'b'] });
    assert.equal(diskReads, 2);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
