# iOS Screen Time strategy

**Status:** Reviewed research strategy; not implemented
**Last reviewed:** 2026-09-20

## Objective

ATIRA needs iPhone and iPad digital activity as device-qualified evidence for reconstructing attention, routines and interruptions. It does not require a forensic process log, but it must never present an approximation as an exact app transition.

Apple exposes several Screen Time mechanisms with materially different precision and data-movement boundaries. ATIRA will implement them as a capability ladder rather than assume one universal collector.

## Capability ladder

### 1. Exact on-device report

Use `DeviceActivityReport` to display Apple-provided Screen Time information inside ATIRA. The report extension is privacy-sandboxed and must not be treated as a route for exporting its values into ATIRA's unrestricted repository.

Product role:

- exact user-facing totals and breakdowns;
- trust and comparison against ATIRA's inferred sessions;
- no dependency from the ontology engine on extracting report contents.

### 2. Worldwide threshold research

With individual Family Controls authorization, selected application, category and web-domain tokens can be monitored using `DeviceActivityEvent` thresholds. Threshold callbacks report cumulative use inside a scheduled interval; they are not app-open or app-close events.

The research hypothesis is that short monitoring windows plus adaptive threshold ladders may reconstruct meaningful app-use episodes:

- dense, approximately minute-spaced threshold runs may support a sustained-use interval;
- an isolated threshold remains weak cumulative evidence;
- callback time is not an exact foreground-transition time;
- all-device activity events may provide an experimental phone-use envelope;
- missing callbacks never mean zero use.

This is not considered a production fallback until it passes physical-device ground-truth tests for callback delay, fragmentation, scale, reboot, battery, window boundaries and operating-system regressions.

### 3. Optional Shortcuts precision

Users may configure device-specific personal automations for important applications using app-open and app-close triggers that call ATIRA App Intents.

This can provide high-precision evidence and useful research ground truth, but it is optional because setup is manual, automations are device-specific and reliability must be validated. It is not the mass-market default.

### 4. Enhanced EU data access

Where Apple returns `approvedWithDataAccess`, ATIRA can use non-tokenized family activity information and direct `DeviceActivityData`. This is the preferred analyzable path for eligible customer installations.

Current documented constraints include:

- the customer device must be located in the EU;
- the signed-in Apple Account must use an EU country or region;
- only one app at a time can hold enhanced data access on a device;
- activity is available as aggregates such as hourly, daily and weekly segments, not necessarily exact foreground transitions;
- development success does not substitute for distribution and TestFlight validation.

## Policy boundary

Family Controls distribution requires Apple approval for the application and every relevant Screen Time extension. ATIRA must genuinely provide individual device-usage management for focus, productivity and personal attention. Screen Time cannot be a hidden surveillance feed or generic raw material unrelated to device management.

ATIRA's Digital Activity product area must therefore provide real user value such as:

- understanding digital attention and interruption patterns;
- application-use goals or boundaries;
- focus and recovery context;
- device-qualified usage review;
- user-controlled collection, correction and deletion.

No Screen Time data may be used for advertising, sold, used to deanonymize opaque tokens or shared contrary to Apple's current agreement.

## Data-residency rule

Until Apple entitlement review or explicit guidance establishes a broader boundary:

- raw Family Controls tokens remain on their originating Apple device;
- threshold callbacks remain on their originating Apple device;
- exact report-extension data never leaves the report extension;
- enhanced Screen Time activity remains on the authorized Apple device;
- Screen Time-derived assertions remain local unless their transfer is explicitly permitted;
- encryption is required but does not by itself make a prohibited transfer permissible.

Permitted context from ATIRA's encrypted user vault may be delivered to the iPhone or iPad so the shared ontology engine can perform cross-source joins locally.

## Device identity

iPhone and iPad remain separate evidence producers:

- ATIRA is installed and authorized on each device;
- each installation has its own local device and collector ID;
- token mappings are not assumed to transfer between devices;
- Shortcuts automations are configured separately;
- activity is never merged across Apple devices merely because the application alias matches;
- Screen Time's Share Across Devices setting must be tested enabled and disabled.

## Evidence model

The shared contracts must represent:

- source adapter and device;
- raw versus derived status;
- temporal precision and uncertainty;
- observation and authorization generation;
- monitoring window and threshold;
- callback time and `includesPastActivity`;
- source-health state and OS/framework version;
- data residency and transfer policy;
- supporting observation IDs;
- local-only evidence references in a decision record.

Suggested precision classes:

- `exact_transition`;
- `bounded_interval`;
- `approximate_cluster`;
- `hourly_aggregate`;
- `daily_aggregate`.

Suggested residency classes:

- `local_device_only`;
- `report_extension_only`;
- `e2ee_user_vault`;
- `provider_cloud`;
- `explicit_user_export`.

## Research harness

The first native implementation is an isolated research harness, not a production collector.

It should include:

1. Individual Family Controls authorization.
2. `FamilyActivityPicker` selection.
3. Local persistence of opaque tokens.
4. Apple-rendered labels plus explicit user aliases.
5. A Device Activity Monitor extension.
6. Configurable window duration and threshold ladders.
7. App-specific and experimental all-device events.
8. An append-only local callback log.
9. Authorization, schedule, callback, generation and source-health diagnostics.
10. Manual ground-truth open/close controls.
11. JSON/CSV experiment export initiated by the tester.
12. Pure deterministic threshold-clustering tests.
13. Separate iPhone and iPad experiments.
14. No production backend dependency or permanent import into personal history.

## Golden experiments

Compare manual ground truth against callbacks and reconstructed sessions for:

- one continuous session;
- two short sessions separated by minutes;
- sessions separated by hours;
- fragmented sub-minute checks;
- switching between two monitored apps;
- lock, reboot and Low Power Mode;
- one, five, ten, fifteen and twenty selected apps;
- one-, two-, three- and four-hour windows;
- iPhone and iPad with Share Across Devices on and off;
- TestFlight and distribution-signed builds.

Evaluate meaningful-session recall, false positives, duration error, boundary error, wrong-app assignment, micro-session suppression, battery cost and callback health.

## Go/no-go gates

Threshold reconstruction becomes a shipped source only if:

- Apple grants the required distribution entitlements;
- App Review accepts ATIRA's honest device-management purpose;
- controlled tests show useful session reconstruction;
- source-health degradation is detectable;
- battery and extension stability are acceptable;
- onboarding is tolerable;
- data residency complies with the current agreement.

Failure of the threshold experiment does not invalidate ATIRA. The product can still use exact on-device reports, enhanced EU data where eligible, optional Shortcuts precision, location, desktop, motion and provider sources.

## Official references

- [Screen Time technology frameworks](https://developer.apple.com/documentation/screentimeapidocumentation)
- [Family Controls](https://developer.apple.com/documentation/familycontrols)
- [Requesting the Family Controls entitlement](https://developer.apple.com/documentation/familycontrols/requesting-the-family-controls-entitlement)
- [DeviceActivityReport](https://developer.apple.com/documentation/deviceactivity/deviceactivityreport)
- [DeviceActivityEvent](https://developer.apple.com/documentation/deviceactivity/deviceactivityevent)
- [DeviceActivityData](https://developer.apple.com/documentation/deviceactivity/deviceactivitydata)
- [AuthorizationStatus.approvedWithDataAccess](https://developer.apple.com/documentation/familycontrols/authorizationstatus/approvedwithdataaccess)
- [Apple Developer Program License Agreement](https://developer.apple.com/support/terms/apple-developer-program-license-agreement/)
