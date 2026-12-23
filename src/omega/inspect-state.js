import { bootHarness } from './harness.js';

const harness = await bootHarness();

try {
  console.log('Durable:', harness.durable);

  console.log('\nSaved processes:');
  console.dir(harness.os.processes.listProcesses(), { depth: 3 });

  console.log('\nSaved memory:');
  console.dir(harness.os.memory.list(), { depth: 4 });
} finally {
  await harness.stop();
}
