import { describe, expect, it } from 'vitest';
import type { DeviceRecord, RawObservation } from '../data/contracts';
import {
  canonicalizeDigitalDomain,
  classifyDigitalApplication,
  classifyDigitalDomain,
  isBrowserNoiseDomain,
} from './digitalActivityClassifier';
import { extractCleanDigitalIntervals } from './digitalIntervalExtractor';

const devices: DeviceRecord[] = [
  { id: 'pc', label: 'Windows laptop', platform: 'windows', deviceClass: 'computer', createdAt: '', updatedAt: '' },
];

describe('digitalActivityClassifier & Chrome domain refinement', () => {
  it('labels recognized everyday websites with clean human names instead of raw .com domains', () => {
    const cases: [string, string][] = [
      ['youtube.com', 'YouTube'],
      ['www.youtube.com', 'YouTube'],
      ['m.youtube.com', 'YouTube'],
      ['music.youtube.com', 'YouTube Music'],
      ['chatgpt.com', 'ChatGPT'],
      ['chat.openai.com', 'ChatGPT'],
      ['github.com', 'GitHub'],
      ['reddit.com', 'Reddit'],
      ['old.reddit.com', 'Reddit'],
      ['x.com', 'X'],
      ['twitter.com', 'X'],
      ['instagram.com', 'Instagram'],
      ['mail.google.com', 'Gmail'],
      ['docs.google.com', 'Google Docs'],
      ['google.co.uk', 'Google Search'],
      ['amazon.co.uk', 'Amazon'],
      ['bbc.co.uk', 'BBC'],
      ['en.wikipedia.org', 'Wikipedia'],
      ['web.whatsapp.com', 'WhatsApp'],
      ['open.spotify.com', 'Spotify'],
      ['figma.com', 'Figma'],
      ['docs.expo.dev', 'Expo Docs'],
    ];

    for (const [domain, expected] of cases) {
      const result = classifyDigitalDomain(domain, 'pc', []);
      expect(result.excluded).toBe(false);
      expect(result.applicationName).toBe(expected);
    }
  });

  it('keeps unfamiliar websites honest as clean bare domains without fabricating names', () => {
    expect(classifyDigitalDomain('www.my-obscure-portal.io', 'pc', [])).toMatchObject({
      applicationId: 'web:my-obscure-portal.io',
      applicationName: 'my-obscure-portal.io',
      excluded: false,
    });
    expect(classifyDigitalDomain('localrowingclub.org.uk', 'pc', [])).toMatchObject({
      applicationId: 'web:localrowingclub.org.uk',
      applicationName: 'localrowingclub.org.uk',
      excluded: false,
    });
  });

  it('consolidates mobile and regional variants onto one canonical site id', () => {
    expect(canonicalizeDigitalDomain('m.youtube.com')).toBe('youtube.com');
    expect(canonicalizeDigitalDomain('amazon.co.uk')).toBe('amazon.com');
    expect(canonicalizeDigitalDomain('old.reddit.com')).toBe('reddit.com');
    expect(canonicalizeDigitalDomain('en.wikipedia.org')).toBe('wikipedia.org');
    expect(canonicalizeDigitalDomain('twitter.com')).toBe('x.com');
  });

  it('filters transient auth/SSO/consent redirects unless explicitly overridden by a user rule', () => {
    expect(isBrowserNoiseDomain('accounts.google.com')).toBe(true);
    expect(isBrowserNoiseDomain('login.microsoftonline.com')).toBe(true);
    expect(isBrowserNoiseDomain('acme.auth0.com')).toBe(true);
    expect(classifyDigitalDomain('accounts.google.com', 'pc', []).excluded).toBe(true);
  });

  it('formats native Windows apps cleanly', () => {
    expect(classifyDigitalApplication('Code.exe', 'pc', []).applicationName).toBe('VS Code');
    expect(classifyDigitalApplication('winword.exe', 'pc', []).applicationName).toBe('Microsoft Word');
    expect(classifyDigitalApplication('chrome.exe', 'pc', []).applicationName).toBe('Google Chrome');
    expect(classifyDigitalApplication('spotify.exe', 'pc', []).applicationName).toBe('Spotify');
  });

  it('subtracts active Chrome site intervals from overlapping chrome.exe so time is never double-counted', () => {
    const observations: RawObservation[] = [
      {
        id: 'chrome-1',
        deviceId: 'pc',
        source: 'desktop',
        kind: 'desktop_foreground',
        startedAt: '2026-12-08T10:00:00.000Z',
        endedAt: '2026-12-08T11:00:00.000Z',
        capturedAt: '2026-12-08T11:00:00.000Z',
        quality: 1,
        payload: { application: 'chrome.exe', activityState: 'active' },
      },
      {
        id: 'yt-1',
        deviceId: 'pc',
        source: 'desktop',
        kind: 'browser_foreground',
        startedAt: '2026-12-08T10:10:00.000Z',
        endedAt: '2026-12-08T10:40:00.000Z',
        capturedAt: '2026-12-08T10:40:00.000Z',
        quality: 1,
        payload: { application: 'chrome', browser: 'chrome', domain: 'www.youtube.com', activityState: 'active' },
      },
      {
        id: 'auth-1',
        deviceId: 'pc',
        source: 'desktop',
        kind: 'browser_foreground',
        startedAt: '2026-12-08T10:41:00.000Z',
        endedAt: '2026-12-08T10:42:00.000Z',
        capturedAt: '2026-12-08T10:42:00.000Z',
        quality: 1,
        payload: { application: 'chrome', browser: 'chrome', domain: 'accounts.google.com', activityState: 'active' },
      },
    ];

    const clean = extractCleanDigitalIntervals(observations, devices, []);
    const totalMinutes = clean.reduce((sum, item) => sum + item.durationMinutes, 0);
    // 60m total Chrome span: 30m attributed to YouTube + 30m remainder in Google Chrome (auth redirect excluded)
    expect(Math.round(totalMinutes)).toBe(60);
    expect(clean.find((i) => i.appId === 'web:youtube.com')).toMatchObject({
      appName: 'YouTube',
      durationMinutes: 30,
    });
    expect(clean.filter((i) => i.appId === 'chrome').reduce((s, i) => s + i.durationMinutes, 0)).toBe(30);
    expect(clean.find((i) => i.appId.includes('accounts.google.com'))).toBeUndefined();
  });
});
