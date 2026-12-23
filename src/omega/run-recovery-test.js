import { spawn } from 'node:child_process';
import path from 'node:path';
import { bootHarness } from './harness.js';

const stateDirectory = path.resolve('.omega/recovery-test-state');
const worker = path.resolve('src/omega/recovery-worker.js');

const child = spawn(process.execPath, [worker, stateDirectory], {
  stdio: ['ignore', 'pipe', 'inherit']
});

const ready = await new Promise((resolve, reject) => {
  let output = '';

  child.stdout.on('data', (chunk) => {
    output += chunk.toString();

    for (const line of output.split('\n')) {
      if (!line.trim()) continue;

      try {
        resolve(JSON.parse(line));
        return;
      } catch {}
    }
  });

  child.once('error', reject);
  child.once('exit', (code) => {
    reject(new Error(`Worker exited before checkpoint: ${code}`));
  });
});

console.log('Checkpoint confirmed:', ready);

child.kill('SIGKILL');
await new Promise((resolve) => child.once('exit', resolve));
console.log('Worker terminated forcefully.');

const harness = await bootHarness(stateDirectory);

try {
  const running = harness.os.processes.listProcesses({
    status: 'running'
  });

  console.log('Orphaned processes:', running.length);

  for (const record of running) {
    harness.os.processes.fail(
      record.ref.id,
      'Host process terminated during recovery test'
    );
  }

  const checkpoint = harness.os.memory.list().find(
    (event) =>
      event.producer.processId === ready.processId &&
      event.tags?.includes('recovery-test')
  );

  if (!checkpoint?.content?.text) {
    throw new Error('Original checkpoint could not be recovered.');
  }

  console.log('Checkpoint recovered:', true);
  console.log('Recovered content:', checkpoint.content.text);

  const replacement = harness.defineAgentProcess({
    name: 'recovery-replacement-agent',
    duty: 'resume work from a recovered checkpoint',
    main: async (ctx) => {
      const recoveredText = checkpoint.content.text;

      if (recoveredText !== 'Checkpoint saved before interruption') {
        throw new Error('Recovered checkpoint content is invalid.');
      }

      ctx.memory.append(
        {
          text: 'Work resumed successfully from recovered checkpoint',
          data: {
            resumedFromProcess: ready.processId,
            checkpointVerified: true
          }
        },
        {
          kind: 'observe',
          tags: ['recovery-test', 'resumed']
        }
      );

      return {
        resumed: true,
        previousProcessId: ready.processId
      };
    }
  });

  const result = await replacement.start();

  if (result.record.status !== 'stopped' || !result.value?.resumed) {
    throw new Error('Replacement agent did not complete recovery.');
  }

  console.log('Replacement agent status:', result.record.status);
  console.log('Recovery completed:', result.value.resumed);

} finally {
  await harness.stop();
}
