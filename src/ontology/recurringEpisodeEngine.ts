import { RecurringEpisodeCluster, ReconstructedEpisode } from './contracts';
import { derivePolicyEnvelope } from './policy';
import { daysInclusive, stableHash } from './utils';

export interface RecurringClusterOptions {
  minimumOccurrences: number;
  minimumHistoryDays: number;
}

export const defaultRecurringClusterOptions: RecurringClusterOptions = {
  minimumOccurrences: 3,
  minimumHistoryDays: 7,
};

export function clusterRecurringEpisodes(
  episodes: ReconstructedEpisode[],
  options: RecurringClusterOptions = defaultRecurringClusterOptions,
): RecurringEpisodeCluster[] {
  const grouped = new Map<string, ReconstructedEpisode[]>();
  for (const episode of episodes) {
    const current = grouped.get(episode.comparableKey) ?? [];
    current.push(episode);
    grouped.set(episode.comparableKey, current);
  }

  return [...grouped.entries()].flatMap(([comparableKey, members]) => {
    const sorted = [...members].sort((left, right) => left.startedAt.localeCompare(right.startedAt));
    const historyDayCount = daysInclusive(sorted[0].startedAt, sorted.at(-1)!.startedAt);
    if (sorted.length < options.minimumOccurrences || historyDayCount < options.minimumHistoryDays) return [];
    const variants = new Map<string, ReconstructedEpisode[]>();
    for (const member of sorted) {
      const existing = variants.get(member.variantKey) ?? [];
      existing.push(member);
      variants.set(member.variantKey, existing);
    }
    return [{
      id: `cluster:${stableHash(comparableKey)}`,
      comparableKey,
      label: recurringLabel(sorted[0]),
      episodeIds: sorted.map((item) => item.id),
      occurrenceCount: sorted.length,
      firstOccurrenceAt: sorted[0].startedAt,
      lastOccurrenceAt: sorted.at(-1)!.endedAt,
      historyDayCount,
      variants: [...variants.entries()].map(([key, variantEpisodes]) => ({
        key,
        label: titleCase(key),
        episodeIds: variantEpisodes.map((item) => item.id),
        occurrenceCount: variantEpisodes.length,
      })).sort((left, right) => left.key.localeCompare(right.key)),
      policy: derivePolicyEnvelope(sorted.map((item) => item.policy)),
    } satisfies RecurringEpisodeCluster];
  }).sort((left, right) => left.firstOccurrenceAt.localeCompare(right.firstOccurrenceAt));
}

function recurringLabel(episode: ReconstructedEpisode) {
  return episode.kind === 'meeting' ? `Recurring ${episode.label} session` : `Recurring ${episode.label}`;
}

function titleCase(value: string) {
  return value.replace(/[-_]/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}
