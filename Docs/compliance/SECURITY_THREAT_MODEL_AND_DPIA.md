# ATIRA Security Threat Model & Data Protection Impact Assessment (DPIA)

**Document Version:** 1.0  
**Scope:** ATIRA Desktop (Windows Electron + Collector + Browser Extension), Cross-Device Sync (Protocol v2), Local Storage, and Mobile (iOS / Android)  
**Regulatory Reference:** UK GDPR / EU GDPR Article 35 (Special Category Health + Location Data)

---

## 1. System Data Flow Overview

```mermaid
flowchart LR
  Win["Windows Sampler\n(process name + idle only)"] --> Col["Local Collector\n127.0.0.1:43123\n(Host + Origin + Bearer Auth)"]
  Ext["Browser Extension\n(bare domain + audible only)"] -->|"Bearer token + extension Origin"| Col
  Col -->|"DPAPI + AES-256-GCM"| ColStore[("observations.atira\n(device-local)")]
  Col -->|"IPC bridge (exact-origin)"| App["ATIRA Electron Renderer\n(sandbox + contextIsolation + CSP)"]
  App -->|"DPAPI + AES-256-GCM"| RepoStore[("repository.atira\n(device-local)")]
  Mobile["iPhone / Android\n(HealthKit + Location + FamilyControls)"] -->|"SQLCipher + Keychain"| MobileStore[("atira.db\n(device-local)")]
  App <-->|"Protocol v2\nAES-256-GCM + HKDF"| Mobile
```

**Key architectural guarantee:** No central server receives user observations, locations, health metrics, or browsing history in the default local-first architecture.

---

## 2. Threat Model & Implemented Controls

| # | Threat Vector | Impact | Implemented Control in Codebase | Verification |
|---|---|---|---|---|
| **T1** | **DNS Rebinding against `127.0.0.1:43123`** (malicious website rebinds `evil.com` → `127.0.0.1` to read `/observations` or call `/control/*`) | High | Strict `Host` header allowlist (`127.0.0.1:43123`, `localhost:43123`, `[::1]:43123` only) + strict `Origin` allowlist + per-launch random 256-bit Bearer `controlToken` (`timingSafeEqual`). | `desktop/collector/collector-security.test.mjs`, `desktop/collector/collector.mjs` |
| **T2** | **Malicious website CSRF / Cross-Origin probe** | High | Rejects unknown `Origin` headers with `403`, sets `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`. | `desktop/collector/collector-security.test.mjs` |
| **T3** | **Brute-forcing 6-char browser pairing code** | Medium | One-time 5-minute expiring code stored hashed + sliding-window rate limiter (max 5 failed attempts / 5 min → `429 Too Many Requests`). | `desktop/collector/browser-pairing.test.mjs`, `desktop/collector/collector-security.test.mjs` |
| **T4** | **Electron Renderer XSS → Arbitrary Code Execution (RCE)** | Critical | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, `allowRunningInsecureContent: false`, strict CSP (`script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`), exact-origin IPC validation (`sender === mainWindow.webContents && senderFrame === mainFrame`), strict `https://`-only external links, unsolicited browser permissions denied. | `desktop/app/bridge-policy.test.mjs`, `desktop/app/main.mjs` |
| **T5** | **Local disk theft / plaintext inspection of user history** | High | Windows repository & collector logs encrypted with **AES-256-GCM** using Windows **DPAPI** (`safeStorage`); mobile SQLite encrypted with **SQLCipher** + **Keychain/Keystore**. | `desktop/app/encrypted-repository.test.mjs`, `desktop/collector/encrypted-observation-store.test.mjs` |
| **T6** | **Sync file tampering, replay, or wrong-peer injection** | High | Protocol v2 authenticated **AES-256-GCM** with HKDF-derived keys, fresh random nonces, monotonic persisted sequence numbers, recipient identity binding, revocation tombstones, and private-field stripping. | `desktop/app/device-sync-protocol.test.mjs`, `desktop/app/device-sync-service.test.mjs` |
| **T7** | **Accidental leakage of sensitive content (URLs, titles, screenshots)** | High | Window titles off by default; browser extension reads only `url.hostname` (no paths/queries/titles), ignores Incognito & `localhost`; auth/SSO domains filtered; zero screenshots/keystrokes. | `desktop/browser-extension/service-worker.test.mjs`, `src/reconstruction/digitalActivityClassifier.test.ts` |
| **T8** | **Backup compromise / weak password encryption** | Medium | `.atira-backup` archives use Web Crypto **PBKDF2-HMAC-SHA256** (310,000 iterations, random 16-byte salt) + **AES-256-GCM** (random 12-byte IV); minimum 8-char passphrase; fails closed on wrong passphrase or bit-flip. | `src/data/privacyExport.test.ts` |
| **T9** | **Dev/test artifacts shipping in production builds** | Medium | Dev 3-pillar preview strictly gated behind `isDevPreviewAvailable()` (`__DEV__`); Forge packaging boundary test verifies zero dev history, credentials, or tests enter packaged artifacts; DevTools shortcuts blocked when `!isDevelopment`. | `desktop/app/package-boundary.test.mjs` |
| **T10** | **Supply-chain / copyleft licence risk** | Medium | Minimal dependency tree (all 23 direct dependencies verified MIT / 0BSD / Apache-2.0); GitHub Actions CI runs `npm audit` + full test suite on every push. | `.github/workflows/ci.yml`, `Docs/compliance/THIRD_PARTY_LICENSES.md` |

---

## 3. Data Protection Impact Assessment (UK / EU GDPR Art. 35)

### 3.1 Necessity & Proportionality
- **Purpose:** Enable an individual to observe cross-domain correlations across their own movement, physiology, digital attention, and sleep without uploading their life to third-party servers.
- **Data Minimisation:** Only coarse domain names (never URLs), process names (never window titles or keystrokes), clustered place stays, and user-authorized health aggregates are stored.

### 3.2 Risk Assessment & Residual Risk
| Privacy Risk | Inherent Risk | Mitigations Implemented | Residual Risk |
|---|---|---|---|
| Central cloud data breach of health + GPS records | **Critical** (if cloud-hosted) | **Eliminated by local-first architecture** — no central database of user health/location exists. | **Low** |
| Unauthorized access on shared/stolen device | **High** | OS login lock + DPAPI/SQLCipher encryption at rest + Private Mode pause + 1-click full erasure. | **Low** |
| Unintended inference / medical misinterpretation | **Medium** | Statistical FDR anti-noise gating (`Benjamini–Hochberg`), honest "correlation, not proven cause" evidence drawers, explicit non-medical disclaimer. | **Low** |
| Surveillance misuse on another person’s device | **Medium** | Visible system tray icon, explicit pairing codes, explicit prohibition in Terms of Service. | **Low** |

### 3.3 Future Trigger Requiring DPIA Update
This DPIA **must be updated before enabling**:
1. Any optional cloud sync relay (must remain zero-knowledge E2EE so the relay holds only opaque ciphertext).
2. Any optional cloud-hosted Layer 2 AI Analyst (must require explicit opt-in, transmit minimized non-raw summaries only, and use a contractual Zero-Data-Retention API provider with zero training on user data).
3. Any remote crash reporting or analytics SDK (must remain opt-in and scrub all PII/health/location/domain fields).
