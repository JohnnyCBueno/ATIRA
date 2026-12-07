import { NormalizedEvidence } from '../triangulation/contracts';
import { EpisodeKind, ReconstructedEpisode } from './contracts';
import { derivePolicyEnvelope } from './policy';
import { round, secondsBetween, stableHash, unique } from './utils';

export interface EpisodeEngineOptions {
  minimumDigitalSeconds: number;
  minimumMovementSeconds: number;
}

export const defaultEpisodeEngineOptions: EpisodeEngineOptions = {
  minimumDigitalSeconds: 60,
  minimumMovementSeconds: 120,
};

export function reconstructEpisodes(
  evidence: NormalizedEvidence[],
  options: EpisodeEngineOptions = defaultEpisodeEngineOptions,
): ReconstructedEpisode[] {
  return evidence.flatMap((item) => {
    if (item.source === 'user') return [];
    const durationSeconds = secondsBetween(item.startedAt, item.endedAt);
    const kind = episodeKind(item);
    if (!kind) return [];
    if (kind === 'digital_session' || kind === 'meeting') {
      if (durationSeconds < options.minimumDigitalSeconds) return [];
    }
    if (kind === 'movement' && durationSeconds < options.minimumMovementSeconds) return [];

    const label = episodeLabel(item, kind);
    const comparableKey = explicitString(item.attributes.comparableKey)
      ?? explicitString(item.attributes.recurringKey)
      ?? inferredComparableKey(item, kind, durationSeconds);
    const variantKey = explicitString(item.attributes.variantKey)
      ?? weekdayKey(item.startedAt);
    const id = `episode:${stableHash(`${item.id}|${kind}|${item.startedAt}|${item.endedAt}`)}`;

    return [{
      id,
      kind,
      label,
      startedAt: item.startedAt,
      endedAt: item.endedAt,
      durationSeconds: round(durationSeconds, 0),
      source: item.source,
      sources: unique(item.lineageSources).sort(),
      deviceIds: item.deviceId ? [item.deviceId] : [],
      evidenceIds: [item.id],
      observationIds: item.observationIds,
      attributes: { ...item.attributes },
      comparableKey,
      variantKey,
      policy: derivePolicyEnvelope([item]),
    } satisfies ReconstructedEpisode];
  }).sort((left, right) => left.startedAt.localeCompare(right.startedAt));
}

function episodeKind(item: NormalizedEvidence): EpisodeKind | null {
  const explicit = explicitString(item.attributes.episodeKind);
  if (explicit && ['digital_session', 'meeting', 'workout', 'sleep', 'movement', 'place_visit', 'other'].includes(explicit)) {
    return explicit as EpisodeKind;
  }
  if (item.factType === 'digital_active') return isMeetingActivity(item) ? 'meeting' : 'digital_session';
  if (item.factType === 'workout') return 'workout';
  if (item.factType === 'sleep') return 'sleep';
  if (item.factType === 'movement') return 'movement';
  if (item.factType === 'place_presence') return 'place_visit';
  return null;
}

function isMeetingActivity(item: NormalizedEvidence) {
  if (item.attributes.isMeeting === true) return true;
  const application = activityName(item).toLowerCase();
  return ['teams', 'zoom', 'webex', 'google meet', 'facetime'].some((name) => application.includes(name));
}

function episodeLabel(item: NormalizedEvidence, kind: EpisodeKind) {
  const explicit = explicitString(item.attributes.label)
    ?? explicitString(item.attributes.alias)
    ?? explicitString(item.attributes.applicationName)
    ?? explicitString(item.attributes.application);
  if (explicit) return explicit;
  const labels: Record<EpisodeKind, string> = {
    digital_session: 'Digital activity',
    meeting: 'Online meeting',
    workout: 'Workout',
    sleep: 'Sleep',
    movement: 'Movement',
    place_visit: 'Place visit',
    other: 'Observed episode',
  };
  return labels[kind];
}

function inferredComparableKey(item: NormalizedEvidence, kind: EpisodeKind, durationSeconds: number) {
  const activity = normalizeKey(activityName(item) || kind);
  if (kind === 'meeting') {
    const durationBucket = Math.max(15, Math.round(durationSeconds / 900) * 15);
    const startHour = new Date(item.startedAt).getUTCHours();
    return `meeting:${activity}:${durationBucket}m:${startHour}`;
  }
  if (kind === 'digital_session') return `digital:${activity}`;
  if (kind === 'place_visit') return `place:${normalizeKey(String(item.attributes.placeId ?? item.attributes.placeKind ?? 'unknown'))}`;
  return `${kind}:${activity}`;
}

function activityName(item: NormalizedEvidence) {
  return String(
    item.attributes.applicationName
    ?? item.attributes.application
    ?? item.attributes.browserDomain
    ?? item.attributes.metric
    ?? '',
  );
}

function weekdayKey(value: string) {
  return new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' }).format(new Date(value)).toLowerCase();
}

function normalizeKey(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'unknown';
}

function explicitString(value: unknown) {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}
