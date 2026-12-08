import { describe, expect, it } from 'vitest';
import { buildDayReadout, duration, localDayId } from './dayReadout';
import type { DeviceRecord, RawObservation } from '../data/contracts';
import type { DigitalActivityRule } from '../domain/types';
const now = new Date(2026, 9, 11, 12);
const devices: DeviceRecord[] = ['pc', 'work'].map((id) => ({ id, label: id === 'pc' ? 'Personal PC' : 'Work laptop', role: id === 'pc' ? 'personal' : 'work', deviceClass: 'computer', platform: 'windows', createdAt: '', updatedAt: '' }));
function record(id: string, hour = 9, minutes = 60, application = 'ChatGPT', deviceId = 'pc', day = 10, domain?: string): RawObservation {
  const start = new Date(2026, 9, day, hour), end = new Date(+start + minutes * 60000);
  return { id, deviceId, source: 'desktop', kind: domain ? 'browser_foreground' : 'desktop_foreground', startedAt: start.toISOString(), endedAt: end.toISOString(), capturedAt: end.toISOString(), quality: 1, payload: { application, ...(domain ? { domain, browser: 'chrome' } : {}), activityState: 'active', sampleCount: minutes * 12, interactiveSeconds: minutes * 60 } };
}
const read = (records: RawObservation[], rules: DigitalActivityRule[] = [], day = '2026-10-10') => buildDayReadout(records, devices, rules, day, now);
const rule = (patch: Partial<DigitalActivityRule> = {}): DigitalActivityRule => ({ id: 'purpose', deviceId: 'pc', applicationId: 'winword', excluded: false, createdAt: '', updatedAt: '', ...patch });
describe('day-level computer explanations', () => {
  it('renders zero separately from a genuinely sub-minute recording', () => {
    expect(duration(0)).toBe('0m'); expect(duration(12)).toBe('<1m'); expect(duration(3660)).toBe('1h 1m');
  });
  it('uses identical clipped sessions for narrative, app details and hourly totals', () => {
    const crossing = record('night', 23, 120, 'chrome');
    const excluded = record('excluded', 9, 60, 'winword');
    const d = read([crossing, excluded], [rule({ excluded: true })]).devices[0];
    expect(d.totalSeconds).toBe(3600); expect(d.usage.totalSeconds).toBe(d.totalSeconds);
    expect(d.usage.applications.reduce((n, a) => n + a.durationSeconds, 0)).toBe(d.totalSeconds);
    expect(d.usage.hours.reduce((n, h) => n + h.totalSeconds, 0)).toBe(d.totalSeconds);
    expect(d.usage.hours[23].totalSeconds).toBe(3600);
    expect(d.usage.applications[0].sessions[0].startedAt).toBe(d.sessions[0].startedAt);
    expect(d.usage.applications[0].sessions[0].endedAt).toBe(d.sessions[0].endedAt);
  });
  it('describes dominant tools without calling them productive work', () => {
    const d = read([record('ai', 9, 50), record('browse', 10, 10, 'chrome')]).devices[0];
    expect(d.headline).toContain('AI tools drove your day'); expect(d.summary).toContain('83%');
    expect(d.evidence).toContain('not a productivity score');
    expect(d.workSeconds).toBe(0); expect(d.role).toBe('personal'); expect(d.observationIds).toEqual(['ai', 'browse']);
  });
  it('gives mixed tool use a different description', () => {
    expect(read([record('ai', 9, 20), record('mail', 10, 20, 'outlook'), record('browse', 11, 20, 'chrome')]).devices[0].headline).toContain('split across');
  });
  it('replaces matching browser process time instead of double-counting domains', () => {
    const d = read([record('native', 9, 60, 'chrome'), record('domain', 9, 30, 'chrome', 'pc', 10, 'chatgpt.com')]).devices[0];
    expect(d.totalSeconds).toBe(3600); expect(d.browserSeconds).toBe(3600); expect(d.attributedBrowserSeconds).toBe(1800); expect(d.warning).toBeUndefined();
  });
  it('does not equate a work laptop or an alias-only rule with explicit work purpose', () => {
    const d = read([record('word', 9, 30, 'winword')], [rule({ alias: 'Journal' })]).devices[0];
    expect(d.workSeconds).toBe(1800); expect(d.declaredWorkSeconds).toBe(0);
    expect(read([record('ai', 9, 60, 'ChatGPT', 'work')]).devices[0].workSeconds).toBe(0);
    expect(read([record('word', 9, 30, 'winword')], [rule({ purpose: 'work' })]).devices[0].declaredWorkSeconds).toBe(1800);
  });
  it('preserves overlapping raw totals but withholds the affected computer interpretation', () => {
    const r = read([record('a'), record('b', 9, 60, 'winword')]);
    expect(r.devices[0].warning).toContain('Overlapping'); expect(r.devices[0].headline).toContain('closer look');
    expect(r.totalSeconds).toBe(7200); expect(r.elapsedSeconds).toBe(3600);
  });
  it('keeps cross-computer overlap legitimate and makes distinct clock time explicit', () => {
    const r = read([record('a'), record('b', 9, 60, 'chrome', 'work')]);
    expect(r.totalSeconds).toBe(7200); expect(r.elapsedSeconds).toBe(3600); expect(r.devices.every((d) => !d.warning)).toBe(true);
  });
  it('allows dense extended sessions to remain inspectable, while warning about a 16-hour day', () => {
    expect(read([record('long', 0, 17 * 60, 'LeagueOfLegends')]).devices[0].warning).toContain('unusually long');
    const sparse = record('legacy', 0, 8 * 60); sparse.payload.sampleCount = 1;
    const r = read([sparse]); expect(r.devices).toEqual([]); expect(r.legacyExcluded).toBe(1);
  });
  it('ignores idle, locked, mocked, low-quality, future and report-extension-only evidence', () => {
    const list = [record('idle'), record('locked'), record('mock'), record('quality'), record('future', 13, 60, 'ChatGPT', 'pc', 11), record('report')];
    list[0].payload.activityState = 'idle'; list[1].payload.activityState = 'locked'; list[2].payload.mocked = true; list[3].quality = NaN; list[5].payload.dataResidency = 'report_extension_only';
    expect(read(list).devices).toEqual([]);
  });
  it('bounds today to the current clock without pretending it is a completed day', () => {
    const ongoing = record('ongoing', 11, 120, 'chrome', 'pc', 11); ongoing.capturedAt = now.toISOString();
    const r = read([ongoing], [], localDayId(now)); expect(r.incomplete).toBe(true); expect(r.totalSeconds).toBe(3600); expect(r.devices[0].lastAt).toBe(now.toISOString());
  });
  it('clips midnight-spanning records to the requested local calendar date', () => {
    const crossing = record('night', 23, 120);
    expect(read([crossing]).totalSeconds).toBe(3600);
    expect(read([crossing], [], '2026-10-11').totalSeconds).toBe(3600);
  });
  it('does not fabricate an empty day, change observations or expose a future day', () => {
    const source = [record('one')], before = structuredClone(source);
    expect(read([]).devices).toEqual([]); read(source); expect(source).toEqual(before);
    expect(read(source, [], '2026-10-12').totalSeconds).toBe(0);
    expect(() => read(source, [], '2026-02-30')).toThrow('Invalid local calendar day');
  });
  it('honours reversible per-device exclusions without deleting raw evidence', () => {
    const records = [record('word', 9, 30, 'winword')];
    expect(read(records, [rule({ excluded: true })]).devices).toEqual([]);
    expect(read(records).totalSeconds).toBe(1800); expect(records).toHaveLength(1);
  });
});
