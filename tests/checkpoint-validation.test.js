
import { describe, expect, it } from 'vitest';

import {
  latestValidatedCheckpoint
} from '../src/omega/checkpoint-validation.js';

const runId = 'test-run-123';

function makeCheckpoint({
  seq = 1,
  tag = 'checkpoint',
  findingsKey = 'findings',
  findings = []
} = {}) {
  return {
    seq,
    tags: [tag],
    content: {
      data: {
        runId,
        [findingsKey]: findings
      }
    }
  };
}

const validFinding = {
  type: 'missing-file',
  source: 'README.md',
  target: 'missing.md'
};

describe('latestValidatedCheckpoint', () => {
  it('accepts a valid research checkpoint', () => {
    const checkpoint = makeCheckpoint({
      findings: [validFinding]
    });

    expect(
      latestValidatedCheckpoint(
        [checkpoint],
        'checkpoint',
        runId,
        'findings'
      )
    ).toBe(checkpoint);
  });

  it('accepts an empty findings array', () => {
    const checkpoint = makeCheckpoint({ findings: [] });

    expect(
      latestValidatedCheckpoint(
        [checkpoint],
        'checkpoint',
        runId,
        'findings'
      )
    ).toBe(checkpoint);
  });

  it('accepts a valid review checkpoint', () => {
    const checkpoint = makeCheckpoint({
      tag: 'verified-findings',
      findingsKey: 'verified',
      findings: [validFinding]
    });

    expect(
      latestValidatedCheckpoint(
        [checkpoint],
        'verified-findings',
        runId,
        'verified'
      )
    ).toBe(checkpoint);
  });

  it('returns null when no matching checkpoint exists', () => {
    expect(
      latestValidatedCheckpoint(
        [],
        'checkpoint',
        runId,
        'findings'
      )
    ).toBeNull();
  });

  it('rejects a non-array memory value', () => {
    expect(() =>
      latestValidatedCheckpoint(
        null,
        'checkpoint',
        runId,
        'findings'
      )
    ).toThrow('Omega memory must be an array');
  });

  it('rejects a checkpoint with a missing findings array', () => {
    const checkpoint = {
      seq: 1,
      tags: ['checkpoint'],
      content: { data: { runId } }
    };

    expect(() =>
      latestValidatedCheckpoint(
        [checkpoint],
        'checkpoint',
        runId,
        'findings'
      )
    ).toThrow('findings must be an array');
  });

  it('rejects malformed finding entries', () => {
    const checkpoint = makeCheckpoint({
      findings: [{ type: 'missing-file', source: 'README.md' }]
    });

    expect(() =>
      latestValidatedCheckpoint(
        [checkpoint],
        'checkpoint',
        runId,
        'findings'
      )
    ).toThrow('malformed finding entry');
  });

  it('rejects invalid sequence numbers', () => {
    const checkpoint = makeCheckpoint({ seq: 'invalid' });

    expect(() =>
      latestValidatedCheckpoint(
        [checkpoint],
        'checkpoint',
        runId,
        'findings'
      )
    ).toThrow('Invalid sequence number');
  });

  it('rejects negative sequence numbers', () => {
    const checkpoint = makeCheckpoint({ seq: -1 });

    expect(() =>
      latestValidatedCheckpoint(
        [checkpoint],
        'checkpoint',
        runId,
        'findings'
      )
    ).toThrow('Invalid sequence number');
  });

  it('selects the checkpoint with the highest sequence number', () => {
    const older = makeCheckpoint({
      seq: 1,
      findings: []
    });

    const newer = makeCheckpoint({
      seq: 2,
      findings: [validFinding]
    });

    expect(
      latestValidatedCheckpoint(
        [older, newer],
        'checkpoint',
        runId,
        'findings'
      )
    ).toBe(newer);
  });

  it('ignores checkpoints belonging to another run', () => {
    const otherRun = {
      ...makeCheckpoint({ findings: [] }),
      content: {
        data: {
          runId: 'different-run',
          findings: []
        }
      }
    };
    
    expect(
      latestValidatedCheckpoint(
        [otherRun],
        'checkpoint',
        runId,
        'findings'
      )
    ).toBeNull();
  });

  it('rejects sparse findings arrays', () => {
  const findings = new Array(2);
  findings[1] = validFinding;

  const checkpoint = makeCheckpoint({ findings });

  expect(() =>
    latestValidatedCheckpoint(
      [checkpoint],
      'checkpoint',
      runId,
      'findings'
    )
  ).toThrow('malformed finding entry');
});
});
