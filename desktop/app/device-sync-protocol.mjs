import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, randomUUID } from 'node:crypto';

export const MAX_SYNC_BYTES = 16 * 1024 * 1024;
const allowedPayload = new Set(['application', 'browser', 'domain', 'activityState', 'durationSeconds', 'sampleCount', 'sampleContinuity', 'interactiveSeconds', 'passiveSeconds', 'idleSeconds', 'temporalPrecision']);
const identifier = (value) => typeof value === 'string' && value.length > 0 && value.length <= 160 && /^[a-zA-Z0-9:_-]+$/.test(value);
const timestamp = (value) => typeof value === 'string' && Number.isFinite(Date.parse(value));
const uuid = (value) => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
const secret = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value) && Buffer.from(value, 'base64url').length === 32;

export function createDevicePairingOffer(localDeviceId, now = Date.now()) {
  if (!identifier(localDeviceId)) throw new Error('Invalid local device identity.');
  const offer = { id: randomUUID(), localDeviceId, key: randomBytes(32).toString('base64url'), expiresAt: now + 15 * 60000 };
  return { offer, code: `ATIRA1.${offer.id}.${localDeviceId}.${offer.expiresAt}.${offer.key}` };
}

export function acceptDevicePairingCode(code, localDeviceId, now = Date.now()) {
  if (typeof code !== 'string' || code.length > 400) throw new Error('Invalid pairing code.');
  const [version, id, remoteDeviceId, expires, key, extra] = code.trim().split('.');
  const expiresAt = Number(expires);
  if (version !== 'ATIRA1' || extra !== undefined || !uuid(id) || !identifier(remoteDeviceId) || !secret(key) || !Number.isFinite(expiresAt) || expiresAt <= now || expiresAt > now + 20 * 60000) throw new Error('Pairing code is invalid or expired.');
  if (remoteDeviceId === localDeviceId) throw new Error('Cannot pair a device with itself.');
  return { id, localDeviceId, remoteDeviceId, key, sendSequence: 0, label: 'Paired Windows computer' };
}

/** Export only this computer's approved Windows evidence; never a relay for
 * another device, a provider token, Screen Time, health, location or content. */
export function makeDesktopSyncSnapshot(state, identity) {
  const context = (state.devices ?? []).find((item) => item.id === identity.device.id) ?? identity.device;
  const device = { id: identity.device.id, deviceClass: 'computer', platform: 'windows', label: context.label, createdAt: identity.device.createdAt, updatedAt: context.updatedAt, ...(context.role ? { role: context.role } : {}) };
  const observations = (state.observations ?? []).filter((item) => item.deviceId === device.id && item.source === 'desktop' && ['desktop_foreground', 'browser_foreground'].includes(item.kind) && item.payload?.mocked !== true && item.payload?.dataResidency !== 'report_extension_only').map((item) => ({
    id: item.id, deviceId: device.id, collectorId: identity.collector.id, source: item.source, kind: item.kind,
    startedAt: item.startedAt, endedAt: item.endedAt, capturedAt: item.capturedAt, quality: item.quality,
    payload: Object.fromEntries(Object.entries(item.payload).filter(([key]) => allowedPayload.has(key))),
  }));
  const { id, deviceId, source, provider, label, createdAt, updatedAt } = identity.collector;
  const snapshot = { version: 1, device, collector: { id, deviceId, source, provider, label, createdAt, updatedAt }, observations };
  validateDesktopSyncSnapshot(snapshot);
  return snapshot;
}

export function validateDesktopSyncSnapshot(value) {
  if (!value || value.version !== 1 || !value.device || !value.collector || !Array.isArray(value.observations) || value.observations.length > 100000) throw new Error('Unsupported device snapshot.');
  const { device, collector } = value;
  assertKeys(value, ['version', 'device', 'collector', 'observations']);
  assertKeys(device, ['id', 'deviceClass', 'platform', 'label', 'createdAt', 'updatedAt', 'role']);
  assertKeys(collector, ['id', 'deviceId', 'source', 'provider', 'label', 'createdAt', 'updatedAt']);
  if (!identifier(device.id) || device.deviceClass !== 'computer' || device.platform !== 'windows' || typeof device.label !== 'string' || device.label.length > 100 || !timestamp(device.createdAt) || !timestamp(device.updatedAt)
    || device.role !== undefined && !['unknown', 'work', 'personal', 'mixed'].includes(device.role)) throw new Error('Invalid device context.');
  if (!identifier(collector.id) || collector.deviceId !== device.id || collector.source !== 'desktop' || collector.provider !== 'atira_windows_companion' || typeof collector.label !== 'string' || collector.label.length > 100 || !timestamp(collector.createdAt) || !timestamp(collector.updatedAt)) throw new Error('Invalid collector provenance.');
  const ids = new Set();
  for (const item of value.observations) {
    assertKeys(item, ['id', 'deviceId', 'collectorId', 'source', 'kind', 'startedAt', 'endedAt', 'capturedAt', 'quality', 'payload']);
    if (!identifier(item.id) || ids.has(item.id) || item.deviceId !== device.id || item.collectorId !== collector.id || item.source !== 'desktop' || !['desktop_foreground', 'browser_foreground'].includes(item.kind)
      || !timestamp(item.startedAt) || !timestamp(item.endedAt) || !timestamp(item.capturedAt) || Date.parse(item.endedAt) <= Date.parse(item.startedAt)
      || !Number.isFinite(item.quality) || item.quality < 0 || item.quality > 1 || !item.payload || typeof item.payload !== 'object' || Array.isArray(item.payload)) throw new Error('Invalid synchronized observation.');
    ids.add(item.id);
    for (const [key, entry] of Object.entries(item.payload)) if (!allowedPayload.has(key) || !['string', 'number', 'boolean'].includes(typeof entry) && entry !== null || typeof entry === 'number' && !Number.isFinite(entry) || typeof entry === 'string' && entry.length > 250) throw new Error('Unsupported observation payload.');
    if (item.payload.domain !== undefined && (typeof item.payload.domain !== 'string' || !/^(?:[a-z0-9](?:[a-z0-9-]{0,62})\.)+[a-z]{2,63}$/.test(item.payload.domain))) throw new Error('Only domain names, never URLs, may synchronize.');
    if (item.payload.sampleContinuity !== undefined && item.payload.sampleContinuity !== 'verified') throw new Error('Unsupported sampling continuity metadata.');
  }
  if (Buffer.byteLength(JSON.stringify(value)) > MAX_SYNC_BYTES) throw new Error('This device history exceeds the alpha transfer limit; nothing was exported.');
}

export function encryptDeviceSnapshot(peer, snapshot, now = Date.now()) {
  validateDesktopSyncSnapshot(snapshot);
  if (snapshot.device.id !== peer.localDeviceId || !secret(peer.key)) throw new Error('Snapshot is not owned by the sending device.');
  const sequence = (peer.sendSequence ?? 0) + 1;
  if (!Number.isSafeInteger(sequence) || sequence <= 0) throw new Error('Invalid sync sequence.');
  const body = { snapshot, sequence, recipientDeviceId: peer.remoteDeviceId, createdAt: now };
  const nonce = randomBytes(12); const header = { protocol: 'atira-desktop-sync', version: 1, pairId: peer.id };
  const cipher = createCipheriv('aes-256-gcm', deriveKey(peer.key, peer.id), nonce);
  cipher.setAAD(Buffer.from(JSON.stringify(header)));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(body)), cipher.final()]);
  return { file: JSON.stringify({ ...header, nonce: nonce.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') }), nextPeer: { ...peer, sendSequence: sequence } };
}

export function decryptDeviceSnapshot(file, settings, localDeviceId, now = Date.now()) {
  if (typeof file !== 'string' || Buffer.byteLength(file) > MAX_SYNC_BYTES * 1.5) throw new Error('Sync file exceeds the alpha size limit.');
  const envelope = JSON.parse(file);
  if (envelope.protocol !== 'atira-desktop-sync' || envelope.version !== 1 || !uuid(envelope.pairId) || (settings.revokedPairIds ?? []).includes(envelope.pairId)) throw new Error('Unsupported or revoked pairing.');
  const peer = (settings.peers ?? []).find((item) => item.id === envelope.pairId);
  const offer = !peer && (settings.offers ?? []).find((item) => item.id === envelope.pairId && item.expiresAt > now);
  const entry = peer ?? offer;
  if (!entry || entry.localDeviceId !== localDeviceId) throw new Error('This file is not from a paired device or the pairing offer expired.');
  const nonce = decode(envelope.nonce, 12); const tag = decode(envelope.tag, 16); const ciphertext = decode(envelope.ciphertext);
  const decipher = createDecipheriv('aes-256-gcm', deriveKey(entry.key, entry.id), nonce);
  decipher.setAAD(Buffer.from(JSON.stringify({ protocol: envelope.protocol, version: envelope.version, pairId: envelope.pairId })));
  decipher.setAuthTag(tag);
  let body;
  try { body = JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')); }
  catch { throw new Error('Sync file could not be authenticated.'); }
  validateDesktopSyncSnapshot(body.snapshot);
  if (body.recipientDeviceId !== localDeviceId || body.snapshot.device.id === localDeviceId || peer && body.snapshot.device.id !== peer.remoteDeviceId || !Number.isSafeInteger(body.sequence) || body.sequence <= 0 || !Number.isFinite(body.createdAt) || body.createdAt > now + 5 * 60000) throw new Error('Invalid sync recipient, origin or sequence.');
  if (offer && (settings.peers ?? []).some((item) => item.remoteDeviceId === body.snapshot.device.id)) throw new Error('This computer is already paired.');
  const acceptedPeer = { ...entry, remoteDeviceId: body.snapshot.device.id, label: body.snapshot.device.label, sendSequence: peer?.sendSequence ?? 0 };
  delete acceptedPeer.expiresAt;
  return { pairId: entry.id, sequence: body.sequence, snapshot: body.snapshot,
    settings: { ...settings, offers: (settings.offers ?? []).filter((item) => item.id !== entry.id), peers: [...(settings.peers ?? []).filter((item) => item.id !== entry.id), acceptedPeer] } };
}
function deriveKey(key, pairId) { return Buffer.from(hkdfSync('sha256', Buffer.from(key, 'base64url'), Buffer.from(pairId), Buffer.from('ATIRA paired desktop snapshot v1'), 32)); }
function assertKeys(value, keys) { if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some((key) => !keys.includes(key))) throw new Error('Unsupported snapshot fields.'); }
function decode(value, bytes) { if (typeof value !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new Error('Invalid sync encoding.'); const decoded = Buffer.from(value, 'base64'); if (bytes && decoded.length !== bytes) throw new Error('Invalid sync envelope.'); return decoded; }
