import type { DeviceRecord, RawObservation } from '../data/contracts';
import type { DigitalActivityCategory, DigitalActivityRule } from '../domain/types';
import {
  classifyDigitalApplication,
  classifyDigitalDomain,
  normalizeDigitalApplication,
} from './digitalActivityClassifier';

export interface CleanDigitalInterval {
  id: string;
  deviceId: string;
  deviceLabel: string;
  source: 'desktop' | 'phone';
  appId: string;
  deviceAppKey: string;
  appName: string;
  category: DigitalActivityCategory;
  startMs: number;
  endMs: number;
  durationMinutes: number;
  interactiveMinutes: number;
  measuredMinutes: number;
  isBrowserSite: boolean;
}

const BROWSER_APP_IDS = new Set(['chrome', 'msedge', 'firefox', 'brave', 'opera', 'safari', 'arc', 'vivaldi']);

interface InternalCandidate extends CleanDigitalInterval {
  nativeBrowserId: string;
}

/**
 * Unified, Chrome-deduplicated digital interval extractor shared by:
 *   - Denominator Lenses (Map, Body/HR, Digital, Sleep)
 *   - Unified Day Fusion / Life Chapters
 *   - Universal Bottom-Up Discovery Engine
 *
 * Guarantees across every view in ATIRA:
 *   1. Recognized websites (YouTube, GitHub, ChatGPT, Reddit, Gmail, etc.) always
 *      display their clean human name — never raw `.com` URLs.
 *   2. Unfamiliar websites remain honest and display as their clean bare domain.
 *   3. Mobile/regional subdomains (e.g. m.youtube.com, amazon.co.uk) consolidate
 *      cleanly into one canonical site identity, and transient login/SSO redirects
 *      (accounts.google.com, login.microsoftonline.com) are filtered out.
 *   4. Overlapping native browser process sessions (`chrome.exe`) have active
 *      `browser_foreground` site windows subtracted so Chrome time is NEVER
 *      double-counted alongside its tabs!
 */
export function extractCleanDigitalIntervals(
  observations: RawObservation[],
  devices: DeviceRecord[],
  rules: DigitalActivityRule[],
  options?: { minDurationMinutes?: number; clipStartMs?: number; clipEndMs?: number },
): CleanDigitalInterval[] {
  const minDurationMinutes = options?.minDurationMinutes ?? 0.25;
  const clipStartMs = options?.clipStartMs;
  const clipEndMs = options?.clipEndMs;
  const deviceLabelById = new Map(devices.map((d) => [d.id, d.label]));

  const rawBrowser: InternalCandidate[] = [];
  const rawNative: InternalCandidate[] = [];

  for (const obs of observations) {
    if (!['desktop_foreground', 'browser_foreground', 'app_foreground'].includes(obs.kind)) continue;
    const stateStr = typeof obs.payload.activityState === 'string' ? obs.payload.activityState : '';
    if (stateStr && stateStr !== 'active' && stateStr !== 'passive') continue;
    if (obs.payload.dataResidency === 'report_extension_only') continue;
    if (['daily_aggregate', 'hourly_aggregate', 'unknown'].includes(String(obs.payload.temporalPrecision))) continue;

    const rawStartMs = Date.parse(obs.startedAt);
    const rawEndMs = Date.parse(obs.endedAt ?? obs.capturedAt);
    if (!Number.isFinite(rawStartMs) || !Number.isFinite(rawEndMs) || rawEndMs <= rawStartMs) continue;
    const rawDurationMinutes = (rawEndMs - rawStartMs) / 60_000;
    if (rawDurationMinutes > 16 * 60) continue;

    const startMs = clipStartMs !== undefined ? Math.max(clipStartMs, rawStartMs) : rawStartMs;
    const endMs = clipEndMs !== undefined ? Math.min(clipEndMs, rawEndMs) : rawEndMs;
    if (endMs <= startMs) continue;

    const durationMinutes = (endMs - startMs) / 60_000;
    const fraction = (endMs - startMs) / (rawEndMs - rawStartMs);

    const deviceId = obs.deviceId ?? `legacy-${obs.source}-device`;
    const rawDomain = obs.kind === 'browser_foreground' && typeof obs.payload.domain === 'string' ? obs.payload.domain : '';
    const rawApp = typeof obs.payload.application === 'string' ? obs.payload.application.trim() : '';
    const explicitAppId = typeof obs.payload.appId === 'string' ? obs.payload.appId.trim() : '';

    const classification = rawDomain
      ? classifyDigitalDomain(rawDomain, deviceId, rules)
      : classifyDigitalApplication(rawApp || explicitAppId, deviceId, rules);

    if (classification.excluded || !classification.applicationId) continue;

    const hasExplicit = typeof obs.payload.interactiveSeconds === 'number' || typeof obs.payload.passiveSeconds === 'number';
    const interactiveMinutes = hasExplicit
      ? (Number(obs.payload.interactiveSeconds ?? 0) * fraction) / 60
      : (stateStr === 'active' ? durationMinutes : 0);
    const measuredMinutes = hasExplicit
      ? ((Number(obs.payload.interactiveSeconds ?? 0) + Number(obs.payload.passiveSeconds ?? 0)) * fraction) / 60
      : (stateStr === 'active' || stateStr === 'passive' ? durationMinutes : 0);

    const isBrowserSite = Boolean(rawDomain);
    const nativeBrowserId = isBrowserSite
      ? resolveNativeBrowserAppId(obs.payload.browser, rawApp)
      : normalizeDigitalApplication(rawApp || explicitAppId);

    const candidate: InternalCandidate = {
      id: obs.id,
      deviceId,
      deviceLabel: deviceLabelById.get(deviceId) ?? (obs.source === 'phone' ? 'Phone' : 'Computer'),
      source: obs.source === 'phone' ? 'phone' : 'desktop',
      appId: classification.applicationId,
      deviceAppKey: `${deviceId}:${classification.applicationId}`,
      appName: classification.applicationName,
      category: classification.category,
      startMs,
      endMs,
      durationMinutes,
      interactiveMinutes,
      measuredMinutes,
      isBrowserSite,
      nativeBrowserId,
    };

    if (isBrowserSite) rawBrowser.push(candidate);
    else rawNative.push(candidate);
  }

  // Coalesce immediately adjacent fragments (<= 5s gap) for the same canonical site/app
  const coalescedBrowser = coalesceCandidates(rawBrowser).filter((c) => c.durationMinutes >= minDurationMinutes);
  const coalescedNative = coalesceCandidates(rawNative).filter((c) => c.durationMinutes >= minDurationMinutes);

  // Subtract active browser site intervals from overlapping native browser process intervals (chrome, msedge, etc.)
  const result: CleanDigitalInterval[] = [];
  for (const site of coalescedBrowser) {
    result.push(stripInternal(site));
  }

  for (const native of coalescedNative) {
    if (!BROWSER_APP_IDS.has(native.nativeBrowserId)) {
      result.push(stripInternal(native));
      continue;
    }
    const overlappingSites = coalescedBrowser
      .filter((site) => site.deviceId === native.deviceId && (site.nativeBrowserId === native.nativeBrowserId || !site.nativeBrowserId))
      .map((site) => [site.startMs, site.endMs] as const);

    if (overlappingSites.length === 0) {
      result.push(stripInternal(native));
      continue;
    }

    const remainders = subtractTimeIntervals(native.startMs, native.endMs, overlappingSites);
    const originalSpan = Math.max(1, native.endMs - native.startMs);
    for (let idx = 0; idx < remainders.length; idx++) {
      const [fragStart, fragEnd] = remainders[idx];
      const fragMinutes = (fragEnd - fragStart) / 60_000;
      if (fragMinutes < minDurationMinutes) continue;
      const ratio = (fragEnd - fragStart) / originalSpan;
      result.push({
        ...stripInternal(native),
        id: idx === 0 ? native.id : `${native.id}:rem:${idx}`,
        startMs: fragStart,
        endMs: fragEnd,
        durationMinutes: fragMinutes,
        interactiveMinutes: native.interactiveMinutes * ratio,
        measuredMinutes: native.measuredMinutes * ratio,
      });
    }
  }

  return result.sort((a, b) => a.startMs - b.startMs);
}

function coalesceCandidates(items: InternalCandidate[]): InternalCandidate[] {
  const sorted = [...items].sort((a, b) => a.startMs - b.startMs);
  const merged: InternalCandidate[] = [];
  for (const item of sorted) {
    const prev = merged.at(-1);
    if (
      prev
      && prev.deviceId === item.deviceId
      && prev.appId === item.appId
      && prev.nativeBrowserId === item.nativeBrowserId
      && item.startMs - prev.endMs >= -1_000
      && item.startMs - prev.endMs <= 5_000
    ) {
      const nextEnd = Math.max(prev.endMs, item.endMs);
      prev.endMs = nextEnd;
      prev.durationMinutes = (nextEnd - prev.startMs) / 60_000;
      prev.interactiveMinutes += item.interactiveMinutes;
      prev.measuredMinutes += item.measuredMinutes;
      continue;
    }
    merged.push({ ...item });
  }
  return merged;
}

function resolveNativeBrowserAppId(browserPayload: unknown, rawApplication: string): string {
  const b = String(browserPayload ?? '').toLowerCase();
  if (b === 'edge') return 'msedge';
  if (BROWSER_APP_IDS.has(b)) return b;
  const normalizedApp = normalizeDigitalApplication(rawApplication);
  if (BROWSER_APP_IDS.has(normalizedApp)) return normalizedApp;
  return 'chrome';
}

function subtractTimeIntervals(start: number, end: number, cuts: readonly (readonly [number, number])[]): [number, number][] {
  let fragments: [number, number][] = [[start, end]];
  for (const [cutStart, cutEnd] of cuts) {
    fragments = fragments.flatMap(([fStart, fEnd]) => {
      if (cutEnd <= fStart || cutStart >= fEnd) return [[fStart, fEnd]];
      const next: [number, number][] = [];
      if (cutStart > fStart) next.push([fStart, Math.min(cutStart, fEnd)]);
      if (cutEnd < fEnd) next.push([Math.max(cutEnd, fStart), fEnd]);
      return next;
    });
  }
  return fragments;
}

function stripInternal(candidate: InternalCandidate): CleanDigitalInterval {
  const { nativeBrowserId: _nativeBrowserId, ...clean } = candidate;
  return clean;
}
