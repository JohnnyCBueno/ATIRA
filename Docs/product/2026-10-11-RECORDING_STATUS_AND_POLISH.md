# Recording status and insight presentation

Source increment, 11 October 2026. This follows the device-scoped insight increment; it does not update the running Windows alpha.

## Completed

- Sidebar, top bar, connection rail, Timeline, Patterns and You use one desktop recording assessment. Capability or process availability alone cannot light the green recording indicator.
- Green requires recent verified sampling and a successful import within two minutes. Sampling with delayed imports has its own state. Paused, offline, stale and unverified reports stay distinct.
- Health expires on a 15-second UI clock, independently of the 30-second import poll. Invalid/future heartbeat timestamps cannot establish live collection. Idle sampling does not require a new active-application record to be healthy.
- Failed health checks preserve the last successful import/capture metadata without upgrading operational state. Failed IPC control checks no longer abort startup; background status-storage failures are surfaced rather than becoming unhandled rejections.
- Current-installation import freshness and the latest saved desktop capture across the view are explicitly separate facts. A peer's saved history cannot verify this installation's recording.
- Today without a stored day remains an empty, selectable display placeholder—even after choosing a historical date. It is not written to the repository and contributes no invented events or usage. Empty reconstructed days hide misleading zero-activity metrics.
- Recording warnings remain visible, but detailed dates/reasons are expandable. Raw website totals containing flagged days are behind a separate disclosure so they do not compete with interpretations based on unflagged evidence.
- Patterns has a compact recording notice, on-demand freshness details, shorter device-scope copy and accessible calendar-day chart controls. Connection cards wrap at narrow widths. Preview pairing copy no longer asserts that an unverified installed collector is running.

## Verification

- `npm run check`: TypeScript plus 226 source tests and 54 desktop tests.
- `node --test scripts/desktop-alpha-validation.test.mjs`: three validation-method regression tests. This is not a new real-day/overnight validation result.
- `npm run export:web`: production export.
- Browser review against existing local preview history: old captures are labelled stale consistently; today's empty view does not silently show October 1; historical/today round-trip navigation works without reloading; recording metadata, warning notes and raw totals expand correctly.
- Responsive review at 402 and 1280 pixels: no document-level horizontal overflow; narrow connection cards remain legible. No browser runtime errors observed during review. Temporary viewport overrides reset.
- Private review screenshots stay in ignored `desktop/data/validation/status-polish-2026-10-11/`, not release artifacts.

## Not claimed

This does not reconcile the preview's older cache with the installed encrypted repository, erase anomalous history, establish complete collection coverage, or solve Apple/Huawei permission gates. It does not change collection permissions, keys, alpha baselines or the installed app. Recent-sampling/import combinations have regression coverage; they still require installed-build verification after packaging.

## Next contained increment

Superseded by the user's request to continue source improvements before updating/installing the desktop app. The next completed source increment is documented in [day explanations and context](2026-10-11-DAY_READOUT_AND_CONTEXT.md). Packaging is deferred. When authorized later, prepare a fresh Windows package and verify retained history/live imports; do not reuse an older 1.0.12 installer or bypass the alpha's restart/validation constraints.
