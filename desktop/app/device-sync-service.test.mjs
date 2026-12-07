import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createDeviceSyncService } from './device-sync-service.mjs';
import { acceptDevicePairingCode, createDevicePairingOffer, encryptDeviceSnapshot } from './device-sync-protocol.mjs';

function fixture(id) { const at = new Date().toISOString(); return { version: 1, device: { id, deviceClass: 'computer', platform: 'windows', label: 'Laptop', createdAt: at, updatedAt: at }, collector: { id: `collector-${id}`, deviceId: id, source: 'desktop', provider: 'atira_windows_companion', label: 'Windows', createdAt: at, updatedAt: at }, observations: [] }; }
function service({ id = 'device-A', exportPath = null, importPath = null, failSave = false } = {}) {
  let settings = null; const data = fixture(id);
  return { api: createDeviceSyncService({ identity: async () => data, readSettings: async () => structuredClone(settings), writeSettings: async (next) => { if (failSave) throw new Error('disk failure'); settings = structuredClone(next); }, readRepository: async () => ({ devices: [data.device], observations: [] }), chooseExport: async () => exportPath, chooseImport: async () => importPath }), settings: () => settings };
}
test('pairing status never exposes secrets and new offers replace older invitations', async () => {
  const s = service(); const first = await s.api.createOffer(); const next = await s.api.createOffer(); assert.notEqual(first.code, next.code); assert.equal(s.settings().offers.length, 1);
  const status = await s.api.status(); assert.ok(!JSON.stringify(status).includes('key')); assert.ok(!JSON.stringify(status).includes(next.code));
});
test('canceled file dialogs do not modify pairing state', async () => {
  const s = service(); const { code } = createDevicePairingOffer('device-B'); const peer = await s.api.acceptCode(code); const before = structuredClone(s.settings());
  assert.equal(await s.api.exportFile(peer.id), null); assert.equal(await s.api.importFile(), null); assert.deepEqual(s.settings(), before);
});
test('exports persist counters and repeated accept cannot create duplicate remote devices', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'atira-sync-test-'));
  try { const s = service({ exportPath: path.join(directory, 'history.atira-sync') }); const { code } = createDevicePairingOffer('device-B'); const peer = await s.api.acceptCode(code);
    assert.deepEqual(await s.api.exportFile(peer.id), { observations: 0 }); assert.equal(s.settings().peers[0].sendSequence, 1); assert.ok((await readFile(path.join(directory, 'history.atira-sync'), 'utf8')).includes('ciphertext'));
    await assert.rejects(s.api.acceptCode(code), /already paired/);
    await s.api.revoke(peer.id); assert.equal(s.settings().peers.length, 0); await assert.rejects(s.api.acceptCode(code), /revoked/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
test('a failed settings write does not report a successful pairing', async () => {
  const s = service({ failSave: true }); await assert.rejects(s.api.createOffer(), /disk failure/); assert.equal(s.settings(), null);
});
test('parallel invitations serialize and never lose the latest pairing state', async () => {
  const s = service(); await Promise.all([s.api.createOffer(), s.api.acceptCode(createDevicePairingOffer('device-B').code)]); assert.equal(s.settings().offers.length, 1); assert.equal(s.settings().peers.length, 1);
});

test('two independent services complete pairing and exchange real encrypted files', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'atira-two-devices-test-'));
  try {
    const fileA = path.join(directory, 'a.atira-sync'); const fileB = path.join(directory, 'b.atira-sync');
    const a = service({ id: 'device-A', exportPath: fileA, importPath: fileB });
    const b = service({ id: 'device-B', exportPath: fileB, importPath: fileA });
    const invitation = await a.api.createOffer(); const peer = await b.api.acceptCode(invitation.code);
    await b.api.exportFile(peer.id); const importedA = await a.api.importFile();
    assert.equal(importedA.snapshot.device.id, 'device-B'); assert.equal(importedA.sequence, 1); assert.ok(!Object.hasOwn(importedA, 'settings'));
    await a.api.exportFile(peer.id); const importedB = await b.api.importFile(); assert.equal(importedB.snapshot.device.id, 'device-A');
    assert.equal((await a.api.status()).peers.length, 1); assert.equal((await b.api.status()).peers.length, 1);
    await a.api.revoke(peer.id); await assert.rejects(a.api.importFile(), /revoked/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
