# Personal ontology implementation review

**Status:** Pure engine implemented; awaiting product-owner review and real multi-source data
**Engine version:** `ontology-0.1.0`
**Rule version:** `recurring-response-1`
**Last updated:** 2026-09-20

## What now exists

ATIRA now has an executable personal-ontology pipeline rather than only a description of one.

1. Normalized observations retain their source, device, epistemic role, temporal precision, residency and transfer boundary.
2. Meaningful observations become reconstructed episodes without assigning unsupported intent.
3. Comparable episodes form recurring clusters using explicit keys where available and conservative application, duration, start-time and weekday fallbacks.
4. Every episode receives a before/during/after context envelope.
5. Physiological response, recent movement or workouts, sleep context and interaction shape can compete as explanations.
6. Competing hypotheses retain supporting, contradictory and limiting factors.
7. The leading hypothesis makes a falsifiable prediction about the next comparable occurrence.
8. Later evidence marks predictions correct, incorrect or inconclusive.
9. User correction can reject an interpretation without deleting its observations.
10. Every hypothesis produces a versioned decision record and can be exported as JSON or readable Markdown.
11. Every derived result inherits the most restrictive data boundary in its evidence lineage.

The engine is deterministic. The same evidence and versions produce the same result. There is no hidden language model deciding what happened.

## The worked scenario

The executable scenario creates six weeks of one-hour Teams sessions on Monday, Wednesday and Friday. Wednesday has a repeated heart-rate response.

When there is no preceding exercise, the engine selects:

> Wednesday is the most physiologically demanding recurring Teams session.

It keeps recent exercise, sleep, unobserved conditions and sensor coverage as alternatives. Because the pattern spans more than 28 days and repeats at least three times, it is eligible for `established_pattern`, but not a broad personal tendency.

When workout and movement evidence are added before every Wednesday occurrence, the leading explanation changes:

> The larger response around Wednesday is more consistent with activity immediately beforehand than with the episode alone.

The meeting-linked explanation remains in the ledger but is weakened. This distinction is central to ATIRA: the system attempts an explanation, permits competing causes and changes its mind when discriminating evidence changes.

The scenario also proves that the engine:

- creates a prediction for the next Wednesday occurrence;
- evaluates that prediction when new evidence arrives;
- rejects the hypothesis after explicit negative feedback while retaining the history;
- blocks a derived export when one supporting source is marked `never_export`;
- refuses to create the physiological hypothesis when only desktop sessions exist.

## Current maturity gates

These are initial engineering priors, not scientifically calibrated probabilities.

| Layer | Current gate |
| --- | --- |
| Active hypothesis | At least three sufficiently observed target occurrences, at least two comparable occurrences, and a meaningful difference |
| Established pattern | At least 28 days of history, at least three supporting occurrences and confidence of at least 60% |
| Personal tendency | At least 90 days, eight supporting occurrences, three evaluated predictions and at least 70% prediction accuracy |

Confidence is an ordering score. It is not yet a statement such as “there is a 78% statistical probability this is true.” Once enough labelled outcomes exist, it should be calibrated against prediction results.

## Decisions for product-owner review

The engine makes several deliberate product choices that should be challenged before the UI is built around them.

### 1. Assertiveness

The leading supported explanation is phrased directly. Uncertainty appears through maturity, confidence, alternatives and the evidence view rather than a disclaimer attached to every sentence.

Recommended position: keep this. ATIRA's value is interpretation, and the user has granted a mandate to make revisable judgments.

### 2. The meaning of “character”

The engine will not jump from one recurring meeting to a global trait such as “you are anxious.” A personal tendency remains scoped: for example, “you show anticipatory arousal around this class of recurring interaction.”

Recommended position: allow ambitious but scoped tendencies. Broad personality labels should require evidence across multiple kinds of situation and a separate future rule family.

### 3. Correction behaviour

A negative answer rejects the interpretation instance. It does not erase the underlying evidence or permanently ban the same hypothesis from being reconsidered after materially new evidence.

Recommended position: keep corrections reversible and visible. Later reconsideration should explicitly say what new evidence changed the judgment.

### 4. Recurring-event identity

The engine prefers a stable explicit comparison key. Until richer identity is available, it falls back to application, approximate duration, start hour and weekday variants. This can accidentally combine distinct Teams calls that look alike.

Recommended position: treat fallback clusters as provisional. Location, participant-safe aliases, calendar context and user confirmation may improve identity, but calendar remains declared context rather than proof of attendance.

### 5. Health language

The engine uses physiological context to explain life activity but does not diagnose stress, anxiety, illness or medical risk.

Recommended position: retain phrases such as “physiologically demanding,” “elevated response” and “recovery,” while reserving clinical language for sources and regulatory work that ATIRA does not currently possess.

### 6. Prediction as the promotion mechanism

Repetition alone can establish a bounded pattern. A character-level tendency additionally requires successful predictions on later comparable events.

Recommended position: keep prediction central. This prevents a memorable historical coincidence from hardening into a permanent story about the user.

## Contract for the future UI

The ontology gives the redesign a simple consumer surface:

- one direct headline;
- one short explanatory sentence;
- a maturity and confidence indicator;
- the scope in which the statement applies;
- an optional “Why ATIRA thinks this” layer containing evidence, coverage, alternatives, predictions and corrections;
- a visible changed-mind state when a prior judgment is revised.

The timeline should remain an elegant reconstruction. The ontology belongs primarily in Patterns, with evidence details available on demand rather than added as permanent timeline clutter.

## Important limits

- Only the first hypothesis family—differences in physiological response around recurring episodes—is implemented.
- Windows activity is still the only live personal activity source. Health and motion scenarios are synthetic until Huawei or another real source is connected.
- Episode identity and context features will need refinement using real data.
- Confidence weights and thresholds are engineering priors.
- There is no medical inference or causal claim.
- The event graph exists in memory but is not yet persisted or synchronized.
- Decision records exist in code but are not yet exposed in the consumer interface.
- Personal tendencies have a promotion contract, but the current synthetic suite does not pretend to validate an actual person over 90 days.

## Implementation map

- `src/ontology/contracts.ts` — graph, episode, context, hypothesis, prediction, tendency and decision-record contracts.
- `src/ontology/policy.ts` — propagation of source residency, transfer and precision restrictions.
- `src/ontology/episodeEngine.ts` — evidence-to-episode reconstruction.
- `src/ontology/recurringEpisodeEngine.ts` — comparable recurring clusters and variants.
- `src/ontology/contextEnvelopeEngine.ts` — before/during/after features.
- `src/ontology/hypothesisEngine.ts` — competing explanations, maturity and predictions.
- `src/ontology/decisionRecordEngine.ts` — auditable reasoning records.
- `src/ontology/auditExport.ts` — JSON and Markdown review exports.
- `src/ontology/eventGraphEngine.ts` — time-aware evidence and interpretation graph.
- `src/ontology/personalOntologyEngine.ts` — deterministic orchestration.
- `src/ontology/personalOntologyEngine.test.ts` — executable scenario ledger.

## Recommended next step

Review the six product choices above. Once the language and promotion rules feel like ATIRA, design the Patterns experience around the decision-record contract rather than inventing cards first and forcing the ontology into them later.
