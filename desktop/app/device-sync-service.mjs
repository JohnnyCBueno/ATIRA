import { readFile, stat, writeFile } from 'node:fs/promises';
import { acceptDevicePairingCode, createDevicePairingOffer, decryptDeviceSnapshot, encryptDeviceSnapshot, makeDesktopSyncSnapshot, MAX_SYNC_BYTES } from './device-sync-protocol.mjs';

/** All operations serialize independently of renderer lifetime. Paths are
 * supplied only by native user dialogs, never by an IPC caller. */
export function createDeviceSyncService({ identity, readSettings, writeSettings, readRepository, chooseExport, chooseImport }) {
  let queue = Promise.resolve();
  const serial = (action) => { const pending = queue.then(action); queue = pending.catch(() => undefined); return pending; };
  const settings = async () => (await readSettings()) ?? { offers: [], peers: [], revokedPairIds: [] };
  return {
    status: () => serial(async () => {
      const current = await settings();
      return { localDeviceId: (await identity()).device.id, peers: current.peers.map(({ id, remoteDeviceId, label }) => ({ id, remoteDeviceId, label })), pendingOffers: current.offers.filter((offer) => offer.expiresAt > Date.now()).length };
    }),
    createOffer: () => serial(async () => {
      const current = await settings();
      const { offer, code } = createDevicePairingOffer((await identity()).device.id);
      // A new code replaces pending invitations, not already paired computers.
      await writeSettings({ ...current, offers: [offer] });
      return { code, expiresAt: new Date(offer.expiresAt).toISOString() };
    }),
    acceptCode: (code) => serial(async () => {
      const current = await settings();
      const peer = acceptDevicePairingCode(code, (await identity()).device.id);
      if (current.revokedPairIds.includes(peer.id) || current.peers.some((item) => item.remoteDeviceId === peer.remoteDeviceId)) throw new Error('This pairing is revoked or this computer is already paired.');
      await writeSettings({ ...current, peers: [...current.peers, peer] });
      return { id: peer.id, remoteDeviceId: peer.remoteDeviceId, label: peer.label };
    }),
    exportFile: (pairId) => serial(async () => {
      const current = await settings(); const peer = current.peers.find((item) => item.id === pairId);
      if (!peer) throw new Error('Choose an active paired computer.');
      const filePath = await chooseExport(); if (!filePath) return null;
      const state = await readRepository(); if (!state) throw new Error('Open the timeline before exporting.');
      const snapshot = makeDesktopSyncSnapshot(state, await identity());
      const encrypted = encryptDeviceSnapshot(peer, snapshot);
      // Persist the send counter before writing. Cancellation/failure may leave
      // a gap, but cannot reuse a sequence after restart or failed disk I/O.
      await writeSettings({ ...current, peers: current.peers.map((item) => item.id === peer.id ? encrypted.nextPeer : item) });
      await writeFile(filePath, encrypted.file, { encoding: 'utf8', mode: 0o600 });
      return { observations: snapshot.observations.length };
    }),
    importFile: () => serial(async () => {
      const filePath = await chooseImport(); if (!filePath) return null;
      const handleSize = await stat(filePath);
      if (!handleSize.isFile() || handleSize.size > MAX_SYNC_BYTES * 1.5) throw new Error('Invalid or oversized sync file.');
      const imported = decryptDeviceSnapshot(await readFile(filePath, 'utf8'), await settings(), (await identity()).device.id);
      await writeSettings(imported.settings);
      // Never return the settings, pairing secret or file path to the renderer.
      return { pairId: imported.pairId, sequence: imported.sequence, snapshot: imported.snapshot };
    }),
    revoke: (pairId) => serial(async () => {
      const current = await settings(); const peer = current.peers.find((item) => item.id === pairId);
      if (!peer && !current.offers.some((item) => item.id === pairId)) throw new Error('Pairing was not found.');
      await writeSettings({ ...current, peers: current.peers.filter((item) => item.id !== pairId), offers: current.offers.filter((item) => item.id !== pairId), revokedPairIds: [...new Set([...current.revokedPairIds, pairId])] });
      return { remoteDeviceId: peer?.remoteDeviceId ?? null };
    }),
  };
}
