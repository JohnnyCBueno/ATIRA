import assert from 'node:assert/strict';
import test from 'node:test';
import { acceptDevicePairingCode, createDevicePairingOffer, decryptDeviceSnapshot, encryptDeviceSnapshot, makeDesktopSyncSnapshot, makeMultiSourceSyncSnapshot, validateDesktopSyncSnapshot, validateMultiSourceSyncSnapshot } from './device-sync-protocol.mjs';

const now = Date.parse('2026-10-01T12:00:00Z');
export function snapshot(id = 'device-B') {
  const at = new Date(now).toISOString();
  const device = { id, deviceClass: 'computer', platform: 'windows', label: 'Work laptop', role: 'work', createdAt: at, updatedAt: at };
  const collector = { id: `collector-${id}`, deviceId: id, source: 'desktop', provider: 'atira_windows_companion', label: 'Windows activity', createdAt: at, updatedAt: at };
  return { version: 1, device, collector, observations: [{ id: `observation-${id}`, deviceId: id, collectorId: collector.id, source: 'desktop', kind: 'desktop_foreground', startedAt: new Date(now - 60000).toISOString(), endedAt: at, capturedAt: at, quality: 1, payload: { application: 'EXCEL', interactiveSeconds: 60, activityState: 'active' } }] };
}
function pairing() {
  const { offer, code } = createDevicePairingOffer('device-A', now);
  const peer = acceptDevicePairingCode(code, 'device-B', now);
  const settings = { offers: [offer], peers: [], revokedPairIds: [] };
  return { offer, code, peer, settings, file: encryptDeviceSnapshot(peer, snapshot(), now).file };
}
test('real AES-GCM round trip completes invitation and supports reciprocal snapshots', () => {
  const p = pairing(); const first = decryptDeviceSnapshot(p.file, p.settings, 'device-A', now);
  assert.equal(first.sequence, 1); assert.deepEqual(first.snapshot, snapshot()); assert.equal(first.settings.offers.length, 0);
  const reply = encryptDeviceSnapshot(first.settings.peers[0], snapshot('device-A'), now);
  assert.equal(decryptDeviceSnapshot(reply.file, { offers: [], peers: [p.peer], revokedPairIds: [] }, 'device-B', now).snapshot.device.id, 'device-A');
  assert.ok(!p.file.includes('EXCEL')); assert.ok(!p.file.includes(p.peer.key));
});
test('fresh random nonces and persisted monotonic sequences', () => {
  const p = pairing(); const first = encryptDeviceSnapshot(p.peer, snapshot(), now); const next = encryptDeviceSnapshot(first.nextPeer, snapshot(), now);
  assert.equal(next.nextPeer.sendSequence, 2); assert.notEqual(JSON.parse(first.file).nonce, JSON.parse(next.file).nonce);
});
test('expired invitations and self-pairing are rejected', () => {
  const p = pairing(); assert.throws(() => acceptDevicePairingCode(p.code, 'device-A', now), /itself/);
  assert.throws(() => acceptDevicePairingCode(p.code, 'device-B', now + 16 * 60000), /expired/);
  assert.throws(() => decryptDeviceSnapshot(p.file, p.settings, 'device-A', now + 16 * 60000), /expired/);
});
test('tampered ciphertext, authentication tag and wrong shared key fail closed', () => {
  const p = pairing();
  for (const field of ['ciphertext', 'tag']) { const envelope = JSON.parse(p.file); envelope[field] = (envelope[field][0] === 'A' ? 'B' : 'A') + envelope[field].slice(1); assert.throws(() => decryptDeviceSnapshot(JSON.stringify(envelope), p.settings, 'device-A', now), /authenticated/); }
  const settings = { ...p.settings, offers: [{ ...p.offer, key: createDevicePairingOffer('device-A', now).offer.key }] };
  assert.throws(() => decryptDeviceSnapshot(p.file, settings, 'device-A', now), /authenticated/);
});
test('wrong recipient, unsupported version and revoked capabilities are rejected', () => {
  const p = pairing(); assert.throws(() => decryptDeviceSnapshot(p.file, p.settings, 'device-C', now));
  const envelope = { ...JSON.parse(p.file), version: 2 }; assert.throws(() => decryptDeviceSnapshot(JSON.stringify(envelope), p.settings, 'device-A', now), /Unsupported/);
  assert.throws(() => decryptDeviceSnapshot(p.file, { ...p.settings, revokedPairIds: [p.peer.id] }, 'device-A', now), /revoked/);
});
test('a completed pairing is bound to the original remote identity', () => {
  const p = pairing(); const first = decryptDeviceSnapshot(p.file, p.settings, 'device-A', now);
  const spoof = encryptDeviceSnapshot({ ...p.peer, localDeviceId: 'device-C' }, snapshot('device-C'), now).file;
  assert.throws(() => decryptDeviceSnapshot(spoof, first.settings, 'device-A', now), /origin/);
});
test('only local Windows evidence is exported, never forwarded peers or private fields', () => {
  const a = snapshot('device-A'); const b = snapshot();
  a.device.token = 'private'; a.collector.accessToken = 'private'; a.observations[0].payload.windowTitle = 'private title';
  const exported = makeDesktopSyncSnapshot({ devices: [a.device], observations: [...a.observations, ...b.observations, { ...a.observations[0], id: 'health', source: 'health', kind: 'health_sample' }, { ...a.observations[0], id: 'mock', payload: { mocked: true } }, { ...a.observations[0], id: 'restricted', payload: { dataResidency: 'report_extension_only' } }] }, a);
  assert.equal(exported.observations.length, 1); assert.ok(!JSON.stringify(exported).includes('private')); assert.equal(exported.device.role, 'work');
});
test('rejects URL/content, iOS, health and mixed-origin snapshots', () => {
  for (const mutate of [(s) => { s.observations[0].payload.url = 'https://private.example/path'; }, (s) => { s.observations[0].payload.domain = 'example.com/path'; }, (s) => { s.observations[0].deviceId = 'other'; }, (s) => { s.device.platform = 'ios'; }, (s) => { s.observations[0].kind = 'health_sample'; }, (s) => { s.device.secret = 'private'; }]) { const s = snapshot(); mutate(s); assert.throws(() => validateDesktopSyncSnapshot(s)); }
});
test('duplicate observation IDs, invalid intervals and nonfinite metrics are rejected', () => {
  const s = snapshot(); s.observations.push(s.observations[0]); assert.throws(() => validateDesktopSyncSnapshot(s));
  const reversed = snapshot(); reversed.observations[0].endedAt = reversed.observations[0].startedAt; assert.throws(() => validateDesktopSyncSnapshot(reversed));
  const nonfinite = snapshot(); nonfinite.observations[0].payload.interactiveSeconds = Infinity; assert.throws(() => validateDesktopSyncSnapshot(nonfinite));
});

test('paired snapshots preserve only supported primary sampling continuity metadata', () => {
  const source = snapshot('device-A'); Object.assign(source.observations[0].payload, { sampleContinuity: 'verified', sampleCount: 12 });
  const exported = makeDesktopSyncSnapshot({ devices: [source.device], observations: source.observations }, source);
  assert.equal(exported.observations[0].payload.sampleContinuity, 'verified');
  assert.equal(exported.observations[0].payload.sampleCount, 12);
  const invalid = snapshot(); invalid.observations[0].payload.sampleContinuity = 'probably';
  assert.throws(() => validateDesktopSyncSnapshot(invalid), /continuity/);
  assert.doesNotThrow(() => validateDesktopSyncSnapshot(snapshot())); // legacy captures remain eligible imports, not assumed verified
});

test('protocol v2 multi-source AES-GCM round trip syncs iPhone Health, Location stays, Phone apps, Place labels, and Focus config while stripping private fields', () => {
  const at = new Date(now).toISOString();
  const iphone = { id: 'iphone-1', deviceClass: 'phone', platform: 'ios', label: 'iPhone 15', role: 'personal', createdAt: at, updatedAt: at };
  const collectors = [
    { id: 'ios-apps', deviceId: iphone.id, source: 'phone', provider: 'ios_device_activity_monitor', label: 'iPhone apps', createdAt: at, updatedAt: at },
    { id: 'ios-hk', deviceId: iphone.id, source: 'health', provider: 'apple_healthkit', label: 'Apple Health', createdAt: at, updatedAt: at },
    { id: 'ios-loc', deviceId: iphone.id, source: 'location', provider: 'background_geolocation', label: 'Phone location', createdAt: at, updatedAt: at },
  ];
  const rawState = {
    devices: [iphone],
    collectors,
    observations: [
      { id: 'ios-app-1', deviceId: iphone.id, collectorId: 'ios-apps', source: 'phone', kind: 'app_foreground', startedAt: new Date(now - 600000).toISOString(), endedAt: at, capturedAt: at, quality: 0.85, payload: { application: 'Instagram', appId: 'instagram', activityState: 'active', durationSeconds: 600, windowTitle: 'MUST_BE_STRIPPED' } },
      { id: 'ios-report-only', deviceId: iphone.id, collectorId: 'ios-apps', source: 'phone', kind: 'app_foreground', startedAt: new Date(now - 600000).toISOString(), endedAt: at, capturedAt: at, quality: 1, payload: { application: 'Hidden', dataResidency: 'report_extension_only' } },
      { id: 'hk-hr-1', deviceId: iphone.id, collectorId: 'ios-hk', source: 'health', kind: 'health_sample', startedAt: at, capturedAt: at, quality: 0.95, payload: { metric: 'heart_rate', bpm: 68, provider: 'apple_healthkit' } },
    ],
    locationSegments: [
      { id: 'seg-real-1', dayId: '2026-10-01', kind: 'stay', startedAt: new Date(now - 3600000).toISOString(), endedAt: at, durationMinutes: 60, distanceMetres: 0, confidence: 0.95, sampleCount: 10, origin: 'real', points: [] },
      { id: 'seg-synth-1', dayId: '2026-10-01', kind: 'stay', startedAt: new Date(now - 3600000).toISOString(), endedAt: at, durationMinutes: 60, distanceMetres: 0, confidence: 0.95, sampleCount: 10, origin: 'synthetic', points: [] },
    ],
    placeLabels: { 'place-3': 'Gym' },
    iosFocusConfig: { authorizationState: 'approved', linkedSlots: [], schedules: [], activeSession: null, updatedAt: at },
  };

  const exported = makeMultiSourceSyncSnapshot(rawState, { device: iphone, collectors });
  assert.equal(exported.version, 2);
  assert.equal(exported.observations.length, 2); // report_extension_only stripped
  assert.equal(exported.locationSegments.length, 1); // synthetic segment stripped
  assert.ok(!JSON.stringify(exported).includes('MUST_BE_STRIPPED'));

  const { offer, code } = createDevicePairingOffer('windows-pc-1', now);
  const peer = acceptDevicePairingCode(code, iphone.id, now);
  const { file } = encryptDeviceSnapshot(peer, exported, now);
  assert.equal(JSON.parse(file).protocol, 'atira-multi-source-sync');
  assert.equal(JSON.parse(file).version, 2);
  assert.ok(!file.includes('Instagram'));
  assert.ok(!file.includes('Gym'));

  const decrypted = decryptDeviceSnapshot(file, { offers: [offer], peers: [], revokedPairIds: [] }, 'windows-pc-1', now);
  assert.equal(decrypted.snapshot.version, 2);
  assert.equal(decrypted.snapshot.placeLabels['place-3'], 'Gym');
  assert.equal(decrypted.snapshot.locationSegments[0].id, 'seg-real-1');

  // Protocol v2 still rejects mismatched collector source / spoofed origin
  const bad = structuredClone(exported);
  bad.observations[0].collectorId = 'ios-hk';
  assert.throws(() => validateMultiSourceSyncSnapshot(bad), /Invalid synchronized observation/);
});
