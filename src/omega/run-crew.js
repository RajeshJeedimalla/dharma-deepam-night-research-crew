
import { randomUUID } from 'node:crypto';
import {
  mkdir,
  readFile,
  rename,
  writeFile
} from 'node:fs/promises';
import path from 'node:path';

import { bootHarness } from './harness.js';
import { acquireExecutionLock } from './execution-lock.js';
import { latestValidatedCheckpoint } from './checkpoint-validation.js';
import { defineDocumentationAgent } from '../agents/documentationAgent.js';
import { defineReviewerAgent } from '../agents/reviewerAgent.js';

const repositoryRoot = process.cwd();

const stateDirectory = path.resolve(
  process.env.OMEGA_STATE_DIR || '.omega/dharma-deepam-state'
);

const runStateFile = path.join(stateDirectory, 'crew-run-state.json');

let harness;
let releaseExecutionLock;

async function loadRunState() {
  try {
    return JSON.parse(await readFile(runStateFile, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function saveRunState(state) {
  await mkdir(stateDirectory, { recursive: true });

  const temporaryFile = `${runStateFile}.${process.pid}.tmp`;

  await writeFile(
    temporaryFile,
    JSON.stringify({
      ...state,
      updatedAt: new Date().toISOString()
    }, null, 2)
  );

  await rename(temporaryFile, runStateFile);
}

function interruptForTest(message) {
  console.log(message);
  process.stdout.write('READY_FOR_INTERRUPTION\n');

  return new Promise(() => {
    setInterval(() => {}, 60_000);
  });
}

try {
  releaseExecutionLock = await acquireExecutionLock(stateDirectory);

  console.log('Crew execution lock acquired.');

  harness = await bootHarness(stateDirectory);

  console.log('Starting Dharma Deepam Research Crew...');

  const previousState = await loadRunState();

  const resumePreviousRun =
    previousState?.runId &&
    previousState.status !== 'completed';

  const runId = resumePreviousRun
    ? previousState.runId
    : randomUUID();

  console.log('Run ID:', runId);

  console.log(
    resumePreviousRun
      ? 'Resuming previous run...'
      : 'Starting new run...'
  );

  if (!resumePreviousRun) {
    await saveRunState({ runId, status: 'running' });
  }

  let memory = harness.os.memory.list();

  let researchCheckpoint = latestValidatedCheckpoint(
    memory,
    'checkpoint',
    runId,
    'findings'
  );

  let findings;

  if (researchCheckpoint) {
    findings = researchCheckpoint.content.data.findings;

    console.log('Recovered research findings:', findings.length);
  } else {
    const researcher = defineDocumentationAgent(
      harness,
      repositoryRoot,
      runId
    );

    const researchResult = await researcher.start();

    if (researchResult.record.status !== 'stopped') {
      throw new Error('Research agent did not complete successfully');
    }

    memory = harness.os.memory.list();

    researchCheckpoint = latestValidatedCheckpoint(
      memory,
      'checkpoint',
      runId,
      'findings'
    );

    if (!researchCheckpoint) {
      throw new Error('Research checkpoint not found');
    }

    findings = researchCheckpoint.content.data.findings;

    console.log('Research findings:', findings.length);
  }

  await saveRunState({
    runId,
    status: 'research-completed'
  });

  if (process.env.OMEGA_TEST_INTERRUPT_AFTER_RESEARCH === '1') {
    await interruptForTest(
      'TEST INTERRUPTION: Research checkpoint saved.'
    );
  }

  memory = harness.os.memory.list();

  let reviewCheckpoint = latestValidatedCheckpoint(
    memory,
    'verified-findings',
    runId,
    'verified'
  );

  if (reviewCheckpoint) {
    console.log(
      'Recovered verified findings:',
      reviewCheckpoint.content.data.verified.length
    );
  } else {
    const reviewer = defineReviewerAgent(
      harness,
      repositoryRoot,
      findings,
      runId
    );

    const reviewResult = await reviewer.start();

    if (reviewResult.record.status !== 'stopped') {
      throw new Error('Reviewer did not complete successfully');
    }

    memory = harness.os.memory.list();

    reviewCheckpoint = latestValidatedCheckpoint(
      memory,
      'verified-findings',
      runId,
      'verified'
    );

    if (!reviewCheckpoint) {
      throw new Error('Review checkpoint not found');
    }

    console.log(
      'Verified findings:',
      reviewCheckpoint.content.data.verified.length
    );
  }

  await saveRunState({
    runId,
    status: 'review-completed'
  });

  if (process.env.OMEGA_TEST_INTERRUPT_AFTER_REVIEW === '1') {
    await interruptForTest(
      'TEST INTERRUPTION: Review checkpoint saved.'
    );
  }

  await saveRunState({
    runId,
    status: 'completed'
  });

  console.log('\n--- Crew Results ---');
  console.log('Run ID:', runId);
  console.log('Submitted findings:', findings.length);
  console.log(
    'Verified findings:',
    reviewCheckpoint.content.data.verified.length
  );

} finally {
  try {
    if (harness) {
      await harness.stop();
    }
  } finally {
    if (releaseExecutionLock) {
      await releaseExecutionLock();
      console.log('Crew execution lock released.');
    }
  }
}
