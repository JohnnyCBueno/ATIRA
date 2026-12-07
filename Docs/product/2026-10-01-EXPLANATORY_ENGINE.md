# From observed patterns to competing explanations

**Later extension (3 October):** see [Collection-aware desktop explanations](2026-10-03-COLLECTION_AWARENESS.md) for the current capture gates, uncertainty bounds, prospective skips and engine v6. The implementation/release evidence below records the preceding stage; its prepared installer does not include that later extension.

This stage connects an explanatory layer to the **live persisted Patterns pipeline**. It is not another disconnected demonstration. It covers two concrete desktop cases; it does not yet wire the separate physiological-episode engine or unavailable health/location streams into discoveries.

The installed 1.0.11 process is untouched. Source/release preparation does not interrupt its real-day and overnight validation.

## The product change, in plain language

Previously ATIRA could say “your recorded work finishes later” and list workload or schedule changes as possibilities. It now asks additional questions of the same recorded days: did total work time increase, or did it just start later? One observable contrast can support one explanation and challenge another.

The same applies to entertainment during learned work hours. ATIRA compares recorded work as well as entertainment. An extra hour of Netflix alongside unchanged work is different from an extra hour of Netflix alongside a drop in recorded work. Neither establishes whether obligations were neglected.

An observation can be well supported while its explanation remains unresolved. The engine does not force a winner when rival signatures conflict. A leading explanation is phrased directly and marked **Working explanation**, with the discriminating tests available under **Why this?**

## Four executable cases

| Recorded change | Competing test | Result |
| --- | --- | --- |
| Later finish, unchanged start, more total recorded work | Expansion versus schedule shift | Expanded recorded work day leads; increased demand is the explanation to test |
| Later finish and start, similar total work | Expansion versus schedule shift | Later-shifted schedule leads |
| Entertainment rises, usual-window and total recorded work stay near baseline | Displacement versus additive leisure | Added break/leisure leads |
| Entertainment rises while usual-window and total recorded work both fall | Displacement versus additive leisure | Displacement is worth testing; this is not a laziness verdict |

Different application tasks or collection coverage remain an explicit unresolved rival. This stage cannot independently distinguish them; it does not award support merely because that rival is conceivable.

## How the comparison works

1. Existing device-context eligibility gates supply completed, non-overlapping weekdays. Each computer has its own baseline. Calendar declarations and device roles are not observation substitutes.
2. Historical and three recent days are disjoint. Each recent weekday has at least two earlier matches; the full eligible history spans at least two weeks. Historical work days require an hour of classified work spread over at least three hours; recent days require an hour of observed activity.
3. Each test compares individual recent days with the median of earlier matching weekdays. At least two of three days must show a supporting or opposing signature.
4. Expanded work: total work rises by at least 30 minutes, while observed work starts stay within 30 minutes of the baseline. Later-shifted schedule: starts move at least an hour later while total work stays within 20 minutes.
5. Displacement: both usual-window and total work fall by at least 30 minutes. Added entertainment: usual-window work stays within 20 minutes, and total work does not fall by more than 20 minutes.
6. All required tests must support a candidate before it can lead. Opposing tests or a failed prospective check leave it mixed. There are no invented probability percentages.

These thresholds are initial, inspectable engineering rules—not validated causal estimates or calibrated statistical significance. Complete source lineage includes historical controls and opposing recent days, not just conveniently supportive observations. Explicitly mocked, low-quality and future-captured observations are excluded from the live pattern inputs. Report-extension-only and aggregate digital evidence are already excluded by the session normalizer.

## Later evidence can make ATIRA change its mind

On first appearance, each rival makes one measured forecast. Its weekday baselines, device, classification/role context and creation time are persisted **before** any outcomes. Refreshes cannot move the baseline to fit the answer.

- Expanded work predicts more total recorded work on later matching weekdays.
- A shifted schedule predicts later recorded work starts.
- Displacement predicts reduced usual-window work on later days that actually contain at least 30 minutes of entertainment in that window.
- Added entertainment predicts near-baseline usual-window work on those later entertainment days.

Only days that began after forecast creation and have completed by evaluation can count. There must be an hour of non-overlapping observed activity. Missing days, today's incomplete day, another device, unmatched weekdays and missing work-start measurements do not become successful outcomes. Each distinct day counts once.

Two supportive days out of three support the measured forecast; otherwise it is weakened. Fewer than three eligible days after the 14-day horizon is inconclusive, not a pass. A changed classification rule or device role invalidates the frozen measurement definition. A completed result remains stable through later refreshes.

Forecast success supports **one measured signature**, not the whole causal story. More recorded work does not by itself prove more workload. Less recorded work does not prove avoidance. Later checks can run even when the original discovery becomes dormant, so disappearing eligibility cannot silently hide a failed prediction. Changed-mind text identifies the earlier leader and whether it was replaced or became unresolved.

## Corrections are specific and durable

The existing discovery feedback remains separate from new explanation feedback. You can accept the observation but reject “expanded work,” for example, without denying that late application use occurred.

Explanation rejection removes that candidate from leadership and survives refresh, revisions, repository reload and dormant periods. It remains rejected until you undo it. Positive feedback is recorded as your experience; it does not turn an untested candidate into sensor-supported evidence or inflate a confidence percentage.

Web repository mutations are serialized; native SQLite writes use the existing exclusive transaction path. Reconciliation preserves current corrections, frozen baselines and completed outcomes against stale engine computations. Deleted source lineage prevents stale discoveries/predictions being reinserted. Explanation feedback and forecasts remain local; paired file exchange still transfers only permitted observations, not a user's correction or personality model.

## Audit and implementation

- `src/ontology/behaviorExplanationEngine.ts`: discriminating signatures, future checks and ranking.
- `src/analytics/deviceContextPatterns.ts`: matched cohorts supplied by real device-context detections.
- `src/analytics/behaviorPatterns.ts`: engine v5; persistent forecast evolution, explanation corrections and stale-write reconciliation.
- `src/components/ExplanationReview.tsx`: leading explanation, rivals, test results, future checks and per-explanation controls in Patterns → Discoveries → Why this.
- `src/data/explanationLedger.test.ts`: reload, concurrent correction, undo and deletion regression.
- `src/ontology/behaviorExplanationEngine.test.ts`: four scenarios, conflict, source gates, prospective timing, failure, missing evidence, role/rule invalidation, correction and provenance.

The existing `ontology-0.1.0` physiological engine retains its separate contracts and synthetic tests. This desktop stage is `device-explanations-1`, not a claim that all physiological hypotheses are now live.

## Next sensible expansion

First verify this review interaction and actual later-day results after release. Then extend the same discriminating-test contract to application interaction changes and cross-device work/personal sequences. Independent location, sleep or physiology can add explanatory value when real permitted streams arrive; absent sensors are unresolved tests, not negative evidence. Predictions should remain scoped and source-traceable before promoting broader personal tendencies.

Physical-device and visual/native-dialog verification remain separate release gates. No user's history, running app, validation baseline or keys were changed by this implementation.

## Verification and prepared release

- TypeScript check passed; 160 source tests, 53 desktop/connector tests and three validation-checker tests passed: **216 automated tests**. Scenario data is synthetic test input, not a claim of measured behaviour by the owner.
- Two of the source tests render the explanation component to static markup using mocked React Native primitives, checking leader/detail presentation, readable times, labelled feedback controls and busy state. This is not visual layout QA or an actual click-through.
- Production web export and Windows x64 Squirrel build passed. The final 1.0.12 renderer contains this explanation stage; no installed process was updated or launched.
- Prepared installer: `C:/Users/Owner/Documents/ATIRA/out/make/squirrel.windows/x64/ATIRA-1.0.12 Setup.exe`; 147,725,824 bytes. SHA-256: `5C604058A6772B04E3EFC012BB550214A1F67A14BB91C5CBC2DD533A3D9E8B7A`. This replaces the earlier preparation artifact at the same path, not an installed release.
- Installer remains unsigned. Package inspection found zero runtime private-data/credential files and zero test files. Read-only process inspection still showed installed 1.0.11 executables.
- Native SQLite execution, final visual interaction, actual two-device behaviour and real prospective prediction outcomes remain unverified. Keep the installed alpha's validation running; do not install this preparation build just to see the new explanation cards.
