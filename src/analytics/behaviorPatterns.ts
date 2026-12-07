import { DeviceRecord, RawObservation } from '../data/contracts';
import { DigitalActivityRule } from '../domain/types';
import { clipDigitalSession, normalizeDigitalSessions, NormalizedDigitalSession, splitDigitalSessionByDay } from '../reconstruction/digitalSessionNormalizer';
import { stableHash } from '../ontology/utils';
import { findPersonalEngagementChanges } from './personalBaselines';
import { findDeviceContextPatterns } from './deviceContextPatterns';
import { createDesktopCollectionIndex, DesktopCollectionIndex } from './desktopCollectionCoverage';
import { BehaviorExplanationAnalysis, ExplanationDay, ExplanationFeedback, ExplanationKind, createExplanationForecasts, evaluateExplanationForecasts, rankExplanationAnalysis } from '../ontology/behaviorExplanationEngine';

export interface PatternRecord {
  id: string;
  family: 'work_window' | 'digital_window' | 'engagement_compression' | 'evening_morning' | 'personal_change' | 'device_context';
  engineVersion: number;
  revision: number;
  fingerprint: string;
  deviceId: string;
  title: string;
  summary: string;
  maturity: 'emerging' | 'established';
  sampleDays: number;
  firstSeenAt: string;
  updatedAt: string;
  observationIds: string[];
  reasoning: string[];
  alternatives: string[];
  explanationAnalysis?: BehaviorExplanationAnalysis;
  explanationFeedback?: ExplanationFeedback;
  claimKey?: string;
  evidenceDays?: string[];
  dormant?: boolean;
  comparison?: { labels: [string, string]; values: [number, number]; unit: '%' | 'minutes' };
  personalBaseline?: { metric: 'recent_input_share'; matchedBy: 'device_application_weekday'; historicalDays: string[]; recentDays: string[]; typicalVariationPoints: number };
  feedback?: { answer: 'fits' | 'does_not_fit'; createdAt: string; revision: number;
    baseline?: { claimKey: string; evidenceDays: string[] } };
}

export type BehaviorPatternCandidate = Omit<PatternRecord, 'engineVersion' | 'revision' | 'fingerprint' | 'firstSeenAt' | 'updatedAt' | 'feedback'> & { explanationBaseline?: ExplanationDay[] };
type Candidate = BehaviorPatternCandidate;

/** Desktop-native hypotheses: observations first, declarations never substitutes.
 * Each device is its own baseline. Thresholds are eligibility gates, NOT calibrated
 * probabilities. A user's correction stays separate from observed evidence.
 */
export function buildBehaviorPatterns(observations: RawObservation[], devices: DeviceRecord[], rules: DigitalActivityRule[], previous: PatternRecord[] = [], now = new Date()): PatternRecord[] {
  const start = new Date(now);
  start.setDate(start.getDate() - 90);
  const eligibleObservations = observations.filter((item) => item.payload.mocked !== true && item.quality >= 0.5 && Date.parse(item.capturedAt) <= +now);
  // Unknown sampler reads have quality zero, but must remain unknown coverage.
  // Build from raw primary intervals, not the foreground-only session view.
  const collection = createDesktopCollectionIndex(observations, now);
  const sessions = normalizeDigitalSessions(eligibleObservations, devices, rules).flatMap((session) => {
    const clipped = clipDigitalSession(session, start.getTime(), now.getTime());
    return clipped ? splitDigitalSessionByDay(clipped) : [];
  });
  const deviceIds = [...new Set(sessions.map((session) => session.deviceId))].sort();
  const candidates: Candidate[] = [];
  for (const deviceId of deviceIds) {
    const local = sessions.filter((session) => session.deviceId === deviceId);
    const device = devices.find((item) => item.id === deviceId);
    if (device) candidates.push(...findDeviceContextPatterns(local, device, now, collection));
    candidates.push(...personalChanges(local, deviceId, now));
    const rhythm = timingWindow(local, deviceId, true) ?? timingWindow(local, deviceId, false);
    if (rhythm) candidates.push(rhythm);
    candidates.push(...engagementCompression(local, deviceId));
    const carryover = eveningMorning(local, deviceId);
    if (carryover) candidates.push(carryover);
  }
  const records = candidates.slice(0, 12).map((candidate): PatternRecord => {
    const { explanationBaseline, ...inference } = candidate;
    candidate.observationIds = [...new Set(candidate.observationIds)].sort();
    const existing = previous.find((item) => item.id === candidate.id);
    if (inference.explanationAnalysis) {
      const classificationKey = deviceRulesKey(rules, candidate.deviceId, devices);
      const forecasts = existing?.explanationAnalysis?.forecasts ?? createExplanationForecasts(inference.explanationAnalysis, explanationBaseline ?? [], candidate.deviceId, now, classificationKey);
      inference.explanationAnalysis = evolveExplanations(inference.explanationAnalysis, forecasts, sessions, now, classificationKey, existing, collection);
    }
    inference.observationIds = [...new Set([...candidate.observationIds, ...explanationSourceIds(inference.explanationAnalysis)])].sort();
    const fingerprint = stableHash(JSON.stringify(inference));
    const updatedAt = latestEvidenceTime(inference.observationIds, observations);
    return mergePatternFeedback({ ...inference, engineVersion: 6, fingerprint,
      revision: existing ? existing.revision + Number(existing.fingerprint !== fingerprint) : 1,
      firstSeenAt: existing?.firstSeenAt ?? now.toISOString(), updatedAt,
    }, existing);
  });
  // Eligibility can disappear without the evidence being deleted. Do not lose
  // a correction just because an association falls below its display threshold.
  const currentIds = new Set(records.map((r) => r.id));
  const pending = previous.filter((r) => !currentIds.has(r.id) && r.explanationAnalysis).map((r) => {
    const analysis = evolveExplanations(r.explanationAnalysis!, r.explanationAnalysis!.forecasts, sessions, now, deviceRulesKey(rules, r.deviceId, devices), r, collection);
    const observationIds = [...new Set([...r.observationIds, ...explanationSourceIds(analysis)])].sort();
    const { engineVersion: _version, revision: _revision, fingerprint: _fingerprint, firstSeenAt: _first, updatedAt: _updated, feedback: _feedback, explanationFeedback: _explanationFeedback, ...inference } = r;
    const fingerprint = stableHash(JSON.stringify({ ...inference, dormant: true, explanationAnalysis: analysis, observationIds }));
    return { ...r, dormant: true, explanationAnalysis: analysis, observationIds, fingerprint, revision: r.revision + Number(fingerprint !== r.fingerprint), updatedAt: latestEvidenceTime(observationIds, observations) };
  });
  return reconcileBehaviorPatterns([...records, ...pending], previous, new Set(observations.map((item) => item.id)));
}

function deviceRulesKey(rules: DigitalActivityRule[], deviceId: string, devices: DeviceRecord[]) {
  return stableHash(JSON.stringify({ role: devices.find((d) => d.id === deviceId)?.role ?? 'unknown', rules: rules.filter((r) => r.deviceId === deviceId).sort((a, b) => a.id.localeCompare(b.id)) }));
}
function evolveExplanations(analysis: BehaviorExplanationAnalysis, forecasts: BehaviorExplanationAnalysis['forecasts'], sessions: NormalizedDigitalSession[], now: Date, classificationKey: string, previous?: PatternRecord, collection?: DesktopCollectionIndex) {
  return rankWithTransition({ ...analysis, forecasts: evaluateExplanationForecasts(forecasts, sessions, now, classificationKey, collection) }, previous?.explanationFeedback, previous?.explanationAnalysis);
}
function explanationSourceIds(analysis?: BehaviorExplanationAnalysis) {
  if (!analysis) return [];
  return [...analysis.candidates.flatMap((c) => c.tests.flatMap((t) => t.observationIds)),
    ...analysis.forecasts.flatMap((f) => [...f.baselineObservationIds, ...f.outcomes.flatMap((o) => o.observationIds), ...(f.skippedDays?.flatMap((d) => d.assessment.observationIds) ?? [])])];
}
function rankWithTransition(analysis: BehaviorExplanationAnalysis, feedback: ExplanationFeedback | undefined, before?: BehaviorExplanationAnalysis) {
  const next = rankExplanationAnalysis(analysis, feedback);
  if (before && before.leadingId !== next.leadingId) {
    next.previousLeadingId = before.leadingId;
    next.changedMind = before.leadingId ? `The earlier leading explanation (${before.candidates.find((c) => c.id === before.leadingId)?.title}) ${next.leadingId ? 'has been replaced by a better-supported alternative' : 'no longer leads; the evidence or your correction leaves the explanation unresolved'}.` : 'New evidence now distinguishes an explanation that was previously unresolved.';
  } else if (before?.changedMind) {
    next.previousLeadingId = before.previousLeadingId; next.changedMind = before.changedMind;
  }
  return next;
}

function personalChanges(sessions: NormalizedDigitalSession[], deviceId: string, now: Date): Candidate[] {
  return findPersonalEngagementChanges(sessions, now).map((change) => ({
    id: `pattern:personal-change:${deviceId}:${change.applicationId}`, family: 'personal_change', deviceId,
    claimKey: `pattern:personal-change:${deviceId}:${change.applicationId}:${change.direction}`,
    title: `Your recent ${change.applicationName} time is ${change.direction} hands-on than usual.`,
    summary: `On your last three eligible recorded days, recent-input share was a typical ${Math.round(change.recentShare * 100)}%, versus ${Math.round(change.usualShare * 100)}% on earlier matching weekdays. This is a change in how you use this application, not just more or fewer hours.`,
    maturity: change.baselineDays.length >= 15 ? 'established' : 'emerging',
    sampleDays: change.baselineDays.length + change.recentDays.length,
    evidenceDays: [...change.baselineDays, ...change.recentDays].sort(), observationIds: change.observationIds,
    comparison: { labels: ['Your earlier matching days', 'Your recent recorded days'], values: [Math.round(change.usualShare * 100), Math.round(change.recentShare * 100)], unit: '%' },
    personalBaseline: { metric: 'recent_input_share', matchedBy: 'device_application_weekday', historicalDays: change.baselineDays, recentDays: change.recentDays, typicalVariationPoints: Math.round(change.typicalVariation * 100) },
    reasoning: [`${change.baselineDays.length} earlier days compared with three held-out recent days; same application, device and weekdays.`,
      'Each day needs 30+ minutes of observed application time with at least 80% measured interaction quality. Today and missing days are excluded.',
      `The change must exceed 15 percentage points or three times your typical weekday variation (${Math.round(change.typicalVariation * 100)} points), whichever is larger, and repeat on at least two recent days.`],
    alternatives: ['A shift towards reading, calls or different tasks may explain the change.', 'Recent-input share does not establish attention, output quality or a change in your character. Other sensors can test those explanations.'],
  }));
}

/** Reconcile inside the repository transaction too: feedback or deletion may
 * occur while the engine is computing against an earlier read. */
export function reconcileBehaviorPatterns(next: PatternRecord[], current: PatternRecord[], retainedIds: Set<string>) {
  const retained = (record: PatternRecord) => record.observationIds.length > 0 && record.observationIds.every((id) => retainedIds.has(id));
  const records = next.filter((record) => retained(record) && (!record.dormant || current.some((item) => item.id === record.id && hasMemory(item))))
    .map((record) => mergePatternFeedback(record, current.find((item) => item.id === record.id))).filter(retained);
  const currentIds = new Set(records.map((record) => record.id));
  return [...records, ...current.filter((record) => hasMemory(record) && !currentIds.has(record.id) && retained(record))
    .map((record) => mergePatternFeedback({ ...record, dormant: true }, record))];
}

function claimKey(record: PatternRecord) {
  if (record.claimKey) return record.claimKey;
  // Compatibility for v1 records. Sample counts and wording changes are not
  // different claims; only the recurring window's actual hours change its key.
  const window = record.title.match(/\d{2}:\d{2}–\d{2}:\d{2}/)?.[0];
  return `${record.id}${window ? `:${window}` : ''}`;
}

export function mergePatternFeedback(next: PatternRecord, current?: PatternRecord): PatternRecord {
  const { feedback: _staleFeedback, explanationFeedback: _staleExplanationFeedback, ...rest } = next;
  const inference: PatternRecord = rest;
  if (current?.explanationFeedback) inference.explanationFeedback = current.explanationFeedback;
  if (inference.explanationAnalysis) {
    // A stale computation may not replace a frozen forecast created by another
    // refresh. Outcomes can advance only for the same forecast identity.
    if (current?.explanationAnalysis && JSON.stringify(inference.explanationAnalysis.forecasts.map((f) => f.id)) !== JSON.stringify(current.explanationAnalysis.forecasts.map((f) => f.id))) {
      inference.explanationAnalysis = { ...inference.explanationAnalysis, forecasts: current.explanationAnalysis.forecasts };
    } else if (current?.explanationAnalysis) {
      inference.explanationAnalysis = { ...inference.explanationAnalysis, forecasts: inference.explanationAnalysis.forecasts.map((next) => {
        const stored = current.explanationAnalysis!.forecasts.find((f) => f.id === next.id)!;
        if (next.reason) return { ...stored, status: next.status, reason: next.reason };
        if (stored.reason || stored.status === 'supported' || stored.status === 'weakened') return stored;
        const outcomes = [...new Map([...next.outcomes, ...stored.outcomes].map((o) => [o.day, o])).values()].sort((a, b) => a.day.localeCompare(b.day)).slice(0, 3);
        const status = outcomes.length === 3 ? outcomes.filter((o) => o.result === 'supports').length >= 2 ? 'supported' : 'weakened' : stored.status === 'inconclusive' || next.status === 'inconclusive' ? 'inconclusive' : 'pending';
        return { ...stored, outcomes, skippedDays: next.skippedDays, status };
      }) };
    }
    inference.observationIds = [...new Set([...inference.observationIds, ...explanationSourceIds(inference.explanationAnalysis)])].sort();
    inference.explanationAnalysis = rankWithTransition(inference.explanationAnalysis, current?.explanationFeedback, current?.explanationAnalysis);
  }
  if (!current?.feedback) return inference;
  const feedback = { ...current.feedback, baseline: current.feedback.baseline ?? {
    claimKey: claimKey(current), evidenceDays: [...(current.evidenceDays ?? [])],
  } };
  return { ...inference, feedback };
}

function hasMemory(record: PatternRecord) { return Boolean(record.feedback || Object.keys(record.explanationFeedback ?? {}).length || record.explanationAnalysis?.forecasts.length); }
export function withExplanationFeedback(record: PatternRecord, id: ExplanationKind, answer: 'fits' | 'does_not_fit' | null, now = new Date()): PatternRecord {
  if (!record.explanationAnalysis?.candidates.some((c) => c.id === id)) throw new Error('This explanation is no longer available.');
  const explanationFeedback = { ...record.explanationFeedback };
  if (answer) explanationFeedback[id] = { answer, createdAt: now.toISOString() };
  else delete explanationFeedback[id];
  const next = { ...record, explanationFeedback };
  next.explanationAnalysis = rankWithTransition(record.explanationAnalysis, explanationFeedback, record.explanationAnalysis);
  return next;
}

export function withPatternFeedback(record: PatternRecord, answer: 'fits' | 'does_not_fit' | null, now = new Date()): PatternRecord {
  const { feedback: _previous, ...inference } = record;
  return answer ? { ...inference, feedback: { answer, createdAt: now.toISOString(), revision: record.revision,
    baseline: { claimKey: claimKey(record), evidenceDays: [...(record.evidenceDays ?? [])] } } } : inference;
}

export function reviewBehaviorPattern(record: PatternRecord) {
  const feedback = record.feedback;
  const sameClaim = !feedback?.baseline || feedback.baseline.claimKey === claimKey(record);
  const feedbackDay = feedback ? localDayId(new Date(feedback.createdAt)) : '';
  const baselineDays = new Set(feedback?.baseline?.evidenceDays ?? []);
  const newDays = new Set((record.evidenceDays ?? []).filter((day) => day > feedbackDay && !baselineDays.has(day))).size;
  const newEvidenceWeek = feedback && Date.parse(record.updatedAt) - Date.parse(feedback.createdAt) >= 7 * 86_400_000;
  const status = record.dormant ? 'dormant' : feedback?.answer === 'does_not_fit'
    ? !sameClaim && newDays >= 3 && newEvidenceWeek ? 'reconsidered' : 'challenged'
    : feedback?.answer === 'fits' && sameClaim ? 'accepted' : 'new';
  return { status, newDays } as const;
}

export function partitionBehaviorPatterns(records: PatternRecord[]) {
  const visible: PatternRecord[] = [];
  const reviewed: PatternRecord[] = [];
  for (const record of records) {
    const { status } = reviewBehaviorPattern(record);
    (status === 'challenged' || status === 'dormant' ? reviewed : visible).push(record);
  }
  return { visible, reviewed };
}

function timingWindow(sessions: NormalizedDigitalSession[], deviceId: string, workOnly: boolean): Candidate | null {
  const work = workOnly ? sessions.filter((item) => item.purpose === 'work') : sessions;
  const subject = workOnly ? 'work' : 'digital activity';
  const days = groupDays(work);
  const substantial = [...days.values()].filter((items) => sum(items, 'durationSeconds') >= 1800);
  if (substantial.length < 6 || daySpan(work) < 7) return null;
  // Equal-day weighting prevents one exceptionally long day defining the person.
  const windows = Array.from({ length: 23 }, (_, hour) => {
    const shares = substantial.map((items) => timedSeconds(items, hour, hour + 2) / sum(items, 'durationSeconds'));
    return { hour, share: median(shares), count: shares.filter((share) => share >= 0.4).length };
  }).sort((a, b) => b.share - a.share || b.count - a.count || a.hour - b.hour);
  const strongest = windows[0];
  if (strongest.share < 0.45 || strongest.count < Math.ceil(substantial.length * 0.7)) return null;
  const mature = substantial.length >= 15 && daySpan(work) >= 21;
  return {
    id: `pattern:${workOnly ? 'work' : 'digital'}-window:${deviceId}`, family: workOnly ? 'work_window' : 'digital_window', deviceId,
    title: `Your ${subject} gravitates to ${clock(strongest.hour)}–${clock(strongest.hour + 2)}.`,
    summary: `That window contains a typical ${Math.round(strongest.share * 100)}% of your recorded ${subject} on this device, repeating on ${strongest.count} of ${substantial.length} substantial recorded days.`,
    maturity: mature ? 'established' : 'emerging', sampleDays: substantial.length,
    observationIds: substantial.flat().flatMap((item) => item.observationIds),
    claimKey: `pattern:${workOnly ? 'work' : 'digital'}-window:${deviceId}:${clock(strongest.hour)}–${clock(strongest.hour + 2)}`,
    evidenceDays: substantial.map((items) => localDayId(new Date(items[0].startedAt))).sort(),
    reasoning: [workOnly ? 'Work is classified by your application rules or ATIRA defaults, not by a calendar.' : 'This uses observed foreground activity without requiring work labels or manual logging.', `Each eligible day contributes equally; a day needs at least 30 minutes of recorded ${subject}.`, `A two-hour window must contain at least 40% of ${subject} on 70% of eligible days.`],
    alternatives: ['The hours when this device is available may explain the window.', 'Activity performed away from this device is outside this comparison.'],
  };
}

function engagementCompression(sessions: NormalizedDigitalSession[], deviceId: string): Candidate[] {
  const results: Candidate[] = [];
  for (const applicationId of [...new Set(sessions.filter((item) => item.category === 'creation').map((item) => item.applicationId))]) {
    const local = sessions.filter((item) => item.applicationId === applicationId);
    const days = [...groupDays(local).values()].map((items) => {
      const seconds = sum(items, 'durationSeconds');
      const known = sum(items, 'interactiveSeconds') + sum(items, 'passiveSeconds');
      return { items, seconds, share: known ? sum(items, 'interactiveSeconds') / known : 0, known };
    }).filter((day) => day.seconds >= 1200 && day.known / day.seconds >= 0.8);
    if (days.length < 8 || daySpan(local) < 14) continue;
    const pivot = median(days.map((day) => day.seconds));
    const shorter = days.filter((day) => day.seconds < pivot);
    const longer = days.filter((day) => day.seconds >= pivot);
    if (shorter.length < 4 || longer.length < 4) continue;
    const shortTime = median(shorter.map((day) => day.seconds));
    const longTime = median(longer.map((day) => day.seconds));
    const shortShare = median(shorter.map((day) => day.share));
    const longShare = median(longer.map((day) => day.share));
    if (longTime < shortTime * 1.5 || shortShare - longShare < 0.2) continue;
    const name = local[0].applicationName;
    results.push({
      id: `pattern:engagement:${deviceId}:${applicationId}`, family: 'engagement_compression', deviceId,
      title: `Longer ${name} days are less hands-on.`,
      summary: `On shorter days (${Math.round(shortTime / 60)} min typical), ${Math.round(shortShare * 100)}% of qualified time includes recent input. On longer days (${Math.round(longTime / 60)} min), that falls to ${Math.round(longShare * 100)}%. More elapsed time is not the same as more active engagement.`,
      maturity: days.length >= 20 && daySpan(local) >= 28 ? 'established' : 'emerging', sampleDays: days.length,
      observationIds: days.flatMap((day) => day.items.flatMap((item) => item.observationIds)),
      claimKey: `pattern:engagement:${deviceId}:${applicationId}`,
      evidenceDays: days.map((day) => localDayId(new Date(day.items[0].startedAt))).sort(),
      comparison: { labels: ['Shorter days', 'Longer days'], values: [Math.round(shortShare * 100), Math.round(longShare * 100)], unit: '%' },
      reasoning: [`${shorter.length} shorter days compared with ${longer.length} longer days on the same device and application.`, 'At least 80% of each day’s application time must have measured interaction quality.', 'Median daily shares are used, not a volume-weighted average.'],
      alternatives: ['Reading and thinking can be valuable without keyboard or mouse input.', 'Different tasks may require different amounts of interaction; this does not measure output quality.'],
    });
  }
  return results;
}

function eveningMorning(sessions: NormalizedDigitalSession[], deviceId: string): Candidate | null {
  const days = groupDays(sessions);
  const pairs: { day: string; late: boolean; share: number; weekday: number; items: NormalizedDigitalSession[] }[] = [];
  for (const [day, morningItems] of days) {
    const morning = morningItems.filter((item) => item.purpose === 'work');
    const time = timedSeconds(morning, 5, 12);
    const input = timedSeconds(morning, 5, 12, 'interactiveSeconds');
    const known = input + timedSeconds(morning, 5, 12, 'passiveSeconds');
    if (time < 1800 || known / time < 0.8) continue;
    const date = new Date(`${day}T12:00:00`);
    date.setDate(date.getDate() - 1);
    const evening = days.get(localDayId(date)) ?? [];
    // Both cohorts must have actual late-evening evidence. Missing nights are
    // never classified as "no gaming" or "good sleep".
    if (timedSeconds(evening, 22, 24) < 2700) continue;
    const entertainment = timedSeconds(evening.filter((item) => item.category === 'entertainment'), 22, 24);
    if (entertainment > 900 && entertainment < 1800) continue;
    pairs.push({ day, late: entertainment >= 1800, share: input / known, weekday: new Date(`${day}T12:00:00`).getDay(), items: [...evening, ...morning] });
  }
  // Compare the same weekdays; a weekend/weekday split is not a carry-over effect.
  const matchedWeekdays = new Set(pairs.filter((pair) => pairs.some((other) => pair.weekday === other.weekday && pair.late !== other.late)).map((pair) => pair.weekday));
  const late = pairs.filter((pair) => pair.late && matchedWeekdays.has(pair.weekday));
  const other = pairs.filter((pair) => !pair.late && matchedWeekdays.has(pair.weekday));
  if (late.length < 4 || other.length < 4 || daySpan(sessions) < 21) return null;
  // Equal-weekday weighting controls different frequencies in the two cohorts.
  const weekdayShares = (cohort: typeof pairs) => [...matchedWeekdays].map((weekday) => median(cohort.filter((pair) => pair.weekday === weekday).map((pair) => pair.share)));
  const lateShare = median(weekdayShares(late));
  const otherShare = median(weekdayShares(other));
  if (otherShare - lateShare < 0.2) return null;
  return {
    id: `pattern:evening-morning:${deviceId}`, family: 'evening_morning', deviceId,
    title: 'After late entertainment, mornings are less hands-on.',
    summary: `After 30+ minutes of entertainment past 22:00, next-morning work is ${Math.round(lateShare * 100)}% hands-on, versus ${Math.round(otherShare * 100)}% after other recorded evenings. This is a recurring evening-to-morning association worth watching.`,
    maturity: late.length >= 10 && other.length >= 10 ? 'established' : 'emerging', sampleDays: late.length + other.length,
    observationIds: [...late, ...other].flatMap((pair) => pair.items.flatMap((item) => item.observationIds)),
    claimKey: `pattern:evening-morning:${deviceId}`,
    evidenceDays: [...late, ...other].map((pair) => pair.day).sort(),
    comparison: { labels: ['After late entertainment', 'Other recorded evenings'], values: [Math.round(lateShare * 100), Math.round(otherShare * 100)], unit: '%' },
    reasoning: [`${late.length} mornings after late entertainment and ${other.length} comparison mornings.`, 'Same device, matched weekdays, at least 45 minutes of recorded evening and 30 minutes of work between 05:00 and 12:00.', 'This is recent-input share during work, not measured attention, fatigue, sleep or productivity.'],
    alternatives: ['Next-day workload or meetings could explain the difference.', 'Sleep, exercise and other devices could provide stronger explanations once connected.'],
  };
}

export function localDayId(date: Date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }
function clock(hour: number) { return `${String(hour).padStart(2, '0')}:00`; }
function groupDays(sessions: NormalizedDigitalSession[]) {
  const map = new Map<string, NormalizedDigitalSession[]>();
  for (const session of sessions) { const key = localDayId(new Date(session.startedAt)); map.set(key, [...(map.get(key) ?? []), session]); }
  return map;
}
function sum(items: NormalizedDigitalSession[], field: 'durationSeconds' | 'interactiveSeconds' | 'passiveSeconds') { return items.reduce((total, item) => total + item[field], 0); }
function median(values: number[]) { const sorted = [...values].sort((a, b) => a - b); const mid = Math.floor(sorted.length / 2); return sorted.length ? sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2 : 0; }
function timedSeconds(items: NormalizedDigitalSession[], from: number, to: number, field: 'durationSeconds' | 'interactiveSeconds' | 'passiveSeconds' = 'durationSeconds') {
  return items.reduce((total, item) => {
    const start = new Date(item.startedAt); start.setHours(from, 0, 0, 0);
    const end = new Date(item.startedAt); end.setHours(to, 0, 0, 0);
    const clipped = clipDigitalSession(item, start.getTime(), end.getTime());
    return total + (clipped?.[field] ?? 0);
  }, 0);
}
function daySpan(items: NormalizedDigitalSession[]) { const extent = items.reduce((range, item) => [Math.min(range[0], Date.parse(item.startedAt)), Math.max(range[1], Date.parse(item.endedAt))], [Infinity, -Infinity]); return items.length ? (extent[1] - extent[0]) / 86_400_000 : 0; }
function latestEvidenceTime(ids: string[], observations: RawObservation[]) { const included = new Set(ids); return observations.filter((item) => included.has(item.id)).reduce((latest, item) => item.capturedAt > latest ? item.capturedAt : latest, new Date(0).toISOString()); }
