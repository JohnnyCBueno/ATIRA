export function stableHash(value: string) {
  let hash = 2_166_136_261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return (hash >>> 0).toString(36);
}

export function clamp(value: number) {
  return Math.max(0, Math.min(1, value));
}

export function round(value: number, places = 2) {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

export function secondsBetween(startedAt: string, endedAt: string) {
  return Math.max(0, (Date.parse(endedAt) - Date.parse(startedAt)) / 1_000);
}

export function overlapSeconds(
  leftStartedAt: string,
  leftEndedAt: string,
  rightStartedAt: string,
  rightEndedAt: string,
) {
  return Math.max(0, (
    Math.min(Date.parse(leftEndedAt), Date.parse(rightEndedAt))
    - Math.max(Date.parse(leftStartedAt), Date.parse(rightStartedAt))
  ) / 1_000);
}

export function daysInclusive(first: string, last: string) {
  const start = Date.parse(`${first.slice(0, 10)}T00:00:00.000Z`);
  const end = Date.parse(`${last.slice(0, 10)}T00:00:00.000Z`);
  return Number.isFinite(start) && Number.isFinite(end)
    ? Math.floor((end - start) / 86_400_000) + 1
    : 0;
}

export function median(values: number[]) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

export function unique<T>(values: T[]) {
  return [...new Set(values)];
}
