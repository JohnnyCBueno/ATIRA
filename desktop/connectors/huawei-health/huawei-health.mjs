import { createHash, randomBytes, randomUUID } from 'node:crypto';

const AUTHORIZE_URL = 'https://oauth-login.cloud.huawei.com/oauth2/v3/authorize';
const TOKEN_URL = 'https://oauth-login.cloud.huawei.com/oauth2/v3/token';
const HEALTH_API_URL = 'https://health-api.cloud.huawei.com/healthkit/v2';

export const minimumHealthScopes = [
  'https://www.huawei.com/healthkit/step.read',
  'https://www.huawei.com/healthkit/heartrate.read',
  'https://www.huawei.com/healthkit/sleep.read',
  'https://www.huawei.com/healthkit/activity.read',
];

export const optionalRouteScope = 'https://www.huawei.com/healthkit/location.read';

export class HuaweiHealthConnector {
  #configuration;
  #pendingState = null;
  #tokens = null;
  #metadata = emptyMetadata();
  #sessionStore;
  #fetch;
  #now;

  constructor(environment = process.env, { sessionStore = null, fetchImpl = fetch, now = () => Date.now() } = {}) {
    this.#configuration = readConfiguration(environment);
    this.#sessionStore = sessionStore;
    this.#fetch = fetchImpl;
    this.#now = now;
  }

  async initialize() {
    if (!this.#sessionStore) return;
    try {
      const session = await this.#sessionStore.load();
      if (!session || session.version !== 1) return;
      this.#tokens = normalizeStoredTokens(session.tokens);
      this.#metadata = { ...emptyMetadata(), ...session.metadata };
    } catch {
      this.#tokens = null;
      this.#metadata = { ...emptyMetadata(), lastError: 'Encrypted HUAWEI session could not be opened.' };
    }
  }

  status() {
    const configured = Boolean(this.#configuration.clientId && this.#configuration.clientSecret);
    const connected = Boolean(this.#tokens?.accessToken);
    return {
      configured,
      connected,
      connectionState: !configured ? 'setup_required' : connected ? 'connected' : 'authorization_required',
      requestedScopes: this.#configuration.scopes,
      routeScopeRequested: this.#configuration.scopes.includes(optionalRouteScope),
      tokenStorage: this.#sessionStore ? 'windows-dpapi-keyed-aes-256-gcm' : 'memory-only-development',
      expiresAt: this.#tokens?.expiresAt ? new Date(this.#tokens.expiresAt).toISOString() : null,
      lastAttemptedSyncAt: this.#metadata.lastAttemptedSyncAt,
      lastSuccessfulSyncAt: this.#metadata.lastSuccessfulSyncAt,
      lastImportedCount: this.#metadata.lastImportedCount,
      lastError: this.#metadata.lastError,
      detail: !configured
        ? 'Create an HUAWEI Developers app, enable Health Service Kit test scopes, then configure the client ID and secret locally.'
        : connected
          ? `HUAWEI Health is authorized${this.#sessionStore ? ' and its session is encrypted on this Windows device' : ' for this development session only'}.`
          : 'Developer credentials are configured; HUAWEI ID authorization is still required.',
    };
  }

  authorizationUrl() {
    if (!this.#configuration.clientId || !this.#configuration.clientSecret) throw new Error('HUAWEI Health developer credentials are not configured.');
    const state = randomBytes(24).toString('hex');
    const verifier = randomBytes(48).toString('base64url');
    this.#pendingState = { state, verifier, createdAt: this.#now() };
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const url = new URL(AUTHORIZE_URL);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('client_id', this.#configuration.clientId);
    url.searchParams.set('redirect_uri', this.#configuration.redirectUri);
    url.searchParams.set('scope', this.#configuration.scopes.join(' '));
    url.searchParams.set('state', state);
    url.searchParams.set('code_challenge', challenge);
    url.searchParams.set('code_challenge_method', 'S256');
    return url.toString();
  }

  async acceptAuthorizationCallback(parameters) {
    if (parameters.get('error')) throw new Error(`HUAWEI authorization was declined: ${parameters.get('error')}`);
    const code = parameters.get('code');
    const state = parameters.get('state');
    if (!code || !state || !this.#pendingState || state !== this.#pendingState.state) throw new Error('HUAWEI authorization state did not match.');
    if (this.#now() - this.#pendingState.createdAt > 10 * 60_000) throw new Error('HUAWEI authorization expired before completion.');
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: this.#configuration.clientId,
      client_secret: this.#configuration.clientSecret,
      redirect_uri: this.#configuration.redirectUri,
      code_verifier: this.#pendingState.verifier,
    });
    this.#tokens = await this.#exchangeToken(body);
    this.#metadata.lastError = null;
    this.#pendingState = null;
    await this.#persist();
  }

  async workoutObservations(days = 7) {
    this.#metadata.lastAttemptedSyncAt = new Date(this.#now()).toISOString();
    await this.#persist();
    const endTime = this.#now();
    const startTime = endTime - Math.min(30, Math.max(1, days)) * 86_400_000;
    const url = new URL(`${HEALTH_API_URL}/activityRecords`);
    url.searchParams.set('startTime', String(startTime));
    url.searchParams.set('endTime', String(endTime));
    try {
      const response = await this.#authorizedFetch(url);
      const payload = await safeJson(response);
      if (!response.ok) throw new Error(payload.error_description ?? 'HUAWEI Health workout retrieval failed.');
      const observations = normalizeWorkoutRecords(payload.activityRecord ?? []);
      this.#metadata = {
        ...this.#metadata,
        lastSuccessfulSyncAt: new Date(this.#now()).toISOString(),
        lastImportedCount: observations.length,
        lastError: null,
      };
      await this.#persist();
      return observations;
    } catch (error) {
      this.#metadata.lastError = safeErrorMessage(error);
      await this.#persist();
      throw error;
    }
  }

  async disconnect() {
    this.#pendingState = null;
    this.#tokens = null;
    this.#metadata = emptyMetadata();
    if (this.#sessionStore) await this.#sessionStore.clear();
    return this.status();
  }

  async #authorizedFetch(url) {
    await this.#ensureFreshAccessToken();
    let response = await this.#fetch(url, { headers: this.#authorizationHeaders() });
    if (response.status !== 401) return response;
    await this.#refreshAccessToken(true);
    response = await this.#fetch(url, { headers: this.#authorizationHeaders() });
    return response;
  }

  #authorizationHeaders() {
    return {
      Authorization: `Bearer ${this.#tokens.accessToken}`,
      'x-client-id': this.#configuration.clientId,
      'x-version': '1',
      'x-caller-trace-id': randomUUID(),
    };
  }

  async #ensureFreshAccessToken() {
    if (!this.#tokens?.accessToken) throw new Error('HUAWEI Health is not authorized.');
    if (this.#tokens.expiresAt - this.#now() > 60_000) return;
    await this.#refreshAccessToken();
  }

  async #refreshAccessToken(force = false) {
    if (!this.#tokens?.refreshToken) {
      if (force || !this.#tokens?.accessToken || this.#tokens.expiresAt <= this.#now() + 60_000) await this.disconnect();
      throw new Error('HUAWEI Health authorization expired. Reconnect it from You.');
    }
    const previousRefreshToken = this.#tokens.refreshToken;
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: previousRefreshToken,
      client_id: this.#configuration.clientId,
      client_secret: this.#configuration.clientSecret,
    });
    try {
      this.#tokens = await this.#exchangeToken(body, previousRefreshToken);
      await this.#persist();
    } catch (error) {
      if (error instanceof HuaweiTokenResponseError && [400, 401].includes(error.status)) await this.disconnect();
      throw error;
    }
  }

  async #exchangeToken(body, fallbackRefreshToken = null) {
    const response = await this.#fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    const payload = await safeJson(response);
    if (!response.ok || typeof payload.access_token !== 'string') {
      throw new HuaweiTokenResponseError(response.status, payload.error_description ?? 'HUAWEI did not issue an access token.');
    }
    return {
      accessToken: payload.access_token,
      refreshToken: typeof payload.refresh_token === 'string' ? payload.refresh_token : fallbackRefreshToken,
      expiresAt: this.#now() + Math.max(60, Number(payload.expires_in ?? 3600)) * 1000,
    };
  }

  async #persist() {
    if (!this.#sessionStore) return;
    if (!this.#tokens) {
      await this.#sessionStore.clear();
      return;
    }
    await this.#sessionStore.save({ version: 1, tokens: this.#tokens, metadata: this.#metadata });
  }
}

class HuaweiTokenResponseError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HuaweiTokenResponseError';
    this.status = status;
  }
}

export function readConfiguration(environment = {}) {
  const includeRoutes = environment.ATIRA_HUAWEI_INCLUDE_WORKOUT_ROUTES === 'true';
  return {
    clientId: environment.ATIRA_HUAWEI_CLIENT_ID?.trim() ?? '',
    clientSecret: environment.ATIRA_HUAWEI_CLIENT_SECRET?.trim() ?? '',
    redirectUri: environment.ATIRA_HUAWEI_REDIRECT_URI?.trim() || 'http://127.0.0.1:43123/oauth/huawei/callback',
    scopes: includeRoutes ? [...minimumHealthScopes, optionalRouteScope] : minimumHealthScopes,
  };
}

export function normalizeWorkoutRecords(records) {
  return records.flatMap((record) => {
    const startedAt = timestampToIso(record.startTime);
    const endedAt = timestampToIso(record.endTime);
    if (!startedAt || !endedAt) return [];
    const summary = Object.fromEntries((record.activitySummary?.dataSummary ?? []).flatMap((item) =>
      (item.value ?? []).map((value) => [value.fieldName, value.floatValue ?? value.integerValue ?? value.stringValue ?? null])));
    return [{
      id: `huawei-workout-${record.id ?? createHash('sha256').update(`${startedAt}|${endedAt}`).digest('hex').slice(0, 20)}`,
      source: 'health',
      kind: 'health_sample',
      startedAt,
      endedAt,
      capturedAt: new Date().toISOString(),
      quality: 0.94,
      payload: {
        provider: 'huawei_health',
        recordType: 'workout',
        activityType: Number(record.activityType ?? -1),
        calories: numericValue(summary.calories_total),
        averageHeartRate: numericValue(summary.avg),
        maximumHeartRate: numericValue(summary.max),
        minimumHeartRate: numericValue(summary.min),
        routeDetailsPresent: Array.isArray(record.details) && record.details.some((detail) => (detail.samplePoints ?? []).some((point) => point.dataTypeName === 'com.huawei.instantaneous.location.sample')),
      },
    }];
  });
}

function timestampToIso(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  const milliseconds = numeric > 10_000_000_000_000 ? numeric / 1_000_000 : numeric;
  const date = new Date(milliseconds);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function numericValue(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

function emptyMetadata() {
  return { lastAttemptedSyncAt: null, lastSuccessfulSyncAt: null, lastImportedCount: 0, lastError: null };
}

function normalizeStoredTokens(tokens) {
  if (!tokens || typeof tokens.accessToken !== 'string' || !Number.isFinite(Number(tokens.expiresAt))) return null;
  return {
    accessToken: tokens.accessToken,
    refreshToken: typeof tokens.refreshToken === 'string' ? tokens.refreshToken : null,
    expiresAt: Number(tokens.expiresAt),
  };
}

async function safeJson(response) {
  try { return await response.json(); } catch { return {}; }
}

function safeErrorMessage(error) {
  const message = error instanceof Error ? error.message : 'HUAWEI Health synchronization failed.';
  return message.replace(/Bearer\s+[A-Za-z0-9._~-]+/gi, 'Bearer [redacted]').slice(0, 240);
}
