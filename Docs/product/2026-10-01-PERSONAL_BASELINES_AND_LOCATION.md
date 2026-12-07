# Personal baselines and adaptive location — October 1, 2026

## What this stage delivers

Two source-level implementations are complete: a held-out personal-change detector wired into live desktop discoveries, and adaptive phone-location requests wired into the existing permissioned native collector. Neither is a claim of measured phone battery life, App Review acceptance, or a completed multi-sensor product. The installed 1.0.11 desktop alpha remains untouched while its separate real-day/overnight validation runs. No private history was reset, no cloud sync was introduced, and no permissions were bypassed.

## Personal baselines: “what changed compared with me?”

`src/analytics/personalBaselines.ts` compares the last three eligible **finished calendar days** for an application against earlier recorded days on the same device and matching weekdays. These are not necessarily fully observed days: each needs at least 30 minutes of application use and measured interaction quality covering 80% of that observed time. Missing dates never become zero activity. Today, future intervals, overlapping intervals and stale recent cohorts are excluded.

Each recent weekday needs two earlier matching days; the historical cohort needs six distinct days and a 21-day span through the latest recent day. The earliest recent day must be within 14 calendar days, and the latest within seven. Median daily recent-input shares are compared with the user's own weekday baselines. A change must reach at least 15 percentage points or three times historical median absolute deviation, whichever is larger; at least two of the three recent days must show the same direction with a ten-point difference. The displayed medians must agree with that direction. These engineering gates need alpha calibration; they are not calibrated significance tests or probabilities.

Example: “Your recent Excel time is less hands-on than usual.” The UI shows historical/recent medians, cohort dates and expandable reasoning. A changed reading/call/task mix is an alternative explanation. This does **not** establish productivity, attention, fatigue, sleep or character. Those explanations require independent evidence and predictive testing.

The new `personal_change` family uses engine version 3, source IDs and a stable semantic claim key containing application, device and direction. Existing correction memory remains authoritative: more records or wording changes do not revive a rejected claim. Direction changes still require the existing new-evidence/cooldown gates. Deleting supporting observations invalidates the discovery. Existing optional JSON fields preserve schema-8 compatibility.

This first baseline deliberately uses a proportion, rather than “you worked less today”: incomplete capture makes duration comparisons especially fragile. It is not yet an event-conditioned physiological baseline, causal model or self-improving ML model.

## Adaptive location: actual implementation boundary

The versioned [Expo 57 location documentation](https://docs.expo.dev/versions/v57.0.0/sdk/location/) and the installed native consumers were inspected before changes. Location/task-manager versions were not upgraded again.

| Request mode | Evidence required | Accuracy request | Distance filter | Android time request | Background batching time |
| --- | --- | --- | --- | --- | --- |
| Recovering / initial | Not enough usable recent evidence | Balanced | 0 m | 30 s | 2 min |
| Moving | Credible recent displacement after subtracting accuracy circles | Balanced | 25 m | 15 s | 1 min |
| Resting | At least three usable points spanning ten minutes, within 50 m, no gaps over five minutes | Low | 200 m | 2 min | 5 min |

These are provider **requests**, not guaranteed schedules. Low accuracy can be too coarse for meaningful place reconstruction; original accuracy stays on each observation, and the existing reconstruction engine rejects points above its 250 m limit. Coarse fixes never become exact routes. A stationary interval with no callbacks is not proof of inactivity or collector health. Resting mode may reduce fix/delivery density and miss short excursions; the field test below is a release gate, not optional polish.

The native Expo iOS and Android consumers use **both** elapsed time **and** accumulated distance when deciding whether to deliver a deferred batch. Nonzero deferred distance can buffer stationary fixes indefinitely. All modes therefore request zero deferred distance; provider distance filters still apply. Native re-registration only occurs when request settings change. The SDK's iOS consumer also starts significant-change monitoring internally, but this is not treated as proof of force-quit recovery, fine route fidelity or a tested wake-up strategy.

Movement needs a displacement greater than 100 m outside both accuracy circles over no more than five minutes, with implausible speeds rejected. A ten-minute movement hold avoids repeated switching at traffic lights. Mock, cached, future, invalid and excessively coarse samples do not drive decisions. Multiple device identities are not pooled. Negative speed means unavailable, not actual negative movement.

`adaptiveLocationRuntime.ts` saves actual fixes before changing provider settings. Failed reconfiguration retains samples and reports limited/unknown state. Reconfiguration checks existing task registration, background permission and enabled services; it does not request permission or start an unregistered task. Duplicate native batch delivery has stable observation IDs, so retries do not increase the evidence count. Original timestamps and accuracy are retained; observations are not fabricated between fixes.

High accuracy is confined to the existing user-requested foreground capture: a removable watch waits for a usable fresh fix, stops on success, failure, a 12-second timeout or app backgrounding, and removes subscriptions even when native setup resolves late. If unavailable, the existing bounded-age/accuracy cached fallback is explicitly marked cached. OS suspension is not a reliable JavaScript timer; no high-accuracy background mode depends on such a timer.

The existing Android foreground notification and iOS indicator setting remain. Hiding indicators is not a battery solution. Expo 57 motion subscriptions are explicitly foreground-only; there is no invented background motion service in this stage. OS visit services, region-exit triggers and iOS 26 AccessorySetupKit/BLE restoration remain separate native experiments, not completed features.

## Next real sensor: choose the smallest hardware-backed path

The user has been asked for the actual phone model/OS and wearable available tonight. Do not purchase a band or assume health-provider access before that answer.

1. **Android available:** build the native development app, test permissioned location first. Keep manufacturer, OS, location accuracy permission and battery-management settings in the private test record. Then assess motion/Health Connect based on installed hardware/provider access.
2. **iPhone available with Mac/Xcode/signing:** development-build Core Location first; then HealthKit if a real health stream exists. Screen Time entitlement/export constraints remain a separate feasibility gate. Android findings do not establish iPhone behavior.
3. **No native build access:** baseline work is still deliverable. No simulated location should be inserted into the user's history to make the UI look connected. Prepare build/signing prerequisites and stop at that boundary.

For any second sensor, require source/device identity, original timestamp/timezone, capture versus upload time, units, sampling interval, uncertainty/quality, permission/residency restrictions, clock offset, retry identity and gap/backfill behavior. A daily sleep summary may explain a day-level association; it cannot explain a particular minute of a meeting. No heart-rate or sleep access is claimed from the rejected Huawei application.

## Physical-device field test before release

Keep ground truth and any sensitive traces locally. Synthetic unit tests must never replace these checks.

- **Stationary:** 30 minutes at one known place, screen locked. Record mode/settings and actual fix/delivery timestamps. Verify no jitter journey; quantify missing coverage instead of filling it.
- **Departure/journey/arrival:** 20–30 minute walk or commute, including a stop. Record arrival/departure times independently. Measure transition latency, route gaps, accuracy and false stays. Check whether a short excursion is lost in resting mode.
- **Unfamiliar place / poor accuracy:** ensure uncertain fixes produce recovery or a gap, not a confidently invented place. Indoors, do not claim room-level tracking.
- **Lifecycle:** lock, background, ordinary close, OS termination, explicit force-stop/force-quit, reopen, permission revocation and services-off are separate cases. Do not promise a force-quit notification based only on missing heartbeats. Check that stopped/revoked collection stays stopped.
- **Restart/delivery retry:** confirm original observation IDs remain, redelivered fixes deduplicate, batch order does not alter latest-observed time, and restart does not create continuous fictitious location coverage.
- **Battery:** compare matched real days against the previous collector and a tracking-off control, recording OS battery use, fix counts, mode residence, screen-on time and route quality. Provider request frequency is not measured battery use. No seven-day band battery or percentage-savings claim until measured.

Provisional targets to calibrate: no fabricated fixes/routes; no privacy bypass; zero duplicates from replayed batches; at least 90% of independently logged arrival/departure events detected within five minutes; no more than one jitter journey per stationary day; and lower measured location energy at acceptable journey fidelity. These targets are not validated outcomes. If resting mode loses departures, prefer the balanced fallback and prototype a real native low-power wake trigger before claiming the optimization works.

## Verification checkpoint

- `npm run check`: TypeScript, 126 source tests and 36 desktop/extension/connector Node tests passed (162 total).
- `node --test scripts/desktop-alpha-validation.test.mjs`: three validation-checker tests passed separately.
- `npm run export:web`: production web export passed after the final source changes.
- Read-only installed-alpha check at `2026-10-01T20:36:19.439Z`: version 1.0.11 healthy, sampler fresh, 7,380 records, all 7,269 pre-upgrade IDs retained, zero storage/interval issues, restart observed. Real-day and overnight gates remain pending.

Native provider execution, native SQLite integration, visual review of a populated new discovery card and battery/route benchmarks remain unverified. See the separate desktop-alpha validation document for real Windows sampling; this work does not reset its baseline. This increment has not been packaged, installed, deployed or pushed.
