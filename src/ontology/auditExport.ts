import { OntologyDecisionRecord } from './contracts';

export function serializeDecisionRecord(record: OntologyDecisionRecord) {
  return JSON.stringify(record, null, 2);
}

export function renderDecisionRecordMarkdown(record: OntologyDecisionRecord) {
  const confidence = `${Math.round(record.confidence * 100)}%`;
  const lines = [
    `# ${record.headline}`,
    '',
    `**Decision ID:** \`${record.id}\`  `,
    `**Engine:** \`${record.engineVersion}\` / \`${record.ruleVersion}\`  `,
    `**Maturity:** ${humanize(record.maturity)}  `,
    `**Status:** ${humanize(record.status)}  `,
    `**Confidence:** ${confidence}  `,
    `**Evaluated:** ${record.evaluatedInterval.startedAt} to ${record.evaluatedInterval.endedAt}`,
    '',
    '## Conclusion',
    '',
    record.explanation,
    '',
    '## Why ATIRA thinks this',
    '',
    ...record.reasoning.map((item) => `- ${item}`),
    '',
    '## Confidence components',
    '',
    '| Component | Direction | Weight | Explanation |',
    '| --- | ---: | ---: | --- |',
    ...record.confidenceComponents.map((item) => `| ${item.label} | ${item.contribution >= 0 ? '+' : ''}${item.contribution.toFixed(2)} | ${item.value.toFixed(2)} | ${item.explanation} |`),
    '',
    '## Evidence references',
    '',
    '| Evidence | Relation | Source | Device | Local only | Observations |',
    '| --- | --- | --- | --- | --- | --- |',
    ...record.evidence.map((item) => `| \`${item.evidenceId}\` | ${item.relation} | ${item.source} | ${item.deviceId ?? '—'} | ${item.localOnly ? 'yes' : 'no'} | ${item.observationIds.map((id) => `\`${id}\``).join(', ')} |`),
    '',
    '## Coverage snapshot',
    '',
    '| Source | State | Coverage | Reasons |',
    '| --- | --- | ---: | --- |',
    ...record.coverage.map((item) => `| ${item.source} | ${item.state} | ${item.coveragePercent}% | ${item.reasons.join('; ') || '—'} |`),
    '',
    '## Alternatives retained',
    '',
    ...(record.alternatives.length > 0 ? record.alternatives.map((item) => `- ${item}`) : ['- None recorded.']),
    '',
    '## Predictions',
    '',
    ...(record.predictions.length > 0
      ? record.predictions.map((item) => `- **${humanize(item.status)}:** ${item.statement} (threshold ${item.threshold})`)
      : ['- No prediction recorded.']),
    '',
    '## Data boundary',
    '',
    `- Residency: \`${record.policy.residency}\``,
    `- Transfer policy: \`${record.policy.transferPolicy}\``,
    `- Temporal precision: \`${record.policy.temporalPrecision}\``,
    '',
    `Corrections attached: ${record.correctionIds.length}.`,
  ];
  return `${lines.join('\n')}\n`;
}

function humanize(value: string) {
  return value.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}
