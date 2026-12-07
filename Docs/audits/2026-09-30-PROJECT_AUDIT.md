# ATIRA: project, product and business audit

30 September 2026 · Decision document, not a release certification

## The conclusion in one minute

ATIRA should remain a **software-first personal intelligence service**, with an optional first-party band as a later, testable distribution and data-quality advantage. Huawei is a blocked adapter, not a reason to redefine the company today.

The vision is compelling: passively connect the things a person does, how their body responds, and what precedes and follows those events; then surface explanations they would not have noticed themselves. The implementation is not yet delivering that vision. It is a working Windows activity prototype with useful reconstruction foundations, a polished interface, and a separate, narrow ontology research engine.

The next milestone should be: **a dependable private record, one working second sensor, and three genuinely useful insight families connected to the live Patterns page**. That is more valuable than another wholesale redesign, another connector application, or a large speculative hardware order.

The most urgent findings are incorrect handling of sampling gaps, a blanket overnight filter that can suppress legitimate gaming, non-transactional desktop repository mutations, an unauthenticated local read API, and misleading coverage/status indicators. These are actionable engineering issues, not reasons to abandon the concept.

## 1. What this audit actually checked

This review inspected the current working tree, including uncommitted work, rather than only the GitHub version. HEAD is `797e1fd`; `package.json` says `1.0.10`, while `app.json` still says `1.0.0`. Many implementation files are modified or untracked. A pushed repository, a ZIP, a local development page and an installed executable therefore must not be assumed to represent the same product.

Checks performed:

- `npm run check`: typecheck passed; 68 source tests and 26 desktop tests passed.
- At audit time, six synthetic diagnostic cases reproduced six defects. On October 1 these were converted into desired-behaviour regression guards in [reliabilityRegression.test.ts](../../src/analytics/reliabilityRegression.test.ts), now included in `npm run check`. This audit remains a historical snapshot; see [the remediation handoff](../product/2026-10-01-NEXT_STAGE_HANDOFF.md) for subsequent changes and remaining limits.
- A read-only request to the running local collector returned HTTP 200 and one observation without an Authorization header. No personal observation contents are included here.
- `npm audit --json`: 52 reported dependency findings — 3 low, 14 moderate, 34 high, 1 critical. These are dependency-level findings, not 52 demonstrated exploitable application vulnerabilities. Electron is a directly affected runtime dependency; the critical `tar` finding is in the toolchain dependency tree. Reachability and safe upgrades need individual triage. Do **not** blindly apply the suggested Expo downgrade or `audit fix --force`.
- Rendered Timeline and Patterns were reviewed through the packaged static UI served at `127.0.0.1:43124`. That browser view uses the web adapter, not Electron's encrypted preload bridge. Settings were additionally inspected in source. Subsequent browser automation timed out; this was not a complete interactive settings or accessibility test.
- Current primary platform documentation and supplier pages were researched. The exact [Expo SDK 57 documentation](https://docs.expo.dev/versions/v57.0.0/) was consulted before creating the diagnostic code.

Not performed: physical iPhone/iPad/Android/wearable validation, overnight power-state testing on this machine, supplier contact, purchases, a penetration test, long-history benchmarking, an App Store submission, or customer research. No production code, personal history, permissions, account settings, dependencies or installed executable was changed by this audit. The new files are this report and isolated synthetic diagnostics.

## 2. Preserve the original concept, sharpen the first promise

The [product charter](C:/Users/Owner/Documents/ATIRA/Docs/product/PRODUCT_CHARTER.md) already expresses the right ambition. ATIRA is not merely a timer, a location diary, a fitness dashboard or a digital calendar. Its distinguishing promise is **personal explanatory value**.

A clearer outward-facing formulation:

> ATIRA quietly learns how your days fit together — and shows you the routines, reactions and conditions that shape them.

The ultimate product can model personal tendencies. The first commercial promise should be narrower: understand how work, digital habits, rest and movement interact for *you*. Do not market a personality oracle before it can predict a repeatable behavioural difference.

Your mandate for proactive judgment should remain. The engine should propose explanations and make useful assertions without asking you to narrate your day. But permission to be wrong is a mandate to **learn from error**, not to substitute persuasive language for measurement. Strong, scoped statements are valuable: “Your late sessions are followed by later starts.” “You are lazy” is neither a useful explanation nor a justified measurement.

Keep calendar data optional and separated as declared intent. It can explain anticipation and support comparison with actual behaviour. It must not establish attendance, productivity, or a missed meeting just because the other sensors are silent.

## 3. What exists, and what does not

| Layer | Current evidence | Assessment |
| --- | --- | --- |
| Windows collector | Foreground process, idle/locked state, interaction-duration estimates, persistent device identity | Real functionality; reliability repairs needed |
| Browser context | Domain-only extension, pairing, offline queue, Chromium and Firefox manifests | Useful implementation; distribution, durability and lifecycle tests still needed |
| Windows desktop shell | Tray lifecycle, launch-at-login, collector restart, encrypted repository with atomic snapshot replacement and backup | Substantial foundation; not an always-on Windows service |
| Timeline | Real activity aggregation, browser nesting, per-device rules, saved corrections | Working reconstruction, not a complete record of life |
| Live Patterns | Digital audit, period comparison, simple recurrence and engagement descriptions | Much narrower than the intended brain |
| Location | Expo foreground/background collection, stay/journey/gap and known-place reconstruction | Native scaffold and testable algorithms; field performance unverified |
| Native storage | SQLCipher configuration, secure key storage, transactions | Good direction; installed-device durability not certified here |
| Huawei | OAuth/session handling and workout import | Permission blocked; heart-rate, sleep and step sample queries are not implemented |
| Ontology | Evidence policies, episodes, recurring clusters, context envelopes, competing hypotheses, predictions, decision records and graph | Separate prototype, currently centred on recurring heart-rate contrasts |
| Apple/Android health and phone activity | Strategy documents and generic contracts | No completed native HealthKit/Health Connect/Screen Time/Usage Access integration found |
| Cross-device unification | Identity contracts and policy-aware federated architecture decision | No implemented encrypted multi-device replication/account/recovery system |
| Commercial operation | Public legal pages and packaging | No evidence here of payments, support operations, retention validation or production release process |

The ontology engine is **not called by the live store or Patterns screen**. [PatternsScreen](C:/Users/Owner/Documents/ATIRA/src/screens/PatternsScreen.tsx:46) calls `buildDigitalAudit`; [useTimelineStore](C:/Users/Owner/Documents/ATIRA/src/data/useTimelineStore.ts:1) reconstructs location and desktop days but does not invoke the personal ontology engine. The richer code is not imaginary, but it is not the current user experience.

## 4. Reliability and time accounting: repair first

### Reproduced findings

| ID / priority | Finding | Reproduction / consequence | Repair direction |
| --- | --- | --- | --- |
| A1 / P1 | Sampling outages become foreground activity | Three samples around a 12-hour gap produce 43,205 seconds of interactive activity | Bound inference by valid sampling continuity; create unknown gaps; checkpoint open sessions |
| A2 / P1 | Long cross-midnight sessions disappear | A seven-hour fully interactive League session normalizes to zero | Replace blanket duration rule with continuity/input/source-quality evidence |
| A3 / P1 | Midnight accounting is wrong | 23:30–00:30 becomes 60 minutes on the first day and zero on the second | Split intervals at local day boundaries, with source timezone retained |
| A4 / P2 | Hourly charts are wrong | 11:30–12:30 becomes 60 minutes in the 11:00 bucket and zero at noon | Allocate overlap to each bucket |
| A5 / P1 | Concurrent repository mutations lose updates | Two simultaneous device inserts leave one saved device in the fake desktop bridge | Serialize whole read–modify–write transactions, not just disk writes |
| A6 / P1 before ontology integration | Daily step totals become continuous movement | A daily aggregate of ten steps implies two hours of pre-meeting movement and one hour during it | Enforce temporal precision; daily totals cannot establish minute-level movement |

Sources: [sessionizer](C:/Users/Owner/Documents/ATIRA/desktop/collector/sessionizer.mjs:11), [overnight filter](C:/Users/Owner/Documents/ATIRA/src/reconstruction/digitalSessionNormalizer.ts:117), [day/hour audit](C:/Users/Owner/Documents/ATIRA/src/analytics/digitalAuditEngine.ts:89), [repository mutations](C:/Users/Owner/Documents/ATIRA/src/data/timelineRepository.web.ts:181), [context envelopes](C:/Users/Owner/Documents/ATIRA/src/ontology/contextEnvelopeEngine.ts:55).

A1 and A2 are credible mechanisms for the phantom overnight time and missing gaming you reported. This audit does **not** establish that either was the cause of a particular historical day. An absence of collector data cannot be backfilled into a true account of an unrecorded League session. Preserve original records for repair/replay, mark unverifiable intervals unusable for conclusions, and offer an explicit trustworthy-history start date if required. Do not silently delete everything or pretend old data is repaired because a filter hides it.

### Additional source-level risks

The collector persists a native session only when its key changes or it flushes. A long uninterrupted session stays in memory; abrupt termination can lose it and the UI may lag behind. The browser extension checkpoints each minute, but its persisted open session has no continuity watermark to prevent a restart after a long absence from extending that session across the gap.

[Collector persistence](C:/Users/Owner/Documents/ATIRA/desktop/collector/collector.mjs:279) adds to memory before disk append completes. The sampler calls it without awaiting or catching its rejection. A write failure can therefore leave memory and disk disagreeing, while later deduplication treats the record as already stored. There is no durable retry/acknowledgment pipeline.

The collector's [encrypted journal rewrite](C:/Users/Owner/Documents/ATIRA/desktop/collector/encrypted-observation-store.mjs:46) writes directly to the destination. Startup rewrites the full journal even without an actual migration. This is not covered by the newer atomic snapshot protection in the desktop UI repository. A crash/disk-full event during journal rewrite can still damage the source record. Damaged encrypted lines are skipped without reporting the loss. Append, rewrite and delete operations also need one coordinated writer.

The UI repository's file-write queue prevents overlapping filesystem replacement, but not stale snapshots from concurrent readers. Native SQL transactions already demonstrate a better pattern; use a repository-owned mutation interface or transactional desktop database. Do not combine a database migration with every other repair in one unreviewable rewrite.

Whole-history work currently repeats: refresh makes seven repository queries, each capable of reading/decrypting the full snapshot; polling reconstructs every historical desktop day and writes whole state. The collector loads all observations and scans for duplicate IDs. This is acceptable prototype simplicity, not a scalable year-long store. Add indexes, incremental watermarks, changed-day reconstruction and performance tests before millions of samples. Measure before selecting a new database.

### The operational contract ATIRA needs

Separate **permission granted**, **process reachable**, **sensor alive**, **data durably stored**, **data imported**, and **analysis current**. These are not interchangeable.

[Desktop sync](C:/Users/Owner/Documents/ATIRA/src/collectors/desktopCollectorClient.ts:167) declares collecting/full availability after a successful import, without checking fresh sampling. Quiet polling catches can leave previous healthy-looking state on screen. Huawei connection similarly does not prove fresh measurements. Use a sampling heartbeat independent of completed sessions and a last-durable-write watermark; inactivity is healthy recording of inactivity, not a stale sensor.

The dependable target is automatic recovery with explicit gaps, not fabricated 24/7 coverage. Launch-at-login and close-to-tray are good. A shut-down, sleeping or intentionally quit machine cannot be treated as observed. Respect Pause and revocation; do not design around bypassing consent.

## 5. Security, privacy and release discipline

### Good decisions to keep

No screenshots or keystroke contents by default; window titles disabled; browser stores domains rather than URL paths; incognito excluded; Windows encryption keys protected through the OS; native SQLCipher/secure key direction; browser pairing tokens; explicit deletion confirmation; Electron context isolation, sandboxing and no Node integration. The new atomic UI snapshot/backup implementation is a meaningful improvement.

### Release-blocking work

1. **Authenticate sensitive local reads.** The running `/observations` endpoint returned data to a request without credentials. CORS is not authentication. The server also accepts arbitrary qualifying extension origins before its GET handlers. This is a local-process/unpaired-extension exposure, not evidence of an internet-facing server. Restrict read access to an authenticated desktop bridge; browser writers should not automatically gain history-reading privileges. Review OAuth/status/control endpoints separately.
2. **Make deletion cover recoverable copies.** The encrypted repository backup is the previous snapshot. After deletion, that snapshot can still contain deleted observations and can be restored if primary authentication fails. Define deletion across primary, backups, raw journals, extension queues, derived facts, future sync replicas and any incident/quarantine copies. Encryption does not make deletion semantics automatic.
3. **Harden Electron boundaries.** Add navigation allowlisting, IPC sender validation, payload schemas and a suitable content security policy. No exploit was demonstrated here; these are missing defence-in-depth controls at sensitive boundaries.
4. **Replace decorative privacy controls.** [YouScreen](C:/Users/Owner/Documents/ATIRA/src/screens/YouScreen.tsx:54) keeps “Process raw signals locally” and “Quick confirmation prompts” only in component state. They are not persisted settings and do not control processing/prompts. Close-to-tray looks like an interactive switch but its handler does nothing. Remove, make genuinely read-only, or implement these before presenting them as user controls.
5. **Triage dependencies and sign releases.** Review the 52 audit findings, especially Electron, without interpreting raw counts as exploit counts. Pin and test supported compatible upgrades. Add CI checks, installer smoke tests, code signing and a signed update/rollback strategy. Synchronize version metadata and make source/build identity visible in diagnostics.

The web development store is not the encrypted installed store. Treat live-data browser development as a sensitive environment; avoid casually implying all views share the same protection. The local collector currently makes that distinction especially important.

The [federated data-plane decision](C:/Users/Owner/Documents/ATIRA/Docs/decisions/0012-policy-aware-federated-data-plane.md) is directionally sound: source-local processing where required, encrypted replication where permitted, blind relay rather than a mandatory central plaintext lake. It is not implemented sync. Encryption alone neither authorizes transfer nor prevents an assertion from revealing private information.

Before external beta, obtain a focused privacy/legal review of purposes, health-data handling, retention, consent, export/deletion, subprocessors and profiling. EU guidance distinguishes ordinary lawful bases from the extra conditions for sensitive data; do not equate a generic “track me” consent with every possible inference. A personal advisory insight is not automatically an Article 22 legally significant decision, but employer/insurance/medical use would materially change the risk. See [EDPB small-business guidance](https://www.edpb.europa.eu/sme/be-compliant/process-personal-data-lawfully_en). This audit is not legal certification.

## 6. The ontology: a promising scaffold, not yet a general brain

### What is genuinely good

The engine separates facts, episodes, recurring contexts, competing hypotheses, predictions and reviewable decision records. It preserves alternative explanations, carries provenance and policy, and has synthetic tests resembling your Monday/Wednesday/Friday meeting example. This is a much better starting point than an LLM asked to invent a narrative from a CSV.

### Where it falls short

- **All current hypothesis generation depends on heart-rate response.** Without a suitable physiological response/comparison, [hypothesisEngine](C:/Users/Owner/Documents/ATIRA/src/ontology/hypothesisEngine.ts:54) produces no hypotheses. Desktop-only routines, late use, interrupted work and behavioural recovery need their own families now.
- **Episode labels exceed observations.** Teams or Zoom in the foreground becomes a meeting; that may actually be chat or administration. The fallback recurring key uses application, rounded duration and UTC start hour. It cannot distinguish two different recurring calls of similar length, and local weekdays/DST may diverge from UTC variants.
- **The context engine ignores important semantics.** Daily steps can become minute-level exertion; sleep stages/awake records require proper treatment; sample density affects unweighted HR means; quality and temporal precision do not consistently gate physiological contrasts. Interaction context assigns whole intervals using dominant state rather than the measured interactive/passive durations already available.
- **Current confidence numbers are hand-built scores.** They are not calibrated probabilities. The most responsive weekday is selected from the same data used to support the claim. Small comparison groups and many potential searches can make chance patterns look meaningful.
- **User agreement is over-weighted.** A “yes” can force confidence to at least 0.9. Agreement should become a separate confirmation fact, not certify objective physiological causality.
- **Learning is not yet durable.** Previous hypotheses and feedback are arguments to pure functions. The application needs a persistent hypothesis/prediction/correction ledger, revisions and dependent-inference invalidation.
- **Cross-day analysis is basic.** The separate longitudinal association module is same-day Pearson correlation, with simple coverage/history gates. It does not model delayed effects, weekdays, trends, autocorrelation or discovery-versus-validation samples. Its requirement for different source types also excludes useful relationships within desktop behaviour. Different source labels do not themselves establish independence.
- **Graph construction is not causal learning.** Temporal edges are helpful indexing/provenance; a “precedes” edge is not evidence that morning activity explains evening behaviour. Dense pairwise comparisons and whole-history filtering will become expensive.

### What a more intelligent engine should do

Use this progression, with a durable audit trail at every step:

`quality-controlled facts → meaningful episodes → comparable contexts → candidate explanations → future tests → revised personal tendencies`

The data contract needs occurrence time, receipt time, timezone/offset, sensor and algorithm identity, native granularity, reliability/coverage, permission lineage and missingness. Raw counts, aggregated totals and event intervals must be distinct types, not values with interchangeable timestamps. A daily step count can contextualize a day; it cannot say a person was moving during a particular meeting.

Every new event should be checked against **relevant** historical, concurrent and future context at several horizons: minutes, preceding night, previous day, week and longer routine. Relevance retrieval is not abandoning “every datapoint can matter”; it is making that ambition computationally and statistically usable. A raw second-by-second all-pairs search is expensive and creates a flood of spurious relationships.

Start with five candidate families, only publishing the ones supported by available sensors:

| Family | Useful potential assertion | Required restraint |
| --- | --- | --- |
| Digital routine | “Your evening sessions shifted later this month.” | Compare equivalent recorded exposure and separate weekends |
| Interruption/recovery | “After communication-heavy blocks, your next sustained creation session starts later.” | Process usage indicates activity, not the quality of output |
| Late use → next day | “Later finishes are followed by later starts or more fragmented morning sessions.” | Align previous-day predictors; avoid claiming sleep without sleep data |
| Movement → return to work | “Walking breaks are followed by longer uninterrupted sessions than desk-only breaks.” | True movement intervals, comparable breaks, no causal promise from correlation |
| Physiology around recurring episodes | “This recurring call shows a larger response, even after accounting for recent exercise.” | HR resolution, valid baselines, actual comparable episode identity and alternative explanations |

These are examples of desired outputs, **not discoveries about this user**.

Use robust per-person baselines, effect sizes and denominators, matched contexts, hold-out future occurrences and explicit disconfirming evidence. Test separate explanations with genuinely different predictions: exertion predicts elevated *pre-event* HR tied to movement; episode-linked response predicts change around event onset in non-exertion cases. Simply predicting another elevation does not distinguish them.

A constrained language model can later propose candidate questions and explain validated records. It should not decide that a sparse daily aggregate is an exact sensor reading, create missing facts, or turn its fluent confidence into a statistical score. Keep raw evidence private by default; any hosted interpretation requires a specific consent/policy and threat-model decision.

Be assertive at the right level. Immediate factual observations do not need 28 days. Provisional comparisons can earn their place earlier; recurring explanations need repetition; broader tendencies need stable predictive value across contexts. Put limitations and alternatives behind “Why ATIRA thinks this,” rather than repeatedly weakening every headline. Still do not call physiological arousal “fear of your boss” without distinguishing evidence.

## 7. UI and UX: keep the visual system, change the value hierarchy

The ivory/ink/teal palette, system typography, restrained colour and three main destinations suit a private reflective product. The current appearance is modern without being sterile. I would preserve it, not spend the next cycle on another aesthetic reinvention.

The issue is that the experience still spends too much space describing its own operation and too little delivering understanding.

### Specific improvements

- **Timeline:** one readable day summary, meaningful episodes and the existing app/browser drill-down. Put source diagnostics behind a compact status control. Keep granular engagement states and raw sessions out of the default timeline, as requested.
- **Patterns:** lead with the best supported finding, then what changed, then a prediction being tested. Collapse repetitive “still learning” / “no pattern claimed” panels into one useful empty state. A user with history should not appear perpetually reset because the 7-day tab never qualifies for established insights.
- **Fix coverage vocabulary:** Patterns' 100% means every selected day has *some* qualifying activity, not 100% recording. Timeline coverage is activity divided by the span between first/last blocks; ten consecutive observed minutes can look like 100%. Call the first “days with records,” the second something accurate or replace it with heartbeat-based monitoring coverage. Add understandable last-seen information rather than a falsely precise percentage.
- **Separate category from purpose:** Chrome, Word or high interaction is not automatically productive work. At review time, all recorded time in the selected week had unknown purpose. Ask one high-value batch question such as whether a recurring context is usually work, rather than a daily tax of classifying every interval. Retain “unknown” internally; explain it without making the user feel setup has failed.
- **Connections:** progressive onboarding — activate one useful source, confirm recording, offer the next sensor when it unlocks a specific question. Do not show seven equally weighted unavailable domains as though they are ready features.
- **Corrections:** let users say “not a call,” “sensor wrong,” “wrong explanation” or “this changed.” Those answers revise different objects. Show how feedback changed the next conclusion; do not merely save a correction count.
- **Notifications:** useful insight or sustained genuine data interruption, with user controls and rate limits. No escalating blame-oriented “you force quit” messages inferred only from missing uploads.
- **Accessibility:** main navigation has tab roles, but domain/range controls and several actions lack consistent roles/selected-state labels. Keyboard, visible focus, touch targets, zoom and contrast need a dedicated validation pass. No accessibility conformance claim is warranted yet.

The highest-value UX change is to make the first week rewarding without fake certainty. Even before multi-source explanations, accurately show a changed routine or a recurring timing pattern, and identify the exact next signal that would test it.

## 8. Phones, Apple and the data plane

### Do not delay the existential iPhone test until the end

Your belief that iPhone support is essential is a product constraint, not a technical detail to park indefinitely. Test the critical access path early, in parallel with Windows repairs, before treating complete cross-device screen activity as a guaranteed commercial feature.

Apple's normal [DeviceActivityReport](https://developer.apple.com/documentation/DeviceActivity/DeviceActivityReport) sandbox blocks network requests and movement of sensitive content outside the extension's address space. “Keep raw data on the iPhone and export an ontology” is not an automatic permitted escape hatch. Nor does device-local residence imply that an unrelated app process or extension can consume the data. The current federation document's idea of moving context onto the restricted *device* needs an extension-specific feasibility test, not just a storage diagram.

There is a separate [approvedWithDataAccess](https://developer.apple.com/documentation/FamilyControls/AuthorizationStatus/approvedWithDataAccess) route, with documented EU device/location and EU Apple Account conditions. It is not a worldwide replacement for the normal report sandbox. Investigate the exact entitlement, available granularity and terms on a real device; do not make international promises from an EU-only experiment.

The iOS test needs reliable Mac/signing access, a physical iPhone, and preferably an iPad for the multi-device question. Prove selected-app monitoring/reporting, actual usable timing/granularity, restart/background behaviour, permissible cross-source computation and permitted export separately. A convincing submission cannot overrule an API boundary. Likewise, a working development build is not evidence of distribution entitlement approval.

HealthKit is a different channel, not the same restriction as Screen Time. A compatible wearable may already write usable sleep/HR data into the user's Apple Health store, but confirm what is actually present on this user's device. Empty reads must remain unknown: [Apple explicitly hides read-denial status](https://developer.apple.com/documentation/healthkit/hkauthorizationstatus), so an empty result does not establish no sleep or no health measurements.

On Android, use separate adapters for app usage, location and health, with user-granted access. [Health Connect requires Google Play services](https://developer.android.com/health-and-fitness/health-connect/availability); it is not a universal fallback on non-GMS Huawei devices. A swipe from recents, an OS termination and Settings → Force Stop are different lifecycle events. Android documents a stopped state that persists until user interaction, and Android 15 cancels pending intents on force-stop. Scheduled self-reminders are not a reliable way to defeat it. See [Android 15 behaviour](https://developer.android.com/about/versions/15/behavior-changes-all) and [foreground-service user stopping](https://developer.android.com/develop/background-work/services/fgs/handle-user-stopping).

### My architecture recommendation

Keep the Expo/React Native app and shared TypeScript inference code. Use small native adapters for platform-restricted capabilities; “cross-platform app” does not mean one cross-platform permission or one collector implementation. Electron remains a reasonable desktop shell, with OS-specific collectors. A native macOS collector is still a separate implementation/permission/distribution task, not a Windows binary copied to the Mac.

Build toward three explicit boundaries:

1. **Source-local store and processing:** authoritative measurements, coverage and corrections; restricted data remains inside its permitted process/device boundary.
2. **User-owned encrypted replication:** permitted facts and preferences shared between authorised devices through a relay, with stable IDs, offline queues, revocation, key recovery and deletion/conflict semantics.
3. **Connector/operations services:** provider-specific OAuth, notifications and operational metadata, with their own disclosed trust boundaries. A service that reads provider health responses is not a blind ciphertext relay. Do not ship a commercial provider client secret inside every desktop/phone executable.

Choose the hybrid direction, but implement it incrementally. First make two devices exchange synthetic then consented permitted observations, deduplicate offline replay, propagate a correction/deletion, and recover from key loss. A user-maintained personal server is an advanced option, not a default onboarding requirement for consumers. A conventional cloud lake is simpler centrally but conflicts with restricted sources and ATIRA's strongest trust proposition.

Require a useful partial product when any one adapter fails. Location can add context and richer chronology without being a prerequisite for a useful desktop day. Sleep/HR can unlock physiological explanations without complete iPhone app usage. Do not frame partial evidence as complete coverage, but do not make every absent sensor invalidate everything.

## 9. What to do instead of waiting for Huawei

Huawei is a real dependency issue. The rejection supplied by Huawei requires a released app for the individual route, excludes the requested health-data access for individual developers, objects to sign-in-free authorisation and asks for justification of the historical window. Publishing an Android shell and narrowing permissions does **not** itself unlock heart rate and sleep. Enterprise eligibility, data-type approval and implementation remain separate questions.

Keep that work as an optional provider track. Do not build and publish an otherwise premature mobile app solely to satisfy a gate that still excludes the principal data you want.

The next sensor should be selected by **demonstrable access to timestamped HR and sleep**, not familiarity with a brand. First inspect which phone/watch you already own and which measurements genuinely reach Apple Health or Health Connect. No adapter creates measurements a provider never writes there.

A concrete alternative worth a small feasibility test is [Polar AccessLink](https://www.polar.com/accesslink-api/): it documents OAuth client creation for registered Polar Flow users and endpoints for sleep and continuous HR. Its v3 continuous-HR data is sampled at five-minute intervals, with training HR handled separately. That can support repeated episode-level contrasts, not every instantaneous spike. This requires supported Polar hardware, consent and compliance with its API licence; it does not unlock your Huawei watch, and is not a purchase recommendation. Confirm a usable real sample before committing to a full adapter or new device.

Write a provider contract covering data types, sample cadence, timestamp semantics, source/device identity, wear detection, gaps, latency, backfill limits, corrections, licence and transfer policy. A marketing badge reading “heart rate supported” is not enough. Add contract fixtures, then validate raw-vs-imported counts privately. Keep provider-specific quirks out of the ontology.

## 10. The screenless-band idea: real, potentially valuable, not yet a pivot

### Does this category exist?

Yes. [J-Style/Jointcorp](https://www.jointcorp.com/product-cat/smart-bands/) advertises screenless bands and iOS/Android Bluetooth SDKs/protocols; onboard GPS for the particular screenless model was not established in this review. [JiAi/ImmeCare's L25S](https://www.immecare.com/product/screenless-fitness-tracker/) is marketed as screenless with GPS and Bluetooth/4G connectivity. Its public listing does not establish usable timestamp-level SDK access, tested battery performance or measurement accuracy. These are supplier claims and due-diligence leads, not independently validated products or endorsed vendors.

The key question is not “can we put our logo on a band?” It is **can we own a dependable, consented measurement path that supplies the timing and quality our explanations need?**

| Hardware route | What it buys | What it does not buy |
| --- | --- | --- |
| BLE band using phone GPS | Controllable physiology SDK and potentially simpler pairing | Independent location while phone/app is unavailable |
| Onboard GNSS + local storage | Position/health recording without phone execution; later backfill | Immediate remote upload or automatic all-day location unless firmware supports it |
| Onboard GNSS + cellular | A phone-independent recording/upload path, where coverage and battery permit | Free connectivity, unlimited battery, indoor GPS certainty or phone Screen Time |
| Existing supported wearable | Faster software/insight validation without manufacturing operations | Full control over sample cadence, APIs or future commercial terms |

Distinguish connected GPS from real onboard GNSS. Distinguish workout GPS from autonomous all-day recording. Indoor GPS may be poor; places need accuracy-aware inference, not precise-looking coordinates. Choose event/adaptive location sampling from the explanatory need, rather than a promise to ping GPS constantly.

### A meaningful new iOS opportunity

[Apple TN3115](https://developer.apple.com/documentation/technotes/tn3115-bluetooth-state-restoration-app-relaunch-rules) documents an iOS/iPadOS 26 exception allowing relaunch for apps using AccessorySetupKit to set up Bluetooth accessories. [Apple's DTS discussion](https://developer.apple.com/forums/thread/840468) confirms the intended exception and recommends direct accessory interaction rather than relying on repeated background advertisements. This makes an owned BLE accessory more interesting than the blanket earlier assumption that force-quit necessarily ends every possible data path.

Treat it as a physical-device research opportunity: supported OS, properly set-up accessory, state restoration, connection changes and data transfer all need testing. It does not grant Screen Time access, unrestricted execution or a guaranteed continuous GPS service. Autonomous recording plus later backfill is still the more durable design principle.

### Hardware sample acceptance criteria

Before ordering stock, obtain protocol documentation and test a few samples:

- Read timestamped HR, accelerometer/activity, wear detection, battery and sleep records, not merely proprietary daily “stress” scores.
- Establish cadence, aggregation, timestamp drift, algorithm/firmware versions and known limitations. Compare representative recordings with a suitable reference; a sensor chip's specification does not validate the finished band.
- Prove encrypted pairing, exclusive ownership/revocation, offline storage duration, sequence IDs, reconnect and complete backfill after phone loss/termination and band reboot.
- If location is required, demonstrate independent GNSS, autonomous recording, accuracy metadata and battery consumption under the exact intended schedule.
- Clarify whether the supplier cloud is mandatory, who receives data, hosting/subprocessors, commercial SDK rights, firmware access/update support, ownership of algorithms and continuity if the supplier disappears.
- Test 14-day real wearing: comfort, charging, missing sleep, signal quality during motion, skin/contact variability and actual useful insight yield.
- Obtain actual quotations for samples, minimum order, tooling, firmware changes, landed cost, replacements, certification and cellular subscriptions. None were obtained here.

Selling branded hardware adds inventory, warranties/returns, charge/battery problems, firmware support, logistics and product compliance. EU guidance imposes responsibilities on importers; putting radio equipment under your own trademark can also make you the manufacturer for regulatory purposes. Supplier badges are not a substitute for model-specific documentation and advice. See [EU product compliance](https://europa.eu/youreurope/business/product-rules-compliance/general-product-compliance/index_en.htm) and [Radio Equipment Directive](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A32014L0053). Do not repeat unverified medical, blood-pressure or non-invasive glucose claims in ATIRA marketing.

**Decision:** investigate a band as an optional controlled sensor and future bundle. Advance to a hardware pilot only if it materially improves recording, onboarding or insight quality over supported existing devices. Advance to inventory only after software retention and unit economics justify it. This is a valuable option, not the next core build.

## 11. Product and business direction

### Who should the first product serve?

Start with willing individuals doing substantial computer work, already interested in self-understanding, ideally with one compatible wearable. Independent knowledge workers/founders are a sensible initial hypothesis because Windows evidence is already available and work/rest boundaries recur. This is a proposed customer segment, not a segment validated by customer data.

The value proposition is not “we count more things.” It is “we notice relationships across your life with much less effort from you.” Sell insight and control, not surveillance or a universal productivity grade. Employer monitoring would alter consent, incentives and trust; it should not be the near-term revenue shortcut for this product.

### Competition and differentiation

[Exist](https://exist.io/) already combines automatic sources and manual entries for personal correlations and summaries. [Rize](https://rize.io/) already offers automatic desktop time analysis and focus features, currently with a substantial team/client-work proposition. Cross-source dashboards and time tracking are therefore not an uncontested category. These sites establish positioning, not independent proof of efficacy or customer satisfaction.

ATIRA's proposed wedge is more passive episode-level reconstruction, explanations that distinguish competing causes, future predictions and an evolving personal model with inspectable revisions. A band could support that wedge through better data, but generic OEM hardware alone would not be a defensible moat.

The defensible assets would be reliable adapters, validated per-person inference, a longitudinal correction/prediction system, useful context with little manual effort, and earned trust. A large private data pile, an “AI” label, or a pretty dashboard is insufficient.

### Commercial approach

Default to a consumer subscription, initially bring-your-own-device; later offer an optional compatible-sensor bundle if it demonstrably reduces friction. Do not choose final pricing before testing willingness to pay and delivering repeated value. Do not require a hardware purchase to try whether the intelligence is useful.

Calculate contribution margin per retained user: subscription net of tax/store/payment fees, connector/inference/relay costs, support and refunds. A hardware bundle adds landed cost, fulfilment, replacements, warranty reserve, financing inventory and any cellular expense. Upfront band revenue is not the same as recurring margin. Keep a simple cost model; this audit has no supplier quotes, customer acquisition costs or observed retention from which to estimate financial viability.

Trust must be part of the business model: no sale of personal traces, no advertising based on health/personality inferences, visible pause/export/delete and an honest supported-device list. If optional hosted AI is added, show exactly what leaves the device and why.

### The proof to seek

Run a small opt-in alpha of roughly 5–10 target users for 2–4 weeks after reliability repairs. These are proposed experiment sizes, not evidence of statistical sufficiency. Look for:

- A genuinely new and credible insight each week, not merely an app ranking.
- Continued wearing/recording without daily troubleshooting or manual classification chores.
- Users returning to Patterns and explaining why a finding mattered, rather than admiring the interface once.
- Corrections improving later predictions, with false-positive rate and retractions tracked.
- Interest in paying to retain the service, not only curiosity about a free experiment.

Measure recording continuity against explicit eligible monitoring windows, insight support against comparable observed episodes, and retention per cohort. Do not optimise raw observation counts, hours labelled productive, or number of notifications. A model can maximise all three while making the product worse.

## 12. Recommended sequence and acceptance gates

These are dependency gates, not promised delivery dates. Work can overlap only where doing so does not obscure validation.

| Stage | Work | What must be true before moving on |
| --- | --- | --- |
| 1. Trustworthy Windows alpha | Fix gap/session boundaries, checkpoints, durable writes, transactional mutations, status/coverage, local API auth, deletion copies and decorative controls; triage runtime advisories | Sleep/resume, crash/restart, long gaming, browser offline replay, disk-full and concurrent-save tests show honest gaps, no inflated time and no acknowledged data loss |
| Parallel: iPhone feasibility | Time-box the physical-device Screen Time/HealthKit/privacy-boundary investigation, with stable Mac access | Written matrix of what is accessible, where inference can run, what can transfer and what remains approval-dependent; no universal phone-usage promise |
| 2. One second source | Choose one actually accessible health path; import HR/sleep with precision, coverage and backfill contracts | A real consenting user's measurements match source counts/timing; gaps, duplicates and changed permissions are handled |
| 3. Closed intelligence loop | Add useful desktop-native families and one available cross-source family; persist hypotheses, predictions, feedback and revisions; connect live Patterns | A user can inspect why, correct a claim and see the engine revise or test it against a later event |
| 4. Two-device private continuity | Mobile place capture, permitted encrypted replication, recovery/revocation/conflicts/deletion | Desktop and phone observations arrive under one person without duplicated person-time or leakage of restricted evidence |
| 5. External paid-product experiment | Supported-device onboarding, release/update/support process, narrow privacy review, small opt-in cohort | Repeated user value and actual willingness to pay; manageable support load |
| Optional sensor track | Documentation/sample due diligence and firmware/SDK tests | Better recording or insight yield than alternatives, acceptable economics and no mandatory opaque cloud; then consider branded pilot |

### If we start the next development task tomorrow

Choose **Stage 1: trustworthy Windows alpha**, not another visual redesign. Begin with A1/A2/A3/A5 plus journal durability and truthful heartbeat status; convert diagnostic cases into desired-behaviour regression tests. Address the sensitive local API and deletion-backup risks before inviting other users. Keep the current UI visual language and limit UX changes to honest controls and clear status.

Then connect the personal-model pipeline to Patterns with desktop-only hypotheses so health-provider approval cannot leave the product perpetually saying “still learning.” Select the first HR/sleep path from real access, not hope. Run iPhone feasibility in parallel because it can change the supported product promise. Explore band samples only after the concrete requirements above are defined.

### Decisions not needed today

We do not need to commit to an enterprise Huawei account, publish a premature Android app, purchase a thousand bands, settle worldwide iOS export policy by argument, build a central cloud data lake, or redesign the brand again.

We do need to establish that ATIRA can **remember reliably, explain something worthwhile, and improve when corrected**. If that loop works, the larger life-intelligence vision becomes a credible progression rather than a collection of individually impressive prototypes.
