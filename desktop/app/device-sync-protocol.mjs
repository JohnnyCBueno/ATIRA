import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, randomUUID } from 'node:crypto';

export const MAX_SYNC_BYTES = 16 * 1024 * 1024;
const allowedDesktopPayload = new Set(['application', 'browser', 'domain', 'activityState', 'durationSeconds', 'sampleCount', 'sampleContinuity', 'interactiveSeconds', 'passiveSeconds', 'idleSeconds', 'temporalPrecision']);
const allowedPhonePayload = new Set(['application', 'appId', 'activityState', 'durationSeconds', 'thresholdRungs', 'maxThresholdMinutes', 'temporalPrecision', 'windowId', 'categoryHint', 'purposeHint']);
const allowedHealthPayload = new Set(['metric', 'bpm', 'heartRateBpm', 'sleepQuality', 'durationMinutes', 'deepMinutes', 'remMinutes', 'lightMinutes', 'awakeMinutes', 'hrvMs', 'method', 'steps', 'workoutType', 'averageHeartRate', 'distanceMetres', 'activeCalories', 'temporalPrecision', 'provider', 'sourceName']);
const allowedLocationPayload = new Set(['latitude', 'longitude', 'accuracyMetres', 'speedMps', 'motionState']);
const allowedV2Sources = new Set(['desktop', 'phone', 'health', 'location']);
const allowedV2Kinds = {
  desktop: new Set(['desktop_foreground', 'browser_foreground']),
  phone: new Set(['app_foreground']),
  health: new Set(['health_sample']),
  location: new Set(['location_sample']),
};
const allowedV2Platforms = new Set(['windows', 'macos', 'ios', 'android']);
const allowedV2DeviceClasses = new Set(['computer', 'phone', 'tablet']);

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
  return { id, localDeviceId, remoteDeviceId, key, sendSequence: 0, label: 'Paired ATIRA device' };
}

/** Export only this computer's approved Windows evidence (Protocol v1). */
export function makeDesktopSyncSnapshot(state, identity) {
  const context = (state.devices ?? []).find((item) => item.id === identity.device.id) ?? identity.device;
  const device = { id: identity.device.id, deviceClass: 'computer', platform: 'windows', label: context.label, createdAt: identity.device.createdAt, updatedAt: context.updatedAt, ...(context.role ? { role: context.role } : {}) };
  const observations = (state.observations ?? []).filter((item) => item.deviceId === device.id && item.source === 'desktop' && ['desktop_foreground', 'browser_foreground'].includes(item.kind) && item.payload?.mocked !== true && item.payload?.dataResidency !== 'report_extension_only').map((item) => ({
    id: item.id, deviceId: device.id, collectorId: identity.collector.id, source: item.source, kind: item.kind,
    startedAt: item.startedAt, endedAt: item.endedAt, capturedAt: item.capturedAt, quality: item.quality,
    payload: Object.fromEntries(Object.entries(item.payload).filter(([key]) => allowedDesktopPayload.has(key))),
  }));
  const { id, deviceId, source, provider, label, createdAt, updatedAt } = identity.collector;
  const snapshot = { version: 1, device, collector: { id, deviceId, source, provider, label, createdAt, updatedAt }, observations };
  validateDesktopSyncSnapshot(snapshot);
  return snapshot;
}

/**
 * Export this device's own verified multi-source evidence (Protocol v2):
 * supports Windows, macOS, iOS, and Android devices carrying desktop/phone
 * digital episodes, Apple HealthKit / Health Connect samples, real location
 * stays/journeys, custom place labels, and Focus configs — never forwarding
 * another peer's records, raw URLs, window titles, or Screen Time report sandboxes.
 */
export function makeMultiSourceSyncSnapshot(state, identity) {
  const context = (state.devices ?? []).find((item) => item.id === identity.device.id) ?? identity.device;
  const device = {
    id: identity.device.id,
    deviceClass: context.deviceClass,
    platform: context.platform,
    label: context.label,
    createdAt: identity.device.createdAt,
    updatedAt: context.updatedAt,
    ...(context.role ? { role: context.role } : {}),
  };

  const ownedCollectors = (identity.collectors ?? (identity.collector ? [identity.collector] : (state.collectors ?? []).filter((c) => c.deviceId === device.id)))
    .filter((c) => c.deviceId === device.id && allowedV2Sources.has(c.source))
    .map(({ id, deviceId, source, provider, label, createdAt, updatedAt }) => ({ id, deviceId, source, provider, label, createdAt, updatedAt }));

  const collectorIds = new Set(ownedCollectors.map((c) => c.id));
  const observations = (state.observations ?? [])
    .filter((item) => {
      if (item.deviceId !== device.id || !allowedV2Sources.has(item.source)) return false;
      if (!allowedV2Kinds[item.source]?.has(item.kind)) return false;
      if (item.payload?.mocked === true || item.payload?.dataResidency === 'report_extension_only') return false;
      if (item.collectorId && !collectorIds.has(item.collectorId)) return false;
      return true;
    })
    .map((item) => {
      const allow = payloadAllowlistForSource(item.source);
      const fallbackCollectorId = ownedCollectors.find((c) => c.source === item.source)?.id ?? ownedCollectors[0]?.id;
      return {
        id: item.id,
        deviceId: device.id,
        collectorId: item.collectorId ?? fallbackCollectorId,
        source: item.source,
        kind: item.kind,
        startedAt: item.startedAt,
        ...(item.endedAt ? { endedAt: item.endedAt } : {}),
        capturedAt: item.capturedAt,
        quality: item.quality,
        payload: Object.fromEntries(Object.entries(item.payload ?? {}).filter(([key]) => allow.has(key))),
      };
    });

  const locationSegments = (state.locationSegments ?? [])
    .filter((seg) => seg.origin === 'real' && (seg.kind === 'stay' || seg.kind === 'journey'))
    .map((seg) => ({
      id: seg.id,
      dayId: seg.dayId,
      kind: seg.kind,
      startedAt: seg.startedAt,
      endedAt: seg.endedAt,
      durationMinutes: seg.durationMinutes,
      distanceMetres: seg.distanceMetres,
      ...(seg.mode ? { mode: seg.mode } : {}),
      ...(seg.center && Number.isFinite(seg.center.latitude) && Number.isFinite(seg.center.longitude) ? { center: { latitude: seg.center.latitude, longitude: seg.center.longitude } } : {}),
      confidence: seg.confidence,
      sampleCount: seg.sampleCount,
      origin: 'real',
      points: Array.isArray(seg.points) ? seg.points.slice(0, 64).map((p) => ({ latitude: p.latitude, longitude: p.longitude, timestamp: p.timestamp ?? p.capturedAt })) : [],
    }));

  const placeLabels = state.placeLabels && typeof state.placeLabels === 'object'
    ? Object.fromEntries(Object.entries(state.placeLabels).filter(([k, v]) => identifier(k) && typeof v === 'string' && v.trim().length > 0 && v.trim().length <= 80).map(([k, v]) => [k, v.trim()]))
    : undefined;

  const snapshot = {
    version: 2,
    device,
    collectors: ownedCollectors,
    observations,
    ...(locationSegments.length > 0 ? { locationSegments } : {}),
    ...(placeLabels && Object.keys(placeLabels).length > 0 ? { placeLabels } : {}),
    ...(state.iosFocusConfig ? { iosFocusConfig: sanitizeIosFocusConfig(state.iosFocusConfig) } : {}),
  };
  validateMultiSourceSyncSnapshot(snapshot);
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
    for (const [key, entry] of Object.entries(item.payload)) if (!allowedDesktopPayload.has(key) || !['string', 'number', 'boolean'].includes(typeof entry) && entry !== null || typeof entry === 'number' && !Number.isFinite(entry) || typeof entry === 'string' && entry.length > 250) throw new Error('Unsupported observation payload.');
    if (item.payload.domain !== undefined && (typeof item.payload.domain !== 'string' || !/^(?:[a-z0-9](?:[a-z0-9-]{0,62})\.)+[a-z]{2,63}$/.test(item.payload.domain))) throw new Error('Only domain names, never URLs, may synchronize.');
    if (item.payload.sampleContinuity !== undefined && item.payload.sampleContinuity !== 'verified') throw new Error('Unsupported sampling continuity metadata.');
  }
  if (Buffer.byteLength(JSON.stringify(value)) > MAX_SYNC_BYTES) throw new Error('This device history exceeds the alpha transfer limit; nothing was exported.');
}

export function validateMultiSourceSyncSnapshot(value) {
  if (!value || value.version !== 2 || !value.device || !Array.isArray(value.collectors) || !Array.isArray(value.observations) || value.observations.length > 100000) throw new Error('Unsupported multi-source snapshot.');
  assertKeys(value, ['version', 'device', 'collectors', 'observations', 'locationSegments', 'placeLabels', 'iosFocusConfig']);
  const { device, collectors } = value;
  assertKeys(device, ['id', 'deviceClass', 'platform', 'label', 'createdAt', 'updatedAt', 'role']);
  if (!identifier(device.id) || !allowedV2DeviceClasses.has(device.deviceClass) || !allowedV2Platforms.has(device.platform) || typeof device.label !== 'string' || device.label.length > 100 || !timestamp(device.createdAt) || !timestamp(device.updatedAt)
    || device.role !== undefined && !['unknown', 'work', 'personal', 'mixed'].includes(device.role)) throw new Error('Invalid device context.');

  const collectorById = new Map();
  for (const collector of collectors) {
    assertKeys(collector, ['id', 'deviceId', 'source', 'provider', 'label', 'createdAt', 'updatedAt']);
    if (!identifier(collector.id) || collectorById.has(collector.id) || collector.deviceId !== device.id || !allowedV2Sources.has(collector.source) || typeof collector.provider !== 'string' || collector.provider.length === 0 || collector.provider.length > 80 || typeof collector.label !== 'string' || collector.label.length > 100 || !timestamp(collector.createdAt) || !timestamp(collector.updatedAt)) {
      throw new Error('Invalid collector provenance.');
    }
    collectorById.set(collector.id, collector);
  }

  const ids = new Set();
  for (const item of value.observations) {
    assertKeys(item, ['id', 'deviceId', 'collectorId', 'source', 'kind', 'startedAt', 'endedAt', 'capturedAt', 'quality', 'payload']);
    const col = collectorById.get(item.collectorId);
    if (!identifier(item.id) || ids.has(item.id) || item.deviceId !== device.id || !col || col.source !== item.source || !allowedV2Kinds[item.source]?.has(item.kind)
      || !timestamp(item.startedAt) || !timestamp(item.capturedAt)
      || (item.endedAt !== undefined && (!timestamp(item.endedAt) || Date.parse(item.endedAt) <= Date.parse(item.startedAt)))
      || ((item.source === 'desktop' || item.source === 'phone') && item.endedAt === undefined)
      || !Number.isFinite(item.quality) || item.quality < 0 || item.quality > 1 || !item.payload || typeof item.payload !== 'object' || Array.isArray(item.payload)) {
      throw new Error('Invalid synchronized observation.');
    }
    ids.add(item.id);
    const allow = payloadAllowlistForSource(item.source);
    for (const [key, entry] of Object.entries(item.payload)) {
      if (!allow.has(key) || (!['string', 'number', 'boolean'].includes(typeof entry) && entry !== null) || (typeof entry === 'number' && !Number.isFinite(entry)) || (typeof entry === 'string' && entry.length > 250)) {
        throw new Error('Unsupported observation payload.');
      }
    }
    if (item.payload.domain !== undefined && (typeof item.payload.domain !== 'string' || !/^(?:[a-z0-9](?:[a-z0-9-]{0,62})\.)+[a-z]{2,63}$/.test(item.payload.domain))) throw new Error('Only domain names, never URLs, may synchronize.');
    if (item.payload.sampleContinuity !== undefined && item.payload.sampleContinuity !== 'verified') throw new Error('Unsupported sampling continuity metadata.');
  }

  if (value.locationSegments !== undefined) {
    if (!Array.isArray(value.locationSegments) || value.locationSegments.length > 25000) throw new Error('Invalid location segments.');
    const segIds = new Set();
    for (const seg of value.locationSegments) {
      assertKeys(seg, ['id', 'dayId', 'kind', 'startedAt', 'endedAt', 'durationMinutes', 'distanceMetres', 'mode', 'center', 'confidence', 'sampleCount', 'origin', 'points']);
      if (!identifier(seg.id) || segIds.has(seg.id) || typeof seg.dayId !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(seg.dayId) || !['stay', 'journey'].includes(seg.kind) || seg.origin !== 'real'
        || !timestamp(seg.startedAt) || !timestamp(seg.endedAt) || Date.parse(seg.endedAt) <= Date.parse(seg.startedAt)
        || !Number.isFinite(seg.durationMinutes) || !Number.isFinite(seg.distanceMetres) || !Number.isFinite(seg.confidence) || !Number.isFinite(seg.sampleCount)) {
        throw new Error('Invalid synchronized location segment.');
      }
      segIds.add(seg.id);
    }
  }

  if (value.placeLabels !== undefined) {
    if (!value.placeLabels || typeof value.placeLabels !== 'object' || Array.isArray(value.placeLabels)) throw new Error('Invalid place labels.');
    for (const [k, v] of Object.entries(value.placeLabels)) {
      if (!identifier(k) || typeof v !== 'string' || v.length === 0 || v.length > 80) throw new Error('Invalid place label entry.');
    }
  }

  if (value.iosFocusConfig !== undefined) {
    if (!value.iosFocusConfig || typeof value.iosFocusConfig !== 'object' || !Array.isArray(value.iosFocusConfig.linkedSlots) || !Array.isArray(value.iosFocusConfig.schedules) || !timestamp(value.iosFocusConfig.updatedAt)) {
      throw new Error('Invalid synchronized Focus config.');
    }
  }

  if (Buffer.byteLength(JSON.stringify(value)) > MAX_SYNC_BYTES) throw new Error('This device history exceeds the transfer limit; nothing was exported.');
}

export function encryptDeviceSnapshot(peer, snapshot, now = Date.now()) {
  const isV2 = snapshot?.version === 2;
  if (isV2) validateMultiSourceSyncSnapshot(snapshot);
  else validateDesktopSyncSnapshot(snapshot);

  if (snapshot.device.id !== peer.localDeviceId || !secret(peer.key)) throw new Error('Snapshot is not owned by the sending device.');
  const sequence = (peer.sendSequence ?? 0) + 1;
  if (!Number.isSafeInteger(sequence) || sequence <= 0) throw new Error('Invalid sync sequence.');
  const body = { snapshot, sequence, recipientDeviceId: peer.remoteDeviceId, createdAt: now };
  const nonce = randomBytes(12);
  const header = isV2
    ? { protocol: 'atira-multi-source-sync', version: 2, pairId: peer.id }
    : { protocol: 'atira-desktop-sync', version: 1, pairId: peer.id };
  const cipher = createCipheriv('aes-256-gcm', deriveKey(peer.key, peer.id, header.version), nonce);
  cipher.setAAD(Buffer.from(JSON.stringify(header)));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(body)), cipher.final()]);
  return { file: JSON.stringify({ ...header, nonce: nonce.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ciphertext.toString('base64') }), nextPeer: { ...peer, sendSequence: sequence } };
}

export function decryptDeviceSnapshot(file, settings, localDeviceId, now = Date.now()) {
  if (typeof file !== 'string' || Buffer.byteLength(file) > MAX_SYNC_BYTES * 1.5) throw new Error('Sync file exceeds the alpha size limit.');
  const envelope = JSON.parse(file);
  const isV1 = envelope.protocol === 'atira-desktop-sync' && envelope.version === 1;
  const isV2 = envelope.protocol === 'atira-multi-source-sync' && envelope.version === 2;
  if ((!isV1 && !isV2) || !uuid(envelope.pairId) || (settings.revokedPairIds ?? []).includes(envelope.pairId)) throw new Error('Unsupported or revoked pairing.');
  const peer = (settings.peers ?? []).find((item) => item.id === envelope.pairId);
  const offer = !peer && (settings.offers ?? []).find((item) => item.id === envelope.pairId && item.expiresAt > now);
  const entry = peer ?? offer;
  if (!entry || entry.localDeviceId !== localDeviceId) throw new Error('This file is not from a paired device or the pairing offer expired.');
  const nonce = decode(envelope.nonce, 12); const tag = decode(envelope.tag, 16); const ciphertext = decode(envelope.ciphertext);
  const decipher = createDecipheriv('aes-256-gcm', deriveKey(entry.key, entry.id, envelope.version), nonce);
  decipher.setAAD(Buffer.from(JSON.stringify({ protocol: envelope.protocol, version: envelope.version, pairId: envelope.pairId })));
  decipher.setAuthTag(tag);
  let body;
  try { body = JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')); }
  catch { throw new Error('Sync file could not be authenticated.'); }
  if (isV2) validateMultiSourceSyncSnapshot(body.snapshot);
  else validateDesktopSyncSnapshot(body.snapshot);
  if (body.recipientDeviceId !== localDeviceId || body.snapshot.device.id === localDeviceId || peer && body.snapshot.device.id !== peer.remoteDeviceId || !Number.isSafeInteger(body.sequence) || body.sequence <= 0 || !Number.isFinite(body.createdAt) || body.createdAt > now + 5 * 60000) throw new Error('Invalid sync recipient, origin or sequence.');
  if (offer && (settings.peers ?? []).some((item) => item.remoteDeviceId === body.snapshot.device.id)) throw new Error('This device is already paired.');
  const acceptedPeer = { ...entry, remoteDeviceId: body.snapshot.device.id, label: body.snapshot.device.label, sendSequence: peer?.sendSequence ?? 0 };
  delete acceptedPeer.expiresAt;
  return { pairId: entry.id, sequence: body.sequence, snapshot: body.snapshot,
    settings: { ...settings, offers: (settings.offers ?? []).filter((item) => item.id !== entry.id), peers: [...(settings.peers ?? []).filter((item) => item.id !== entry.id), acceptedPeer] } };
}

function payloadAllowlistForSource(source) {
  if (source === 'desktop') return allowedDesktopPayload;
  if (source === 'phone') return allowedPhonePayload;
  if (source === 'health') return allowedHealthPayload;
  return allowedLocationPayload;
}

function sanitizeIosFocusConfig(config) {
  return {
    authorizationState: config.authorizationState,
    linkedSlots: (config.linkedSlots ?? []).slice(0, 14).map((slot) => ({
      id: slot.id,
      label: String(slot.label ?? '').slice(0, 80),
      kind: slot.kind,
      intent: slot.intent,
      pickerBound: Boolean(slot.pickerBound),
      thresholdLadderMinutes: Array.isArray(slot.thresholdLadderMinutes) ? slot.thresholdLadderMinutes.slice(0, 12) : [],
      createdAt: slot.createdAt,
    })),
    schedules: (config.schedules ?? []).slice(0, 20).map((s) => ({
      id: s.id,
      name: String(s.name ?? '').slice(0, 80),
      enabled: Boolean(s.enabled),
      mode: s.mode,
      days: Array.isArray(s.days) ? s.days.slice(0, 7) : [],
      startMinute: s.startMinute,
      endMinute: s.endMinute,
      targetSlotIds: Array.isArray(s.targetSlotIds) ? s.targetSlotIds.slice(0, 14) : [],
      ...(s.dailyBudgetMinutes !== undefined ? { dailyBudgetMinutes: s.dailyBudgetMinutes } : {}),
    })),
    activeSession: config.activeSession ?? null,
    updatedAt: config.updatedAt,
  };
}

function deriveKey(key, pairId, version = 1) {
  const info = version === 2 ? 'ATIRA paired multi-source snapshot v2' : 'ATIRA paired desktop snapshot v1';
  return Buffer.from(hkdfSync('sha256', Buffer.from(key, 'base64url'), Buffer.from(pairId), Buffer.from(info), 32));
}
function assertKeys(value, keys) { if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some((key) => !keys.includes(key))) throw new Error('Unsupported snapshot fields.'); }
function decode(value, bytes) { if (typeof value !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new Error('Invalid sync encoding.'); const decoded = Buffer.from(value, 'base64'); if (bytes && decoded.length !== bytes) throw new Error('Invalid sync envelope.'); return decoded; }
