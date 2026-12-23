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

    const line = output.split('\n').find((item) => item.trim());
    if (line) {
      try {
        resolve(JSON.parse(line));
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

  console.log('Checkpoint recovered:', Boolean(checkpoint));
  console.log('Recovered content:', checkpoint?.content?.text);

} finally {
  await harness.stop();
}
