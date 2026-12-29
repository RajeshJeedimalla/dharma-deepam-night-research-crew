
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const TIMEOUT_MS = 10000;

const stateDirectory = await mkdtemp(
  path.join(os.tmpdir(), 'omega-lock-test-')
);

const lockModule = pathToFileURL(
  path.join(process.cwd(), 'src/omega/execution-lock.js')
).href;

const workerCode = `
  const { acquireExecutionLock } = await import(
    ${JSON.stringify(lockModule)}
  );

  let release;

  try {
    release = await acquireExecutionLock(
      process.env.OMEGA_TEST_STATE_DIR
    );
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }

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
`;

function startWorker() {
  return spawn(
    process.execPath,
    ['--input-type=module', '-e', workerCode],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        OMEGA_TEST_STATE_DIR: stateDirectory
      },
      stdio: ['pipe', 'pipe', 'pipe']
    }
  );
}

function waitForOutput(child, expected, stream = 'stdout') {
  return new Promise((resolve, reject) => {
    let output = '';
    let settled = false;

    const source = child[stream];

    const cleanup = () => {
      clearTimeout(timer);
      source.off('data', onData);
      child.off('exit', onExit);
      child.off('error', onError);
    };

    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      callback(value);
    };

    const onData = chunk => {
      output += chunk.toString();

      if (output.includes(expected)) {
        finish(resolve, output);
      }
    };

    const onExit = code => {
      finish(
        reject,
        new Error(
          `Worker exited with code ${code} before output "${expected}". ` +
          `Captured output: ${output}`
        )
      );
    };

    const onError = error => finish(reject, error);

    const timer = setTimeout(() => {
      child.kill('SIGKILL');

      finish(
        reject,
        new Error(
          `Timed out after ${TIMEOUT_MS}ms waiting for "${expected}". ` +
          `Captured output: ${output}`
        )
      );
    }, TIMEOUT_MS);

    source.on('data', onData);
    child.once('exit', onExit);
    child.once('error', onError);
  });
}

function waitForExit(child) {
  return new Promise((resolve, reject) => {
    if (child.exitCode !== null) {
      resolve(child.exitCode);
      return;
    }

    let settled = false;

    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.off('exit', onExit);
      child.off('error', onError);
      callback(value);
    };

    const onExit = code => finish(resolve, code);
    const onError = error => finish(reject, error);

    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(
        reject,
        new Error(`Worker did not exit within ${TIMEOUT_MS}ms.`)
      );
    }, TIMEOUT_MS);

    child.once('exit', onExit);
    child.once('error', onError);
  });
}

let processA;
let processB;

try {
  console.log('=== EXECUTION LOCK CONCURRENCY TEST ===');

  processA = startWorker();

  await waitForOutput(processA, 'LOCK_ACQUIRED');
  console.log('Process A acquired execution lock.');

  processB = startWorker();

  await waitForOutput(
    processB,
    'Another Crew instance is running',
    'stderr'
  );

  const codeB = await waitForExit(processB);

  if (codeB !== 2) {
    throw new Error(
      `Expected Process B exit code 2, received ${codeB}`
    );
  }

  console.log('Process B was rejected successfully.');

  processA.stdin.write('release');

  await waitForOutput(processA, 'LOCK_RELEASED');

  const codeA = await waitForExit(processA);

  if (codeA !== 0) {
    throw new Error(
      `Expected Process A exit code 0, received ${codeA}`
    );
  }

  console.log('Process A released execution lock.');

  const { acquireExecutionLock } = await import(
    './execution-lock.js'
  );

  const release = await acquireExecutionLock(stateDirectory);

  console.log('New process acquired the released lock.');

  await release();

  console.log('=== ALL CONCURRENCY TESTS PASSED ===');
} finally {
  for (const child of [processA, processB]) {
    if (
      child &&
      child.exitCode === null &&
      child.signalCode === null
    ) {
      child.kill('SIGKILL');
    }
  }

  await rm(stateDirectory, {
    recursive: true,
    force: true
  });
}
