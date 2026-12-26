
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const stateDirectory = await mkdtemp(
  path.join(os.tmpdir(), 'dharma-crew-lock-test-')
);

const workerCode = `
  import { acquireExecutionLock } from './src/omega/execution-lock.js';

  const stateDirectory = process.argv[1];

  try {
    const release = await acquireExecutionLock(stateDirectory);

    console.log('LOCK_ACQUIRED');

    process.stdin.once('data', async () => {
      try {
        await release();
        console.log('LOCK_RELEASED');
        process.exit(0);
      } catch (error) {
        console.error(error);
        process.exit(1);
      }
    });
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
`;

function startWorker() {
  return spawn(
    process.execPath,
    ['--input-type=module', '-e', workerCode, stateDirectory],
    {
      cwd: process.cwd(),
      stdio: ['pipe', 'pipe', 'pipe']
    }
  );
}

function waitForOutput(child, marker, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    let output = '';
    let stderr = '';

    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(
        `Timeout waiting for ${marker}\n${output}\n${stderr}`
      ));
    }, timeoutMs);

    function cleanup() {
      clearTimeout(timer);
      child.stdout.off('data', onStdout);
      child.stderr.off('data', onStderr);
      child.off('exit', onExit);
    }

    function checkMarker() {
      const combined = output + '\n' + stderr;

      if (combined.includes(marker)) {
        cleanup();
        resolve(combined);
      }
    }

    function onStdout(chunk) {
      output += chunk.toString();
      checkMarker();
    }

    function onStderr(chunk) {
      stderr += chunk.toString();
      checkMarker();
    }

    function onExit(code) {
      cleanup();
      reject(new Error(
        `Worker exited before ${marker}. Code: ${code}\n${output}\n${stderr}`
      ));
    }

    child.stdout.on('data', onStdout);
    child.stderr.on('data', onStderr);
    child.once('exit', onExit);
  });
}

function waitForExit(child) {
  if (child.exitCode !== null) {
    return Promise.resolve(child.exitCode);
  }

  return new Promise(resolve => {
    child.once('exit', code => resolve(code));
  });
}

let holder;

try {
  console.log('\n=== EXECUTION LOCK CONCURRENCY TEST ===');

  // Process A acquires the lock.
  holder = startWorker();

  await waitForOutput(holder, 'LOCK_ACQUIRED');

  console.log('Process A acquired execution lock.');

  // Process B attempts to acquire the same lock.
  const contender = startWorker();

  const contenderOutput = await waitForOutput(
    contender,
    'Another Crew instance is running'
  );

  const contenderExit = await waitForExit(contender);

  if (contenderExit !== 2) {
    throw new Error('Process B was not rejected correctly.');
  }

  console.log('Process B was rejected successfully.');

  // Process A releases the lock.
const releaseOutput = waitForOutput(
  holder,
  'LOCK_RELEASED'
);

holder.stdin.write('release');

await releaseOutput;

  const holderExit = await waitForExit(holder);

  if (holderExit !== 0) {
    throw new Error('Process A did not exit successfully.');
  }

  holder = null;

  console.log('Process A released execution lock.');

  // A new process can acquire the released lock.
  const release = await (await import('./execution-lock.js'))
    .acquireExecutionLock(stateDirectory);

  console.log('New process acquired the released lock.');

  await release();

  console.log('\n=== ALL CONCURRENCY TESTS PASSED ===');

} catch (error) {
  console.error('\n=== CONCURRENCY TEST FAILED ===');
  console.error(error);
  process.exitCode = 1;

} finally {
  if (holder && holder.exitCode === null) {
    holder.kill('SIGKILL');
    await waitForExit(holder);
  }

  await rm(stateDirectory, {
    recursive: true,
    force: true
  });
}
