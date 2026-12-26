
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

function waitForOutput(child, expected, timeoutMs = TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';

    const cleanup = () => {
      clearTimeout(timer);
      child.stdout.off('data', onStdout);
      child.stderr.off('data', onStderr);
      child.off('exit', onExit);
      child.off('error', onError);
    };

    const checkOutput = () => {
      const combined = stdout + stderr;

      if (combined.includes(expected)) {
        cleanup();
        resolve(combined);
      }
    };

    const onStdout = chunk => {
      stdout += chunk.toString();
      checkOutput();
    };

    const onStderr = chunk => {
      stderr += chunk.toString();
      checkOutput();
    };

    const onExit = code => {
      cleanup();
      reject(new Error(
        `Worker exited before "${expected}". Code: ${code}\n` +
        `stdout: ${stdout}\nstderr: ${stderr}`
      ));
    };

    const onError = error => {
      cleanup();
      reject(error);
    };

    const timer = setTimeout(() => {
      cleanup();

      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
      }

      reject(new Error(
        `Timeout waiting for "${expected}" after ${timeoutMs}ms.\n` +
        `stdout: ${stdout}\nstderr: ${stderr}`
      ));
    }, timeoutMs);

    child.stdout.on('data', onStdout);
    child.stderr.on('data', onStderr);
    child.once('exit', onExit);
    child.once('error', onError);
  });
}

function waitForExit(child, timeoutMs = TIMEOUT_MS) {
  if (child.exitCode !== null) {
    return Promise.resolve(child.exitCode);
  }

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      child.off('exit', onExit);
      child.off('error', onError);
    };

    const onExit = code => {
      cleanup();
      resolve(code);
    };

    const onError = error => {
      cleanup();
      reject(error);
    };

    const timer = setTimeout(() => {
      cleanup();

      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
      }

      reject(new Error(
        `Worker did not exit within ${timeoutMs}ms.`
      ));
    }, timeoutMs);

    child.once('exit', onExit);
    child.once('error', onError);
  });
}

const workers = [];

try {
  console.log('=== EXECUTION LOCK CONCURRENCY TEST ===');

  const processA = startWorker();
  workers.push(processA);

  await waitForOutput(processA, 'LOCK_ACQUIRED');
  console.log('Process A acquired execution lock.');

  const processB = startWorker();
  workers.push(processB);

  await waitForOutput(
    processB,
    'Another Crew instance is running'
  );

  const codeB = await waitForExit(processB);

  if (codeB !== 2) {
    throw new Error(
      `Expected Process B exit code 2, received ${codeB}`
    );
  }

  console.log('Process B was rejected successfully.');

  const releaseOutput = waitForOutput(
    processA,
    'LOCK_RELEASED'
  );

  processA.stdin.write('release');

  await releaseOutput;

  const codeA = await waitForExit(processA);

  if (codeA !== 0) {
    throw new Error(
      `Expected Process A exit code 0, received ${codeA}`
    );
  }

  console.log('Process A released execution lock.');

  const { acquireExecutionLock } = await import('./execution-lock.js');

  const release = await acquireExecutionLock(stateDirectory);

  console.log('New process acquired the released lock.');

  await release();

  console.log('=== ALL CONCURRENCY TESTS PASSED ===');
} catch (error) {
  console.error('\n=== CONCURRENCY TEST FAILED ===');
  console.error(error);
  process.exitCode = 1;
} finally {
  for (const worker of workers) {
    if (worker.exitCode === null && worker.signalCode === null) {
      worker.kill('SIGKILL');
    }
  }

  await rm(stateDirectory, {
    recursive: true,
    force: true
  });
}
