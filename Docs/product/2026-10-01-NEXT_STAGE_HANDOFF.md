# Next-stage development handoff — October 1, 2026

This is an implementation checkpoint, not a claim that every platform or sensor is production-ready. Existing user history and pre-existing working-tree changes have been preserved. No cloud deployment, account submission, hardware purchase or Git push was performed.

## What you can review

Patterns now has three complementary views: a daily time/engagement line, an area-proportional activity-petal chart, and an inspectable weekday/time heatmap. The warm palette and existing navigation remain. Time means recorded device-time, not productivity or elapsed life-time across all devices. Missing days break the line; an unrecorded hour is not proof of inactivity. Today is explicitly incomplete. Chart categories and day/window selections have accessible labels.

Timeline stays focused on reconstruction. Its misleading percentage-based desktop coverage headline is replaced by explained activity duration. Week bars now scale actual observed duration; the month view labels recorded days. Non-functional settings switches were replaced by explanations of the actual behaviour.

## The first live explanatory engine

`src/analytics/behaviorPatterns.ts` runs against real normalized observations, not a demonstration fixture. It compares up to 90 days on each device independently. Three hypothesis families are connected to Patterns:

- **Recurring timing:** work timing when work is classified; otherwise foreground digital rhythm. Needs six substantial days and a recurring two-hour concentration. No manual work labels are required for the digital variant.
- **Engagement compression:** for creation applications, compares shorter and longer days with measured recent-input shares. It can say that longer Excel days are less hands-on, but does not pretend that input proves better output. Needs eight qualified days over at least two weeks.
- **Evening-to-morning association:** compares next-morning work after late entertainment with other actually recorded evenings, matching weekdays. An absent evening is never put into the negative/control group. Needs repeated observations in both groups over at least three weeks.

The eligibility thresholds are explicit engineering rules, not statistically calibrated probabilities. Emerging/established describes evidence maturity. No invented confidence percentage is shown. Work rules/defaults remain classifications, not verified job tasks; no calendar declaration proves that an event occurred.

Each discovery stores its source observation IDs, engine version, fingerprint and revision, supporting reasoning and alternatives. Optional Fits/Doesn't fit feedback is persisted separately, survives refreshes, and keeps its original revision. Disputed records are visibly challenged rather than presented as endorsed findings. Deleting source evidence removes dependent discoveries.

This is a useful first slice, not the complete ambitious life ontology. The existing episode/context/hypothesis scaffolding is still available for multi-source development. Real heart-rate, sleep, phone and location streams are not yet connected to these live desktop discoveries. Before adding them, validate native granularity, personal baselines and policy eligibility on the actual devices. Daily summaries cannot be used as minute-level physiological evidence.

## Recording and storage repairs

- Windows sample gaps end at the last actual sample; the gap is not billed to the foreground app. Continuous activity checkpoints every minute instead of waiting indefinitely for an app change.
- Failed Windows idle-sensor reads are unknown, not active. Locked/away time remains excluded from intentional app usage.
- A genuinely densely sampled overnight game is retained; sparse legacy six-hour-plus foreground runs are not treated as reliable usage.
- Sessions are clipped to query boundaries and split across local midnight and hourly buckets. Adjacent minute checkpoints merge without adding unobserved gaps.
- Browser worker suspension ends tab time at its last confirmed heartbeat. Old unconfirmed open tabs are not backfilled overnight. Retried browser ingestion is idempotent and intervals are bounded.
- Web/desktop repository mutations serialize complete read-modify-write operations. The schema is version 8, with persisted pattern records; future-version stores are rejected rather than overwritten.
- Browser-only storage moves from the small localStorage quota to IndexedDB. A legacy snapshot is removed only after its replacement transaction commits. Malformed legacy data is preserved and reported, not silently erased. Browser data is local but not DPAPI-encrypted like desktop data.
- Collector append/delete operations are serialized and durable. Records become visible after saving. Rewrites use temporary files and atomic replacement. Damaged journal records are reported rather than silently implying a clean store.
- A completed history deletion also sanitizes the encrypted recovery snapshot, preventing backup recovery from resurrecting that deleted history.
- Live status now requires a recent sampler heartbeat and working storage. A reachable HTTP server or successfully imported old history is not called live collection.

Legacy records without sufficient continuity cannot always be repaired retrospectively. These changes do not recover gaming or other activity that was never collected. No reset of the user's history was performed.

## Privacy and delivery boundaries

Packaged collector reads require the owner token, carried through a narrow authenticated desktop bridge rather than exposed to the renderer. Extension pairing authorizes ingestion, not reading private history. IPC is restricted to the trusted top-level app window and allowlisted paths. Development localhost access is explicit, not the production default.

Packaging excludes `desktop/data`, encrypted/raw runtime stores, environment credentials and tests. A regression test verifies the boundary. New Chromium and Firefox extension bundles are generated, but installed extensions still need reloading/updating; Safari remains separate native packaging work.

Expo 57 patch packages, React Native 0.86.3, Vitest 4.1.11 and Electron 43.7.7 are used. Forge is upgraded to 8.0.1; its packaging hook is adapted to the new options-object/Promise contract. Dependency audit fell from 52 warnings to 10 moderate warnings, with no high/critical warnings remaining. Those remaining warnings must still be assessed before external release; this is not a clean security certification. The Forge migration follows the [official release](https://github.com/electron/forge/releases/tag/v8.0.1).

## Verification and release status

- `npm run check`: TypeScript plus synthetic reconstruction/ontology/pattern tests and desktop/extension/connector tests. All tests passed in the latest completed run: 86 source tests and 36 Node tests.
- Real-data browser review: desktop and 390px mobile layouts; previous-day, category and heatmap selections verified. Narrow chart readability was improved during review.
- `npm run export:web`: successful production web export.
- CI workflow added for Windows and Ubuntu source tests and web export. It has not been pushed or executed by GitHub.
- `npm run desktop:app:make`: successful Windows x64 package and installer build. Packaged metadata confirms version 1.0.11. A recursive inspection of the packaged application found no `desktop/data` files, `.atira`, `.ndjson`, `.log`, `.pid` or `.env*` runtime files.
- Installer: `out/make/squirrel.windows/x64/ATIRA-1.0.11 Setup.exe` (147,705,344 bytes). SHA-256: `9621DC21AB3DB1405B1501165CD592FC670DC515A5BEF51E4D9C068169D3E492`.
- No iOS/Android physical-device, native SQLite migration, installed-binary upgrade or overnight recording execution is claimed.

The currently installed desktop binary was not automatically replaced. Source changes in the development preview do not update that binary. Installer creation also does not install it.

To update the desktop alpha: quit ATIRA from its tray menu, run the newly generated 1.0.11 installer over the existing installation (do not delete its user-data folder), reopen ATIRA, then check today's Timeline and You's recording state. Reload the extension bundle as well. Verify pause/resume, one app switch, an idle interval and a restart before relying on an overnight run. Keep a local backup of the existing encrypted profile and its key material together before updating.

Production collector security intentionally means an ordinary browser at localhost:8081 cannot read an installed production collector's private history. Use the installed app for real data; for a development renderer with real collection, run the desktop development workflow with explicit development access. Do not remove production authentication to make the preview appear synced.

## Best next sequence

1. Validate the updated desktop binary on a real day, overnight idle and restart; collect an independent ground-truth checklist without altering historic observations.
2. Review the discoveries and charts, then calibrate hypothesis gates against several consenting alpha users. Prevent repeated false hypotheses from becoming personality claims.
3. Add one real second sensor with a documented permission and granularity contract. A BLE band needs measured data quality, local buffer/backfill, export access and clock alignment; branding alone is not integration.
4. Perform the iOS entitlement/location feasibility spike on actual Apple hardware. Keep the policy-aware on-device/derived-data boundary; do not presume App Review approval or a universal Screen Time export workaround.
5. Finish installer signing/update delivery, dependency triage, data-volume/performance tests and end-to-end deletion/recovery testing before a public launch. Huawei health access remains an external eligibility blocker, not something these changes bypass.
