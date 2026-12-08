# ATIRA Privacy Policy (Draft — Ready for Publication)

> **Founder checklist before publishing publicly:** Replace `[LEGAL_ENTITY_NAME]`, `[REGISTERED_ADDRESS]`, `[PRIVACY_CONTACT_EMAIL]`, and `[EFFECTIVE_DATE]` before hosting on your public website and linking in App Store Connect / Chrome Web Store. Have a qualified solicitor review prior to commercial launch.

**Effective Date:** `[EFFECTIVE_DATE]`  
**Operator:** `[LEGAL_ENTITY_NAME]` (`[REGISTERED_ADDRESS]`)  
**Privacy Contact:** `[PRIVACY_CONTACT_EMAIL]`

---

## 1. Our Core Principle: Local-First by Design

ATIRA is built to help you understand the patterns of your own life—across your movement, body signals, digital habits, and sleep—**without surrendering your life history to a central cloud database**.

By default:
- **Your personal timeline stays on your own devices**, encrypted at rest.
- **ATIRA operates no central tracking server** receiving your location, health metrics, or browsing history.
- **We never sell your data, run advertising SDKs, or share your data with data brokers.**

---

## 2. What Data ATIRA Processes (On Your Devices)

Each data source is **strictly opt-in** and can be paused, disconnected, or permanently deleted at any time under **You → Sources** and **You → Privacy**.

| Source | What ATIRA Records Locally | What ATIRA **Never** Collects |
|---|---|---|
| **Windows Desktop Companion** | Active foreground application name, active/idle/locked state, session start & end timestamps, and coarse interaction ratio (active vs. passive). | **Never** records screenshots, keystrokes, clipboard contents, document contents, or window titles (window titles are disabled by default). |
| **Browser Extension (Chrome / Edge / Brave / Firefox)** | Active website hostname (e.g., `youtube.com`, `github.com`), session timestamps, and whether audio is playing. | **Never** records full page URLs, query parameters, page text, form inputs, cookies, passwords, or Incognito/Private windows. |
| **Mobile Location (iOS / Android — Optional)** | Motion-gated location stays, journeys, and recurring place clusters (such as Home or Gym) reconstructed locally on your device. | **Never** streams your real-time location to any external server or third party. |
| **Health & Sleep (Apple HealthKit / Health Connect — Optional)** | Heart rate, HRV, sleep duration & stages, steps, and workouts you explicitly authorize via Apple HealthKit or Android Health Connect. | **Never** shares HealthKit or Health Connect data with advertisers, data brokers, or unencrypted cloud backups. |
| **iOS App-Linking & Focus (Apple FamilyControls — Optional)** | On-device opaque Apple `ApplicationToken` bindings for up to 12 habit-shaping apps you select, coarse 3-hour usage threshold milestones, and your chosen Focus schedules. | Apple opaque tokens stay on your iPhone and cannot be read as raw bundle identifiers outside Apple’s sandbox. Zero Apple Shortcuts or screen recording. |
| **Your Own Labels & Feedback** | Custom place names (e.g. "Home", "Studio"), custom app rules, and pattern feedback ("Spot on" / "Off base"). | Stored strictly alongside your local timeline. |

---

## 3. How Your Data Is Protected

- **Windows:** Observations and repository state are encrypted locally using **AES-256-GCM** with keys protected by Windows **DPAPI** (`safeStorage`). The local companion API binds strictly to loopback (`127.0.0.1`), enforces exact `Host` and `Origin` checks against DNS rebinding and cross-site requests, and protects browser pairing with one-time hashed codes and brute-force rate limiting.
- **iOS & Android:** Local databases use **SQLCipher** hardware-backed encryption with keys stored in the **iOS Keychain / Android Keystore** (`expo-secure-store`).
- **Cross-Device Sync (Protocol v2):** When you explicitly pair two of your own devices, history transfers are end-to-end encrypted using **AES-256-GCM** with keys derived via **HKDF-SHA256** and authenticated monotonic nonces. Private fields (window titles, full URLs, opaque tokens) are stripped prior to export.
- **Offline Encrypted Backups:** User-initiated `.atira-backup` files are encrypted locally using **PBKDF2-HMAC-SHA256** (310,000 iterations) + **AES-256-GCM**. ATIRA never sees or stores your backup passphrase.

---

## 4. Special Category Data (UK & EU GDPR Article 9)

Heart rate, HRV, sleep, and workout records constitute **health data** ("Special Category Data" under UK GDPR and EU GDPR Article 9), and continuous location history is high-sensitivity personal data.

- Because ATIRA processes this data **locally on your own devices under your sole control**, ATIRA does not act as a central cloud host for your health or location records.
- Where you explicitly enable any optional connected feature in the future (such as an opt-in cloud sync relay or opt-in AI Analyst), ATIRA will request **separate, explicit, granular consent**, clearly name any sub-processor, enforce **Zero-Data-Retention (no model training)** contractual terms for AI providers, and allow instant withdrawal at any time.

---

## 5. Apple HealthKit & Google Health Connect Compliance

In strict compliance with Apple App Store Guideline 5.1.3 and Google Health Connect policies:
- Health data is used **solely** to display your personal timeline and cross-domain lifestyle patterns back to you.
- Health data is **never** used for advertising, marketing, credit/insurance underwriting, or sold/transferred to third parties.
- Health data is **never** stored in unencrypted iCloud backups.
- If you deny or revoke Health permissions, the rest of ATIRA continues working cleanly without degraded access to other features.

---

## 6. Your Rights (UK GDPR, EU GDPR, CCPA/CPRA)

You exercise full control directly inside the app under **You → Privacy**:
- **Right of Access & Data Portability (Art. 15 & Art. 20):** Use **Export JSON** at any time to download a complete, machine-readable copy of all your ATIRA data, or **Save backup** for an encrypted archive.
- **Right to Rectification (Art. 16):** Rename places, adjust app categories/purposes, or mark any pattern "Off base" at any time.
- **Right to Erasure (Art. 17):** Delete the last 7 days, 30 days, all desktop history, or use **Erase all local ATIRA data** to permanently wipe every local table and collector record.
- **Right to Withdraw Consent / Pause Collection:** Toggle **Private mode** in **You → Privacy** or from the Windows system tray to halt collection immediately, or revoke OS permissions in Windows/iOS/Chrome settings.

If you have questions or wish to exercise any statutory privacy right regarding support or billing communications, contact `[PRIVACY_CONTACT_EMAIL]`. UK residents also have the right to lodge a complaint with the **Information Commissioner’s Office (ICO)** at [ico.org.uk](https://ico.org.uk).

---

## 7. Children’s Privacy

ATIRA is not directed to individuals under the age of 16 (or the applicable digital age of consent in your jurisdiction), and we do not knowingly collect personal information from children.

---

## 8. Changes to This Policy

Material changes to how ATIRA handles data will be communicated clearly inside the app before taking effect, with an updated effective date above.
