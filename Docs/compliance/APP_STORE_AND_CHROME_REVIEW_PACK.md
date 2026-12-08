# ATIRA Store Review & Compliance Pack (Apple App Store & Chrome Web Store)

This document contains the exact disclosures, checklists, and review justifications grounded in ATIRA’s actual codebase (`com.johnnycomins.atira`, v1.0.13) so submission is seamless once your Apple Developer account is active.

---

## 1. Apple App Store Connect — App Privacy Nutrition Labels

Because ATIRA is **local-first** (no analytics SDKs, no ad SDKs, no cloud user-data collection by default):
- **Does this app collect data from this app?** → **No** *(until you add optional cloud accounts, cloud relay, or cloud AI proxy — update immediately if/when those ship!)*.
- **Tracking (ATT / IDFA):** **None.** Never request `NSUserTrackingUsageDescription`.
- **Encryption Export Compliance (`ITSAppUsesNonExemptEncryption`):** Standard HTTPS/AES encryption used solely for local authentication/data protection qualifies under standard Apple encryption exemptions (declare accurately in App Store Connect when submitting the first TestFlight build).

---

## 2. Apple `Info.plist` Usage Descriptions (Pre-Vetted Copy)

| Key | Purpose String |
|---|---|
| `NSLocationWhenInUseUsageDescription` | `Allow ATIRA to turn your location into a private timeline of places and journeys.` *(already in `app.json`)* |
| `NSLocationAlwaysAndWhenInUseUsageDescription` | `Allow ATIRA to reconstruct places and journeys quietly in the background while you live your day. Location stays encrypted on your device.` |
| `NSMotionUsageDescription` | `ATIRA uses motion activity to detect when you leave a place so background location uses minimal battery.` |
| `NSHealthShareUsageDescription` | `ATIRA reads your Apple Health sleep, heart rate, HRV, steps, and workouts locally on your iPhone to show how your body responds across your daily timeline and places. Health data is never shared with advertisers or third parties.` |

---

## 3. Apple App Store Guideline 5.1.3 (HealthKit) Pre-Submission Checklist

- [x] Health data is **never** sold, shared with data brokers, or used for advertising/marketing.
- [x] Prominent **Non-Medical Disclaimer** in Terms of Service, Privacy Policy, and in-app **You → Privacy**.
- [x] Zero clinical/diagnostic language across UI (correlations presented honestly as lifestyle patterns, never medical advice).
- [x] Graceful degradation: all non-Health screens work cleanly if the user denies HealthKit permissions.
- [ ] On iOS native build: verify HealthKit-backed SQLite database sets `NSURLIsExcludedFromBackupKey = true` so HealthKit records are never copied into unencrypted iCloud backups.
- [ ] Before enabling any future cloud AI Analyst: add a separate explicit opt-in consent dialog before transmitting any HealthKit-derived summary, backed by a Zero-Data-Retention LLM agreement.

---

## 4. Apple FamilyControls Entitlement Justification (`com.apple.developer.family-controls`)

Use the following concise, honest summary when submitting the [Apple FamilyControls Entitlement Request Form](https://developer.apple.com/contact/request/family-controls-distribution/):

> **App Purpose:** ATIRA is a personal focus, digital wellbeing, and passive life-timeline app for individual adults (`AuthorizationCenter.shared.requestAuthorization(for: .individual)`).
>
> **How FamilyControls / ManagedSettings / DeviceActivity are used:**
> 1. **In-App App Linking (`FamilyActivityPicker`):** Users voluntarily select up to 12 habit-shaping apps (e.g., social media or video apps) to manage during Focus and evening wind-down blocks. All Apple `ApplicationToken` values remain strictly opaque and on-device.
> 2. **Active Focus Shields & Wind-Down Nudges (`ManagedSettings`):** Users start instant focus sessions (25m / 45m / 60m) or recurring scheduled Focus rules (e.g., Deep Work, Evening Wind-Down) that apply native app shields or gentle nudges.
> 3. **Coarse Personal Rhythm Awareness (`DeviceActivityMonitor`):** Within Apple’s 20-schedule hard limit (8 passive 3-hour windows + up to 12 user Focus schedules), ATIRA records coarse threshold milestones solely on-device so users can see how phone habits correlate with their sleep and energy.
> 4. **Privacy Guarantees:** Zero Shortcuts hacks, zero screen recording, zero keylogging, zero advertising, and zero external transmission of opaque tokens.

---

## 5. Chrome Web Store Submission Pack (`desktop/browser-extension/`)

### Single Purpose Description
> Privately reports only the active tab’s bare website hostname and audio playback state to the user’s locally installed ATIRA Windows companion app (`127.0.0.1:43123`) so the user can view their personal digital attention timeline locally without cloud tracking.

### Permission Justifications
| Permission | Honest Justification |
|---|---|
| `tabs` | Reads only `tab.url` (stripped immediately to bare `hostname`, discarding all paths/queries), `tab.active`, `tab.incognito` (to exclude private windows), and `tab.audible` (to keep hands-free media viewing accurately attributed). |
| `idle` | Pauses website attribution when the computer is locked or idle (5 min threshold), while allowing active foreground audible media tabs to remain attributed until playback stops or the screen locks. |
| `alarms` | Runs a 1-minute checkpoint alarm (`atira-context-checkpoint`) so open sessions flush reliably and never backfill overnight gaps after sleep/suspension. |
| `storage` | Stores the user’s local pairing token, current open session state, and a bounded offline queue (`MAX_QUEUE = 2000`) strictly in `chrome.storage.local`. |
| `http://127.0.0.1:43123/*` | Communicates exclusively with the user’s own local ATIRA desktop companion on loopback after explicit one-time 6-character code pairing. Never contacts any remote internet server. |

### Reviewer Screencast Checklist (Required by Chrome Web Store for `tabs` + host permissions)
Record a clean 45-second unlisted video showing:
1. Opening ATIRA Desktop → **You → Sources → Browser activity → Connect browser** (generating the 1-time code).
2. Pasting the code into the ATIRA Chrome extension popup (`Paired`).
3. Visiting a public website (e.g., `youtube.com`) and showing only the clean site name (**YouTube**) appearing locally in ATIRA — while an Incognito tab is ignored.

---

## 6. Commercial Pre-Launch Checklist (When Ready to Go Public)
- [ ] Register **Apple Developer Program** (\$99/yr) & apply for **Apple Small Business Program** (reduces Apple IAP commission from 30% → **15%**).
- [ ] Run free trademark clearance search for **"ATIRA"** in **Class 9** (software/apps) & **Class 42** (SaaS) at UK IPO, USPTO, and EUIPO.
- [ ] Set up **Windows Code Signing** (e.g., Microsoft Azure Trusted Signing) for the Electron Squirrel `.exe` installer to clear Windows SmartScreen.
- [ ] Host `PRIVACY_POLICY.md` and `TERMS_AND_MEDICAL_DISCLAIMER.md` at public HTTPS URLs.
- [ ] If launching commercially from the UK with any server-side personal data (billing/support/relay), complete **UK ICO registration** (~£40/yr).
