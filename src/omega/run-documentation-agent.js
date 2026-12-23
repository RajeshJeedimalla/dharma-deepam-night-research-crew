import path from 'node:path';
import { bootHarness } from './harness.js';
import { defineDocumentationAgent } from '../agents/documentationAgent.js';

const repositoryRoot = process.cwd();
const harness = await bootHarness();

try {
  const agent = defineDocumentationAgent(harness, repositoryRoot);
  const result = await agent.start();

  console.log('\nAgent status:', result.record.status);
  console.log('Findings:', result.value?.findingsCount);
  console.log('Artifact:', result.value?.artifact?.id);
  console.log('Error:', result.error?.message ?? 'None');
} finally {
  await harness.stop();
}
