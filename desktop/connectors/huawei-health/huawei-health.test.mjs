import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { HuaweiHealthConnector, normalizeWorkoutRecords, optionalRouteScope, readConfiguration } from './huawei-health.mjs';
import { HuaweiHealthSessionStore } from './encrypted-session-store.mjs';

const environment = { ATIRA_HUAWEI_CLIENT_ID: 'client', ATIRA_HUAWEI_CLIENT_SECRET: 'private-secret' };

describe('HUAWEI Health connector', () => {
  it('does not expose a client secret in the authorization URL', () => {
    const connector = new HuaweiHealthConnector(environment);
    const url = connector.authorizationUrl();
    assert.match(url, /client_id=client/);
    assert.doesNotMatch(url, /private-secret/);
    assert.match(url, /code_challenge=/);
  });

  it('requests workout routes only by explicit configuration', () => {
    assert.equal(readConfiguration({}).scopes.includes(optionalRouteScope), false);
    assert.equal(readConfiguration({ ATIRA_HUAWEI_INCLUDE_WORKOUT_ROUTES: 'true' }).scopes.includes(optionalRouteScope), true);
  });

  it('normalizes a workout without claiming a route that is absent', () => {
    const [observation] = normalizeWorkoutRecords([{
      id: 'run-1', startTime: 1_784_608_200_000, endTime: 1_784_611_800_000, activityType: 1,
      activitySummary: { dataSummary: [{ value: [{ fieldName: 'calories_total', floatValue: 412 }] }] },
      details: [],
    }]);
    assert.equal(observation.id, 'huawei-workout-run-1');
    assert.equal(observation.payload.calories, 412);
    assert.equal(observation.payload.routeDetailsPresent, false);
  });

  it('persists tokens only as encrypted data and restores the connection', async () => {
    const { store, filePath } = await testStore();
    await store.save({
      version: 1,
      tokens: { accessToken: 'access-secret', refreshToken: 'refresh-secret', expiresAt: Date.now() + 3_600_000 },
      metadata: { lastSuccessfulSyncAt: null, lastAttemptedSyncAt: null, lastImportedCount: 0, lastError: null },
    });
    const raw = await readFile(filePath, 'utf8');
    assert.equal(raw.includes('access-secret'), false);
    assert.equal(raw.includes('refresh-secret'), false);

    const connector = new HuaweiHealthConnector(environment, { sessionStore: store });
    await connector.initialize();
    const status = connector.status();
    assert.equal(status.connected, true);
    assert.equal(status.tokenStorage, 'windows-dpapi-keyed-aes-256-gcm');
    assert.equal(JSON.stringify(status).includes('access-secret'), false);
  });

  it('refreshes an expired access token before retrieving workouts', async () => {
    const { store } = await testStore();
    const now = 1_800_000_000_000;
    await store.save({
      version: 1,
      tokens: { accessToken: 'expired', refreshToken: 'keep-refresh', expiresAt: now - 1 },
      metadata: {},
    });
    const requests = [];
    const connector = new HuaweiHealthConnector(environment, {
      sessionStore: store,
      now: () => now,
      fetchImpl: async (url, options) => {
        requests.push({ url: String(url), options });
        if (String(url).includes('/oauth2/v3/token')) {
          return jsonResponse({ access_token: 'fresh', expires_in: 3600 });
        }
        assert.equal(options.headers.Authorization, 'Bearer fresh');
        return jsonResponse({ activityRecord: [] });
      },
    });
    await connector.initialize();
    assert.deepEqual(await connector.workoutObservations(), []);
    assert.equal(requests.length, 2);
    assert.match(String(requests[0].options.body), /grant_type=refresh_token/);
    assert.match(String(requests[0].options.body), /refresh_token=keep-refresh/);
    assert.equal(connector.status().lastImportedCount, 0);
    assert.equal(connector.status().lastError, null);
  });

  it('refreshes and retries once when Huawei rejects a current access token', async () => {
    const { store } = await testStore();
    const now = 1_800_000_000_000;
    await store.save({ version: 1, tokens: { accessToken: 'old', refreshToken: 'refresh', expiresAt: now + 3_600_000 }, metadata: {} });
    let healthRequests = 0;
    const connector = new HuaweiHealthConnector(environment, {
      sessionStore: store,
      now: () => now,
      fetchImpl: async (url, options) => {
        if (String(url).includes('/oauth2/v3/token')) return jsonResponse({ access_token: 'new', refresh_token: 'rotated', expires_in: 3600 });
        healthRequests += 1;
        if (healthRequests === 1) return jsonResponse({ error_description: 'expired' }, 401);
        assert.equal(options.headers.Authorization, 'Bearer new');
        return jsonResponse({ activityRecord: [] });
      },
    });
    await connector.initialize();
    await connector.workoutObservations();
    assert.equal(healthRequests, 2);
  });

  it('disconnects locally without retaining the encrypted authorization session', async () => {
    const { store } = await testStore();
    await store.save({ version: 1, tokens: { accessToken: 'access', refreshToken: 'refresh', expiresAt: Date.now() + 3_600_000 }, metadata: {} });
    const connector = new HuaweiHealthConnector(environment, { sessionStore: store });
    await connector.initialize();
    await connector.disconnect();
    assert.equal(connector.status().connected, false);
    assert.equal(await store.load(), null);
  });

  it('requires reconnection and erases dead tokens after an invalid refresh response', async () => {
    const { store } = await testStore();
    const now = 1_800_000_000_000;
    await store.save({ version: 1, tokens: { accessToken: 'expired', refreshToken: 'invalid', expiresAt: now - 1 }, metadata: {} });
    const connector = new HuaweiHealthConnector(environment, {
      sessionStore: store,
      now: () => now,
      fetchImpl: async () => jsonResponse({ error_description: 'invalid grant' }, 400),
    });
    await connector.initialize();
    await assert.rejects(() => connector.workoutObservations(), /invalid grant/);
    assert.equal(connector.status().connected, false);
    assert.equal(await store.load(), null);
  });
});

async function testStore() {
  const directory = await mkdtemp(path.join(tmpdir(), 'atira-huawei-session-'));
  const filePath = path.join(directory, 'session.atira');
  return { filePath, store: new HuaweiHealthSessionStore({ filePath, encryptionKey: Buffer.from('ef'.repeat(32), 'hex') }) };
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
}
