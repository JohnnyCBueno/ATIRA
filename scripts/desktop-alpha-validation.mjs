// Read-only checks of the installed alpha. Private snapshots stay in ignored desktop/data.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stateDirectory = path.join(projectRoot, 'desktop/data/validation/alpha-1.0.11');
const expectedVersion = '1.0.11';

export function inspectIntervals(observations, since, now = Date.now()) {
  const seen = new Set();
  const issues = [];
  const stateSeconds = { active: 0, idle: 0, locked: 0, unknown: 0 };
  const intervals = [];
  const applications = new Set();
  for (const item of observations) {
    if (seen.has(item.id)) issues.push({ type: 'duplicate_id', id: item.id });
    seen.add(item.id);
    if (item.kind !== 'desktop_foreground') continue;
    const start = Date.parse(item.startedAt);
    const end = Date.parse(item.endedAt);
    if (end <= since) continue;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || end > now + 10_000) {
      issues.push({ type: 'invalid_interval', id: item.id });
      continue;
    }
    const seconds = Math.max(0, (end - Math.max(start, since)) / 1000);
    const state = item.payload?.activityState ?? 'unknown';
    if (!(state in stateSeconds)) issues.push({ type: 'invalid_state', id: item.id });
    else stateSeconds[state] += seconds;
    if (state === 'active') {
      if (item.payload?.application) applications.add(item.payload.application);
      if (end - start > 90_000) issues.push({ type: 'oversized_active_checkpoint', id: item.id });
    } else if (item.payload?.application) {
      issues.push({ type: 'inactive_has_application', id: item.id });
    }
    if (item.payload?.sampleContinuity !== 'verified') issues.push({ type: 'unverified_continuity', id: item.id });
    intervals.push({ start: Math.max(start, since), end, state });
  }
  intervals.sort((a, b) => a.start - b.start);
  let lastEnd = since;
  let missingSeconds = 0;
  let nightInactiveSeconds = 0;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const hourFormat = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' });
  for (const interval of intervals) {
    if (interval.start < lastEnd - 1000) issues.push({ type: 'overlapping_desktop_intervals' });
    missingSeconds += Math.max(0, (interval.start - lastEnd) / 1000);
    lastEnd = Math.max(lastEnd, interval.end);
    // Integrate in at most one-minute chunks; do not count an interval outside night hours.
    if (interval.state === 'idle' || interval.state === 'locked') {
      for (let tick = interval.start; tick < interval.end; tick += 60_000) {
        const chunkEnd = Math.min(interval.end, tick + 60_000);
        const hour = Number(hourFormat.format(new Date((tick + chunkEnd) / 2)));
        if (hour >= 22 || hour < 7) nightInactiveSeconds += (chunkEnd - tick) / 1000;
      }
    }
  }
  return { stateSeconds, intervalCount: intervals.length, applicationCount: applications.size,
    missingSeconds, nightInactiveSeconds, timezone: zone, issues };
}

async function readJson(filePath) {
  try { return JSON.parse(await readFile(filePath, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

async function requestCollector(pathname, token) {
  const response = await fetch(`http://127.0.0.1:43123${pathname}`, {
    headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`Collector read returned ${response.status}.`);
  return response.json();
}

export async function collectEvidence() {
  // Keep the transient control token in memory only; never print process command lines.
  const processes = JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-Command',
    "@(Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'ATIRA.exe' } | Select-Object ProcessId,ParentProcessId,ExecutablePath,CommandLine) | ConvertTo-Json -Depth 3"],
  { encoding: 'utf8', windowsHide: true }) || '[]');
  const collectors = processes.filter((item) => /--control-token\s+/.test(item.CommandLine ?? ''));
  if (collectors.length !== 1) throw new Error(`Expected one installed collector; found ${collectors.length}.`);
  const collector = collectors[0];
  const token = collector.CommandLine.match(/--control-token\s+(\S+)/)?.[1];
  const appDirectory = path.dirname(collector.ExecutablePath);
  const metadata = JSON.parse(await readFile(path.join(appDirectory, 'resources/app/package.json'), 'utf8'));
  const health = await requestCollector('/health', token);
  const observations = [];
  let cursor = 0;
  for (let page = 0; page < 100; page++) {
    const batch = await requestCollector(`/observations?limit=2000&cursor=${cursor}`, token);
    observations.push(...batch.observations);
    if (batch.nextCursor == null) return { version: metadata.version, collectorPid: collector.ProcessId,
      appPid: collector.ParentProcessId, appDirectory, health, observations };
    if (batch.nextCursor <= cursor) throw new Error('Collector pagination did not advance.');
    cursor = batch.nextCursor;
  }
  throw new Error('Observation volume exceeds this bounded validation; incomplete reads are not a pass.');
}

async function main() {
  await mkdir(stateDirectory, { recursive: true });
  const mode = process.argv[2] ?? '--check';
  const evidence = await collectEvidence();
  const now = Date.now();
  const timestamp = new Date(now).toISOString();
  const baselinePath = path.join(stateDirectory, 'baseline.json');
  const preUpgradePath = path.join(stateDirectory, 'pre-upgrade.json');
  const ids = evidence.observations.map((item) => item.id);
  if (mode === '--before-update') {
    if (await readJson(preUpgradePath)) throw new Error('Pre-upgrade snapshot already exists; preserving it.');
    await writeFile(preUpgradePath, JSON.stringify({ checkedAt: timestamp, version: evidence.version,
      collectorPid: evidence.collectorPid, appPid: evidence.appPid, collectorStartedAt: evidence.health.startedAt, ids }), { flag: 'wx' });
    console.log(JSON.stringify({ savedPreUpgrade: true, version: evidence.version, observationCount: ids.length }));
    return;
  }
  if (evidence.version !== expectedVersion) throw new Error(`Installed collector is ${evidence.version}, not ${expectedVersion}; restart is still required.`);
  let baseline = await readJson(baselinePath);
  if (mode === '--start') {
    if (baseline) throw new Error('Validation baseline already exists; will not reset the clock.');
    baseline = { startedAt: timestamp, collectorPid: evidence.collectorPid, appPid: evidence.appPid,
      collectorStartedAt: evidence.health.startedAt, ids };
    await writeFile(baselinePath, JSON.stringify(baseline), { flag: 'wx' });
  }
  if (!baseline) throw new Error('Start the installed-build validation with --start first.');
  const preUpgrade = await readJson(preUpgradePath);
  const retainedIds = new Set(ids);
  const missingHistoricIds = (preUpgrade?.ids ?? baseline.ids).filter((id) => !retainedIds.has(id)).length;
  const since = Date.parse(baseline.startedAt);
  const profile = inspectIntervals(evidence.observations, since, now);
  const sampleAgeSeconds = (now - Date.parse(evidence.health.currentSession?.lastSampleAt ?? '')) / 1000;
  const healthy = evidence.health.samplerRunning === true && sampleAgeSeconds >= -10 && sampleAgeSeconds < 20
    && !evidence.health.storage?.lastError && evidence.health.storage?.damagedRecordCount === 0;
  const elapsedHours = (now - since) / 3_600_000;
  const report = {
    checkedAt: timestamp, startedAt: baseline.startedAt, version: evidence.version,
    installation: evidence.appDirectory, elapsedHours, healthy,
    samplerRunning: evidence.health.samplerRunning, sampleAgeSeconds,
    currentActivityState: evidence.health.currentSession?.state, storage: evidence.health.storage,
    history: { beforeCount: (preUpgrade?.ids ?? baseline.ids).length, currentCount: ids.length, missingHistoricIds },
    checkpoints: {
      restartObserved: evidence.collectorPid !== (preUpgrade?.collectorPid ?? baseline.collectorPid)
        && evidence.health.startedAt !== (preUpgrade?.collectorStartedAt ?? baseline.collectorStartedAt)
        || Boolean(preUpgrade && preUpgrade.version !== evidence.version
          && Date.parse(evidence.health.startedAt) > Date.parse(preUpgrade.checkedAt)),
      realDay: elapsedHours >= 24 && profile.stateSeconds.active >= 1800 && profile.applicationCount >= 2,
      overnightInactivity: profile.nightInactiveSeconds >= 1800,
    }, ...profile,
    interpretation: 'Idle/locked evidence is not work. Missing time is unobserved, never an inactivity pass. This is not independent ground truth for every action.',
  };
  const filename = `${timestamp.replaceAll(':', '-')}.json`;
  await writeFile(path.join(stateDirectory, filename), JSON.stringify(report, null, 2));
  await writeFile(path.join(stateDirectory, 'latest.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!healthy || missingHistoricIds || profile.issues.length) process.exitCode = 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(`Validation unavailable: ${error.message}`); process.exitCode = 1; });
}
