# ATIRA Technical Direction & Development Plan

**Date:** 2026-12-06  
**Status:** Locked architectural direction (replaces open-ended sensor exploration)

## Product North Star

ATIRA is a private, passive life-ontology companion. Its distinguishing value comes from **fusing** three independent personal signals — **where you are (Location)**, **how your body responds (Health)**, and **what you are doing across devices (Digital Activity)** — to reconstruct days and surface personal behavioral patterns with minimal manual logging.

Every platform boundary is respected honestly: missing coverage stays `unknown` (never fabricated `0m`), raw observations stay separate from reversible interpretations, and ATIRA stays strictly in **personal self-understanding and wellness** (never medical diagnosis or clinical screening).

---

## Locked Three-Pillar Architecture

### 1. Location (Accurate & Battery-Sustainable Breadcrumbs)
- **Mechanism:** Motion-gated native state machine (`react-native-background-geolocation` via Expo Config Plugin) rather than timer-based GPS polling.
- **Behavior:** GPS stays completely off while stationary (relying on OS stationary geofences, iOS Visits / Significant Location Change, and hardware motion coprocessor). Movement wakes balanced GPS with distance filtering and shuts GPS off again upon stopping.
- **Pipeline:** Feeds directly into ATIRA's deterministic stay, journey, coverage-gap, and known-place clustering engines (`src/reconstruction/locationEngine.ts`, `src/reconstruction/knownPlaceEngine.ts`).

### 2. Multi-Device Digital Activity (Universal Worldwide Ontology)
- **Windows / macOS / Android:** Native foreground + idle collectors and domain-only browser extensions (`UsageStatsManager` on Android; `NSWorkspace` companion on macOS; existing Windows collector + MV3 extension).
- **iOS & iPadOS (Global, In-App, Zero Shortcuts):**
  - **Primary ontology feed (`DeviceActivityMonitorExtension`):** 100% inside ATIRA using Apple's native `FamilyActivityPicker` as a sleek onboarding ritual where users link their top **8–12 habit-shaping apps** individually (plus 1 optional catch-all category slot).
  - **Schedule layout:** **8 repeating 3-hour daily windows** (8 of Apple's 20-schedule cap, leaving 12 slots free for user Focus sessions) with cumulative threshold ladders (e.g., `5m, 10m, 20m, 35m, 60m, 90m, 120m`).
  - **Data flow:** Monitor extension appends tiny records to the shared App Group container → main iPhone app ingests into encrypted SQLite, joins with Location + HealthKit, runs the **portable TypeScript ontology**, and syncs derived records/conclusions across devices identically worldwide.
  - **Required safeguards:** Discard phantom callbacks fired `<10s` after schedule start; track 3-hour `intervalDidStart` heartbeats so silent iOS daemon dropouts become explicit `unknown` coverage; distinguish consecutive chained rungs (continuous block) from isolated rungs (cumulative floor).
  - **App Store entitlement alignment:** Include a real **Focus & App Controls** tab (`ManagedSettings` optional schedules, nudges, and blocking) alongside passive tracking, and submit Apple's **Family Controls (Distribution)** entitlement early for all bundle IDs (main app + monitor + shield extensions).
  - **Optional exact reference view:** Embed a lightweight `DeviceActivityReport` card on iPhone purely as a "See all iPhone apps" reference view without trapping ATIRA's brain inside the report sandbox.

### 3. Health & Wearable Consolidation (Two-Stage Path)
- **Stage 1 (Launch Default — \$0/mo, Local-First):**
  - **Apple HealthKit** (iOS) + **Android Health Connect** (Android).
  - Covers Apple Watch, Pixel Watch, and Samsung Watch natively, plus core Heart Rate, Sleep, Steps, and Workouts synced into Apple Health / Health Connect from Whoop, Oura, Garmin, Fitbit, Polar, and Huawei Health (on iOS).
  - Keeps raw biometrics local on the user's phone, avoiding third-party cloud health-data handling during early validation.
- **Stage 2 (Scale Upgrade — When Paying Users Justify ~\$300/mo):**
  - Add **one** unified wearable cloud aggregator (**Junction / Vital** or **Terra**) for guaranteed continuous all-day HR, overnight HRV, full sleep stages, and automatic cloud webhooks across Whoop, Oura, Garmin, Fitbit, and Polar.
  - Huawei Health remains an optional/enterprise-gated provider track (not a launch blocker).

### 4. The Glue: Automatic End-to-End Encrypted Sync
- Extend the existing AES-256-GCM + HKDF device sync protocol (`desktop/app/device-sync-protocol.mjs`) from Windows-only manual `.atira-sync` files to **multi-source envelopes** (Location stays, Health samples, Mobile digital episodes, and derived ontology records) exchanged through a tiny **blind ciphertext relay** so Phone ↔ Desktop stay synchronized automatically without plaintext cloud storage.

### 5. Two-Layer Brain Architecture (Deterministic Core + Pinned Optional AI Analyst)
- **Layer 1 (Core — 100% Local, \$0, Deterministic):** A **Universal Daily Feature Matrix + All-Pairs Cross-Correlation Engine** paired with awake-only, device-qualified sub-day episode discovery. Automatically extracts all observed Health, Location, and Device-Scoped Digital features (sleep quality/duration/onset, awake vs. sleep HR, workout avg HR/minutes, HRV, steps, movement km, awake place hours, per-device screen/evening/hands-on/switching/app minutes) and cross-correlates **every valid `(Feature X, Feature Y)` pair** (same-day and next-day lag) using rank correlation (Spearman) + weekday control + Benjamini–Hochberg False Discovery Rate (FDR) protection. Adding any future sensor or metric automatically cross-correlates it against everything else with zero new hardcoded templates.
- **Layer 2 (Pinned for Future Pass — Optional "AI Analyst"):** Opt-in BYO API key (OpenAI / Anthropic / Gemini) or local Ollama model sitting **on top of** Layer 1's verified feature matrix and deterministic query tools — never replacing Layer 1's math. Used for multi-factor synthesis (3–5 signals at once), open-ended Q&A (*"Why am I wiped out on Thursdays?"*), and proposing creative compound hypotheses for Layer 1 to test rigorously. Raw GPS/logs stay local; only compact feature summaries leave the device with explicit consent.

---

## Phased Execution Plan

### Block 1 — Stabilize & Protect the Windows Foundation (Completed / Current)
- Fix the 30-second full-history repository rewrite bottleneck (batched `upsertDays`, diff-skipping, no-op sync skipping, and write-verified Electron main read cache).
- Polish Windows UI/security edges (sidebar label spacing, de-duplicated recording status notices, dead code removal in `PatternsScreen.tsx`, strict static-server CSP, timing-safe collector token comparison, orphaned-collector recovery, `.gitignore` cleanup).
- Commit and push accumulated work to GitHub and rebuild the Windows alpha installer.

### Block 2 — Live 3-Pillar Bottom-Up Brain & Direct Coach UX (Mac-Free Windows Sprint)
- **Slice 2A (Completed):** Direct, coach-like voice across Timeline and Patterns; compact single-line device scope strip so discoveries lead above the fold; all methodological caveats preserved cleanly inside *"Why this?"*; clearer *"Spot on / Off base"* confirmation feedback.
- **Timeline Multi-Source Layout Choice (Pinned):** Go with **Unified "Life Chapters" cards** as the default (e.g., `09:00–17:15 · Place A` expanding into Laptop, Phone, and Heart Rate spikes inside that chapter). **Pinned alternative:** Layered 24-hour multi-track ribbon (stacked horizontal tracks for Place, Digital, and Heart Rate/Sleep) — revisit once real multi-source days are visible to judge by feel.
- **Slice 2B (Completed):**
  - Built the **Layer 1 Universal Daily Feature Matrix + All-Pairs Cross-Correlation Engine** (`src/ontology/bottomUpDiscoveryEngine.ts`) with Spearman rank correlation, weekday matching, two-sided practical-effect gating, and Benjamini–Hochberg FDR anti-noise protection, plus awake-only/device-qualified sub-day episode primitives and schema v10 persistence for custom place labels and discovery feedback.
  - Built and tested the pure-TypeScript **iOS `DeviceActivityMonitor` reconstruction engine** (`src/reconstruction/iosThresholdEngine.ts`: 3-hour window threshold chaining, `<10s` phantom-fire filtering, 3-hour heartbeat gap detection).
  - Verified against realistic 6-week synthetic life traces + pure-noise traces inside automated `vitest` tests (keeping the installed app 100% real-data-only).
- **Slice 2C (Completed):**
  - Built the **iOS App-Linking onboarding ritual + Focus & App Controls** domain model (`src/focus/iosFocusModel.ts`), native Family Controls bridge contract (`src/focus/iosFamilyControlsBridge.ts`), persistent repository state, and live **You → Focus & iPhone** UI (`src/components/IosFocusAndLinkingPanel.tsx`) enforcing Apple's 20-schedule budget (`8 passive 3-hour windows + up to 12 Focus schedules`).

### Block 3 — Multi-Source Encrypted Sync & Mobile Onboarding UX (Mac-Free Windows Sprint)
- Generalize `device-sync-protocol.mjs` to carry Location, Health, and Mobile Digital envelopes cleanly.
- Tighten consumer-facing card copy across Timeline and Patterns (concise human headlines up front; methodological caveats tucked inside *"Why this?"*).
- Build the shared React Native **Focus & App Controls + silky iOS App-Linking onboarding UI** ready to bind to native Swift modules.

### Block 4 — Native iOS Hardware Spike & Submission (Once Mac Access Is Available)
- Build Expo Dev Client on macOS/Xcode and test on physical iPhone:
  1. `react-native-background-geolocation` (1-week real battery & stay/journey check).
  2. `HealthKit` adapter (verify real HR/sleep cadence from Apple Watch / Huawei Band sync).
  3. `DeviceActivityMonitorExtension` 8 × 3-hour threshold ladder + App Group log (verify event reliability, `Share Across Devices` behavior, and daemon stability).
- Submit Apple **Family Controls (Distribution)** entitlement early (4–12 week review window) across all bundle IDs.

### Block 5 — Private Multi-User Alpha & Hardening
- Add blind E2EE sync relay, Windows code signing, macOS companion (optional), privacy/GDPR review, and validate real cross-domain insights with 5–10 alpha testers before evaluating Stage 2 wearable aggregators.
