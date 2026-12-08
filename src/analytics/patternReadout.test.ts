import { describe, expect, it } from 'vitest';
import { buildDigitalAudit } from './digitalAuditEngine';
import { buildPatternReadout, clarificationRule, scopeDigitalObservations, selectableDigitalDevices } from './patternReadout';
import type { DeviceRecord, RawObservation } from '../data/contracts';
import type { DigitalActivityRule } from '../domain/types';
import { getTimelineRepository } from '../data/timelineRepository.web';

const now = new Date('2026-10-11T12:00:00');
const devices: DeviceRecord[] = ['pc', 'work'].map((id) => ({ id, label: id === 'pc' ? 'Personal PC' : 'Work laptop', role: id === 'pc' ? 'personal' : 'work', deviceClass: 'computer', platform: 'windows', createdAt: now.toISOString(), updatedAt: now.toISOString() }));
function record(id: string, date: string, hour = 18, minutes = 60, deviceId = 'pc', domain?: string): RawObservation {
  const start = new Date(`${date}T${String(hour).padStart(2, '0')}:00:00`);
  const end = new Date(+start + minutes * 60000).toISOString();
  return { id, source: 'desktop', deviceId, kind: domain ? 'browser_foreground' : 'desktop_foreground', startedAt: start.toISOString(), endedAt: end, capturedAt: end, quality: 1, payload: { application: domain ? 'chrome' : 'Code', ...(domain ? { browser: 'chrome', domain } : {}), activityState: 'active', sampleCount: minutes * 12, interactiveSeconds: minutes * 60 } };
}
function readout(records: RawObservation[], rules: DigitalActivityRule[] = []) {
  const audit = buildDigitalAudit(records, devices, rules, '30d', now);
  return { audit, ...buildPatternReadout(audit, records, devices, rules, now) };
}
const routine = () => ['2026-09-21', '2026-09-22', '2026-09-28', '2026-09-29', '2026-10-05', '2026-10-06'].map((day) => record(day, day));

describe('device-scoped, evidence-first Patterns', () => {
  it('keeps known computers selectable without pretending their identity provides coverage', () => {
    const phone: DeviceRecord = { ...devices[0], id: 'phone', deviceClass: 'phone' };
    const source = record('r', '2026-10-10');
    expect(selectableDigitalDevices([source], [...devices, phone]).map((d) => d.id)).toEqual(['pc', 'work']);
    expect(scopeDigitalObservations([source, record('w', '2026-10-10', 9, 60, 'work'), { ...source, id: 'gps', source: 'location' } as RawObservation], 'work').map((o) => o.id)).toEqual(['w']);
  });
  it('gives orphaned real desktop evidence a selectable identity, not mocked evidence', () => {
    expect(selectableDigitalDevices([record('r', '2026-10-10', 18, 60, 'other')], devices).at(-1)?.id).toBe('other');
    const mocked = record('m', '2026-10-10', 18, 60, 'mock'); mocked.payload.mocked = true;
    expect(selectableDigitalDevices([mocked], devices)).toHaveLength(2);
  });
  it('asserts repeated weekday evening use while preserving single-computer scope in evidence', () => {
    const result = readout(routine());
    expect(result.findings.map((f) => f.id)).toEqual(['evening:pc']);
    expect(result.findings[0].title).toContain('Personal PC');
    expect(result.findings[0].body).toContain('evening');
    expect(result.findings[0].evidence).toContain('does not describe');
    expect(result.findings[0].evidence).toContain('6 substantial recorded weekdays');
    expect(result.findings[0].observationIds).toHaveLength(6);
  });
  it('distinguishes weekend starts without interpreting them as waking times', () => {
    const result = readout([...routine(), record('sat1', '2026-09-26', 11), record('sat2', '2026-10-03', 12)]);
    expect(result.findings.find((f) => f.id === 'weekend:pc')?.body).toContain('11:30');
    expect(result.findings.find((f) => f.id === 'weekend:pc')?.evidence).toContain('11:30 weekend vs 18:00 weekday');
    expect(result.findings.find((f) => f.id === 'weekend:pc')?.evidence).toContain('not your waking time');
  });
  it('does not claim a routine from a handful of days or turn gaps into inactivity', () => {
    expect(readout(routine().slice(0, 3)).findings).toEqual([]);
    expect(readout([record('one', '2026-10-10')]).audit.missingDayCount).toBe(29);
  });
  it('scopes findings and durations without combining unrelated computer roles', () => {
    const source = [...routine(), record('office', '2026-10-09', 9, 180, 'work')];
    const result = readout(scopeDigitalObservations(source, 'work'));
    expect(result.audit.devices.map((d) => d.deviceId)).toEqual(['work']);
    expect(result.audit.totalSeconds).toBe(10800);
    expect(result.findings).toEqual([]);
  });
  it('retains a dense long day but flags it, withholding dependent browser interpretation', () => {
    const browser = record('long', '2026-10-09', 0, 17 * 60, 'pc', 'example.com');
    const result = readout([browser]);
    expect(result.audit.totalSeconds).toBe(17 * 3600);
    expect(result.warnings).toHaveLength(1);
    expect(result.flaggedObservationIds).toEqual(['long']);
    expect(result.browsing).toEqual([]);
    expect(result.opportunities).toEqual([]);
  });
  it('separates same-computer overlap from legitimate simultaneous use on different computers', () => {
    const a = record('a', '2026-10-09', 18), b = record('b', '2026-10-09', 18);
    b.payload.application = 'Word';
    expect(readout([a, b]).warnings[0].reason).toContain('Overlapping activity');
    expect(readout([a, { ...b, deviceId: 'work' }]).warnings).toEqual([]);
  });
  it('excludes sparse long legacy sessions without rewriting their raw records', () => {
    const sparse = record('old', '2026-10-09', 0, 10 * 60); sparse.payload.sampleCount = 1;
    const before = structuredClone(sparse), result = readout([sparse]);
    expect(result.legacyExcluded).toBe(1); expect(result.audit.totalSeconds).toBe(0); expect(sparse).toEqual(before);
  });
  it('replaces browser process time with domains rather than adding it twice', () => {
    const native = record('browser', '2026-10-09', 18, 60); native.payload.application = 'chrome';
    const site = record('site', '2026-10-09', 18, 30, 'pc', 'example.com');
    const result = readout([native, site]);
    expect(result.audit.totalSeconds).toBe(3600);
    expect(result.browsing[0].body).toContain('50%'); expect(result.warnings).toEqual([]);
  });
  it('offers only recurring substantial ambiguous sites, and remembers mixed use without re-asking', () => {
    const source = [record('one', '2026-10-08', 18, 15, 'pc', 'youtube.com'), record('two', '2026-10-09', 18, 15, 'pc', 'youtube.com')];
    const initial = readout(source);
    expect(initial.opportunities).toHaveLength(1);
    expect(initial.audit.applications[0].category).toBe('browser');
    const rule = { ...clarificationRule(initial.opportunities[0], 'unknown', []), id: 'context', createdAt: now.toISOString(), updatedAt: now.toISOString() };
    expect(readout(source, [rule]).opportunities).toEqual([]);
  });
  it('derives browser tool context while keeping work-versus-personal purpose unresolved', () => {
    const result = readout([record('ai', '2026-10-09', 18, 40, 'pc', 'gemini.google.com'), record('design', '2026-10-09', 19, 30, 'pc', 'canva.com')]);
    expect(result.audit.applications.find((a) => a.applicationId === 'web:gemini.google.com')?.category).toBe('ai_assistance');
    expect(result.audit.applications.find((a) => a.applicationId === 'web:canva.com')?.purpose).toBe('unknown');
    expect(result.browsing[0].body).toContain('led by AI tools');
    expect(result.browsing[0].evidence).toContain('not productivity');
  });
  it('lets valid recent browser evidence survive an unrelated flagged historical day', () => {
    const result = readout([record('bad', '2026-09-20', 0, 17 * 60, 'pc', 'google.com'), record('good', '2026-10-09', 18, 40, 'pc', 'canva.com')]);
    expect(result.browsing[0].title).toContain('Canva');
    expect(result.browsing[0].observationIds).toEqual(['good']);
  });
  it('preserves alias, category and exclusion when saving a purpose clarification', () => {
    const rule: DigitalActivityRule = { id: 'rule', deviceId: 'pc', applicationId: 'web:example.com', alias: 'Reading', category: 'learning', excluded: false, createdAt: '', updatedAt: '' };
    expect(clarificationRule({ deviceId: 'pc', applicationId: rule.applicationId, name: 'example.com', deviceLabel: 'Personal PC', seconds: 1800, days: 2 }, 'learning', [rule])).toEqual({ deviceId: 'pc', applicationId: rule.applicationId, alias: 'Reading', category: 'learning', excluded: false, purpose: 'learning' });
  });
  it('excludes mocked, low-quality and future captures consistently from totals and readouts', () => {
    const bad = [record('m', '2026-10-09'), record('q', '2026-10-09'), record('f', '2026-10-09')];
    bad[0].payload.mocked = true; bad[1].quality = .2; bad[2].capturedAt = '2026-10-12T00:00:00Z';
    expect(readout(bad).audit.totalSeconds).toBe(0); expect(readout(bad).findings).toEqual([]);
  });
  it('persists clarification through reload and reverses it without changing observations', async () => {
    let stored: any = null;
    const previous = globalThis.atiraDesktop;
    globalThis.atiraDesktop = { repository: { read: async () => stored && structuredClone(stored), write: async (s: any) => { stored = structuredClone(s); } } } as any;
    try {
      const repo = getTimelineRepository(); await repo.initialize([]);
      const source = [record('save1', '2026-10-08', 18, 15, 'pc', 'youtube.com'), record('save2', '2026-10-09', 18, 15, 'pc', 'youtube.com')];
      await repo.appendObservations(source);
      const opportunity = readout(source).opportunities[0];
      await repo.upsertDigitalActivityRule({ ...clarificationRule(opportunity, 'learning', []), id: 'answer', createdAt: now.toISOString(), updatedAt: now.toISOString() });
      const reloaded = getTimelineRepository(); await reloaded.initialize([]);
      expect(readout(await reloaded.listObservations(), await reloaded.listDigitalActivityRules()).audit.applications[0].purpose).toBe('learning');
      await reloaded.deleteDigitalActivityRule('answer');
      expect(readout(await reloaded.listObservations(), await reloaded.listDigitalActivityRules()).audit.applications[0].purpose).toBe('unknown');
      expect(await reloaded.listObservations()).toEqual(source);
    } finally { globalThis.atiraDesktop = previous; }
  });
});
