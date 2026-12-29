
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const TIMEOUT_MS = 1000;
const KILL_TIMEOUT_MS = 5000;

const children = new Set();

function startWorker(mode) {
  const scripts = {
    timeout: `
      process.stdout.write('WORKER_STARTED\\n');
      setInterval(() => {}, 60000);
    `,
    earlyExit: `
      process.stdout.write('WORKER_STARTED\\n');
      process.exit(2);
    `,
    markerThenExit: `
      process.stdout.write('READY_FOR_INTERRUPTION\\n');
      process.exit(0);
    `,
    waiting: `
      process.stdout.write('WORKER_STARTED\\n');
      setInterval(() => {}, 60000);
    `
  };

  const child = spawn(
    process.execPath,
    ['--input-type=module', '-e', scripts[mode]],
    {
      stdio: ['ignore', 'pipe', 'pipe']
    }
  );

  children.add(child);

  child.once('exit', () => {
    children.delete(child);
  });

  return child;
}

function collectOutput(child, marker = null) {
  return new Promise((resolve, reject) => {
    let output = '';
    let stderr = '';
    let settled = false;

    const finish = (error, value) => {
      if (settled) return;

      settled = true;
      clearTimeout(timer);

      child.stdout.off('data', onStdout);
      child.stderr.off('data', onStderr);
      child.off('error', onError);
      child.off('exit', onExit);

      if (error) reject(error);
      else resolve(value);
    };

    const onStdout = chunk => {
      output += chunk.toString();

      if (marker && output.includes(marker)) {
        finish(null, output);
      }
    };

    const onStderr = chunk => {
      stderr += chunk.toString();
    };

    const onError = error => finish(error);

    const onExit = code => {
      if (marker && output.includes(marker)) {
        return;
      }

      if (code === 0 && !marker) {
        finish(null, output);
      } else {
        finish(
          new Error(
            `Worker exited unexpectedly: ${code}\n${stderr}`
          )
        );
      }
    };

    const timer = setTimeout(() => {
      finish(
        new Error(
          `Worker timed out after ${TIMEOUT_MS} ms.\n${stderr}`
        )
      );

      void terminateWorker(child).catch(error => {
        console.error('Timeout cleanup failed:', error);
      });
    }, TIMEOUT_MS);

    child.stdout.on('data', onStdout);
    child.stderr.on('data', onStderr);
    child.once('error', onError);
    child.once('exit', onExit);

    if (child.exitCode !== null || child.signalCode !== null) {
      onExit(child.exitCode);
    }
  });
}

async function terminateWorker(child) {
  if (child.exitCode !== null || child.signalCode !== null) {
    children.delete(child);
    return;
  }

  const exited = once(child, 'exit');

  if (child.exitCode !== null || child.signalCode !== null) {
    children.delete(child);
    return;
  }

  const killed = child.kill('SIGKILL');

  if (
    !killed &&
    child.exitCode === null &&
    child.signalCode === null
  ) {
    throw new Error('Unable to terminate worker.');
  }

  let timer;

  try {
    await Promise.race([
      exited,
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          reject(
            new Error(
              `Worker did not exit within ${KILL_TIMEOUT_MS} ms.`
            )
          );
        }, KILL_TIMEOUT_MS);
      })
    ]);

    children.delete(child);
  } finally {
    clearTimeout(timer);
  }
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function testTimeoutAndTermination() {
  console.log('\n--- Test 1: Worker timeout ---');

  const worker = startWorker('timeout');

  let timedOut = false;

  try {
    await collectOutput(worker, 'EXPECTED_MARKER');
  } catch (error) {
    timedOut = error.message.includes('timed out');
  }

  assert(timedOut, 'Worker timeout was not detected.');

  await terminateWorker(worker);

  assert(
    worker.exitCode !== null || worker.signalCode !== null,
    'Timed-out worker was not terminated.'
  );

  console.log('Timeout detected and worker terminated.');
}

async function testEarlyExit() {
  console.log('\n--- Test 2: Early worker exit ---');

  const worker = startWorker('earlyExit');

  let failed = false;

  try {
    await collectOutput(worker, 'EXPECTED_MARKER');
  } catch {
    failed = true;
  }

  assert(failed, 'Early worker exit was not detected.');

  await terminateWorker(worker);

  console.log('Early worker exit detected.');
}

async function testMarkerThenExit() {
  console.log('\n--- Test 3: Marker followed by exit ---');

  const worker = startWorker('markerThenExit');

  const output = await collectOutput(
    worker,
    'READY_FOR_INTERRUPTION'
  );

  assert(
    output.includes('READY_FOR_INTERRUPTION'),
    'Expected marker was not detected.'
  );

  await terminateWorker(worker);

  console.log('Marker detected successfully.');
}

async function testMultipleWorkerCleanup() {
  console.log('\n--- Test 4: Multiple-worker cleanup ---');

  const workers = [
    startWorker('waiting'),
    startWorker('waiting'),
    startWorker('waiting')
  ];

  await Promise.all(
    workers.map(worker =>
      collectOutput(worker, 'WORKER_STARTED')
    )
  );

  const results = await Promise.allSettled(
    workers.map(worker => terminateWorker(worker))
  );

  assert(
    results.every(result => result.status === 'fulfilled'),
    'One or more workers failed to terminate.'
  );

  assert(
    workers.every(
      worker =>
        worker.exitCode !== null ||
        worker.signalCode !== null
    ),
    'At least one worker is still running.'
  );

  console.log('All three workers terminated successfully.');
}

async function main() {
  console.log('=== RECOVERY HARNESS FAILURE-PATH TEST ===');

  await testTimeoutAndTermination();
  await testEarlyExit();
  await testMarkerThenExit();
  await testMultipleWorkerCleanup();

  assert(
    children.size === 0,
    `Unexpected active workers remain: ${children.size}`
  );

  console.log('\n=== ALL HARNESS TESTS PASSED ===');
}

try {
  await main();
} catch (error) {
  console.error('\n=== HARNESS TEST FAILED ===');
  console.error(error);
  process.exitCode = 1;
} finally {
  const results = await Promise.allSettled(
    [...children].map(child => terminateWorker(child))
  );

  for (const result of results) {
    if (result.status === 'rejected') {
      console.error('Final cleanup failed:', result.reason);
      process.exitCode = 1;
    }
  }
}