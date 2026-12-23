import path from 'node:path';
import { bootHarness } from './harness.js';
import { defineDocumentationAgent } from '../agents/documentationAgent.js';
import { defineReviewerAgent } from '../agents/reviewerAgent.js';

const repositoryRoot = process.cwd();
const harness = await bootHarness();

try {
  console.log('Starting Dharma Deepam Research Crew...');

  const researcher = defineDocumentationAgent(harness, repositoryRoot);
  const researchResult = await researcher.start();

  if (researchResult.record.status !== 'stopped') {
    throw new Error('Research agent did not complete successfully');
  }

  const findings = researchResult.value?.findingsCount;

  console.log('Research findings:', findings);

  const memory = harness.os.memory.list();
  const researchCheckpoint = memory.find(
    event =>
      event.producer.processId === researchResult.record.ref.id &&
      event.tags?.includes('checkpoint')
  );

  if (!researchCheckpoint) {
    throw new Error('Research checkpoint not found');
  }

  const submittedFindings = researchCheckpoint.content.data.findings;

  const reviewer = defineReviewerAgent(
    harness,
    repositoryRoot,
    submittedFindings
  );

  const reviewResult = await reviewer.start();

  console.log('\n--- Crew Results ---');
  console.log('Research status:', researchResult.record.status);
  console.log('Review status:', reviewResult.record.status);
  console.log('Submitted findings:', reviewResult.value?.submittedCount);
  console.log('Verified findings:', reviewResult.value?.verifiedCount);
  console.log('Reviewer error:', reviewResult.error?.message ?? 'None');

} finally {
  await harness.stop();
}
