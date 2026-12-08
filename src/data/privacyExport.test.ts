import { describe, expect, it } from 'vitest';
import {
  AtiraFullDataPayload,
  buildGdprExportEnvelope,
  decryptAtiraBackup,
  encryptAtiraBackup,
} from './privacyExport';

const sampleData: AtiraFullDataPayload = {
  days: [],
  devices: [
    {
      id: 'pc-1',
      deviceClass: 'computer',
      platform: 'windows',
      label: 'Personal PC',
      createdAt: '2026-12-01T08:00:00.000Z',
      updatedAt: '2026-12-01T08:00:00.000Z',
    },
  ],
  observations: [
    {
      id: 'obs-1',
      deviceId: 'pc-1',
      source: 'desktop',
      kind: 'desktop_foreground',
      startedAt: '2026-12-08T09:00:00.000Z',
      endedAt: '2026-12-08T09:45:00.000Z',
      capturedAt: '2026-12-08T09:45:00.000Z',
      quality: 1,
      payload: { application: 'Code.exe', activityState: 'active' },
    },
  ],
  locationSegments: [],
  placeLabels: { 'place-1': 'Home' },
  activityRules: [],
  discoveryFeedback: {},
  iosFocusConfig: null,
};

describe('privacyExport (GDPR portability & encrypted backup)', () => {
  it('builds a clean self-documenting GDPR JSON export envelope', () => {
    const env = buildGdprExportEnvelope(sampleData, '2026-12-08T12:00:00.000Z');
    expect(env.format).toBe('atira-gdpr-export');
    expect(env.summary.observationCount).toBe(1);
    expect(env.summary.placeLabelCount).toBe(1);
    expect(env.notice).toContain('not a medical device');
  });

  it('encrypts and decrypts an AES-256-GCM backup archive and fails closed on wrong passphrase or tampering', async () => {
    await expect(encryptAtiraBackup(sampleData, 'short')).rejects.toThrow('at least 8 characters');

    const archive = await encryptAtiraBackup(sampleData, 'correct-horse-battery');
    expect(archive.format).toBe('atira-encrypted-backup');
    expect(archive.cipher).toBe('AES-256-GCM');
    expect(archive.iterations).toBeGreaterThanOrEqual(310_000);
    // Ciphertext must not contain plaintext fields
    expect(JSON.stringify(archive)).not.toContain('Personal PC');
    expect(JSON.stringify(archive)).not.toContain('Code.exe');

    const restored = await decryptAtiraBackup(JSON.stringify(archive), 'correct-horse-battery');
    expect(restored.data.devices[0].label).toBe('Personal PC');
    expect(restored.data.observations).toHaveLength(1);
    expect(restored.data.placeLabels['place-1']).toBe('Home');

    await expect(decryptAtiraBackup(archive, 'wrong-passphrase')).rejects.toThrow('Could not unlock backup');

    const tampered = {
      ...archive,
      ciphertextB64: archive.ciphertextB64.slice(0, -4) + 'AAAA',
    };
    await expect(decryptAtiraBackup(tampered, 'correct-horse-battery')).rejects.toThrow('Could not unlock backup');
  });
});
