
function isValidFinding(finding) {
  return (
    finding !== null &&
    typeof finding === 'object' &&
    !Array.isArray(finding) &&
    finding.type === 'missing-file' &&
    typeof finding.source === 'string' &&
    finding.source.trim().length > 0 &&
    typeof finding.target === 'string' &&
    finding.target.trim().length > 0
  );
}

export function latestValidatedCheckpoint(
  memory,
  tag,
  runId,
  findingsKey
) {
  if (!Array.isArray(memory)) {
    throw new Error('Omega memory must be an array');
  }

  const candidates = memory.filter(event =>
    Array.isArray(event?.tags) &&
    event.tags.includes(tag) &&
    event?.content?.data?.runId === runId
  );

  if (candidates.length === 0) {
    return null;
  }

  for (const event of candidates) {
    if (
      !Number.isSafeInteger(event.seq) ||
      event.seq < 0
    ) {
      throw new Error(
        `Invalid sequence number in ${tag} checkpoint`
      );
    }
  }

  candidates.sort((a, b) => b.seq - a.seq);

  const latest = candidates[0];
  const findings = latest.content.data[findingsKey];

  if (!Array.isArray(findings)) {
    throw new Error(
      `Invalid ${tag} checkpoint: ${findingsKey} must be an array`
    );
  }

  for (let index = 0; index < findings.length; index++) {
  if (
    !Object.hasOwn(findings, index) ||
    !isValidFinding(findings[index])
  ) {
    throw new Error(
      `Invalid ${tag} checkpoint: malformed finding entry`
    );
  }
}

  return latest;
}
