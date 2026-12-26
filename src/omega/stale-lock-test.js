
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  writeFile
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { acquireExecutionLock } from './execution-lock.js';

const TIMEOUT_MS = 10000;

const lockModule = pathToFileURL(
  path.join(process.cwd(), 'src/omega/execution-lock.js')
).href;

function startWorker(stateDirectory) {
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
      console.log('LOCK_REJECTED:' + error.message);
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

function waitForWorkerEvents(workers, expectedCount) {
  return new Promise((resolve, reject) => {
    const events = [];
    const buffers = new Map();
    const handlers = new Map();
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);

      for (const worker of workers) {
        const handler = handlers.get(worker);

        worker.stdout.off('data', handler.data);
        worker.off('exit', handler.exit);
        worker.off('error', onError);
      }
    };

    const finish = (error, result) => {
      if (settled) return;

      settled = true;
      cleanup();

      if (error) reject(error);
      else resolve(result);
    };

    const onError = error => finish(error);

    for (const worker of workers) {
      buffers.set(worker, '');

      const dataHandler = chunk => {
        const output =
          buffers.get(worker) + chunk.toString();

        const lines = output.split('\n');

        buffers.set(worker, lines.pop());

        for (const line of lines) {
          if (
            line === 'LOCK_ACQUIRED' ||
            line.startsWith('LOCK_REJECTED:')
          ) {
            events.push({ worker, line });
          }
        }

        if (events.length === expectedCount) {
          finish(null, events);
        }
      };

      const exitHandler = code => {
        finish(new Error(
          `Worker exited before reporting its lock result. Code: ${code}`
        ));
      };

      handlers.set(worker, {
        data: dataHandler,
        exit: exitHandler
      });

      worker.stdout.on('data', dataHandler);
      worker.once('exit', exitHandler);
      worker.once('error', onError);
    }

    const timer = setTimeout(() => {
      finish(new Error(
        `Timed out after ${TIMEOUT_MS}ms waiting for ` +
        `${expectedCount} worker results.`
      ));
    }, TIMEOUT_MS);
  });
}

function waitForExit(worker, timeoutMs = TIMEOUT_MS) {
  if (worker.exitCode !== null) {
    return Promise.resolve(worker.exitCode);
  }

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      worker.off('exit', onExit);
      worker.off('error', onError);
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

      if (worker.exitCode === null && worker.signalCode === null) {
        worker.kill('SIGKILL');
      }

      reject(new Error(
        `Worker did not exit within ${timeoutMs}ms.`
      ));
    }, timeoutMs);

    worker.once('exit', onExit);
    worker.once('error', onError);
  });
}

async function runStaleLockTest() {
  const stateDirectory = await mkdtemp(
    path.join(os.tmpdir(), 'omega-stale-lock-test-')
  );

  const workers = [];

  try {
    console.log('=== STALE LOCK RECOVERY TEST ===');

    const lockDirectory = path.join(
      stateDirectory,
      'crew-execution.lock'
    );

    const ownerFile = path.join(
      lockDirectory,
      'owner.json'
    );

    // Scenario 1: Recover a stale lock.
    console.log('\n--- Scenario 1: Stale lock ---');

    await mkdir(lockDirectory, { recursive: true });

    await writeFile(
      ownerFile,
      JSON.stringify({
        token: 'stale-test-token',
        pid: 2147483647,
        hostname: os.hostname(),
        processStartTime: '1',
        startedAt: new Date().toISOString()
      }, null, 2)
    );

    const release = await acquireExecutionLock(stateDirectory);

    const newOwner = JSON.parse(
      await readFile(ownerFile, 'utf8')
    );

    assert.notEqual(newOwner.token, 'stale-test-token');
    assert.equal(newOwner.pid, process.pid);

    console.log('Stale lock recovered successfully.');

    await release();

    console.log('Recovered lock released successfully.');

    // Scenario 2: Preserve malformed owner data.
    console.log('\n--- Scenario 2: Malformed lock ---');

    await mkdir(lockDirectory, { recursive: true });

    const malformedContent = '{ invalid json';

    await writeFile(ownerFile, malformedContent);

    await assert.rejects(
      () => acquireExecutionLock(stateDirectory),
      /Execution lock owner cannot be verified/
    );

    assert.equal(
      await readFile(ownerFile, 'utf8'),
      malformedContent
    );

    console.log('Malformed lock preserved safely.');

    // Scenario 3: Missing process identity.
    console.log('\n--- Scenario 3: Missing process identity ---');

    await rm(lockDirectory, {
      recursive: true,
      force: true
    });

    await mkdir(lockDirectory);

    const unverifiableOwner = {
      token: 'missing-identity-test-token',
      pid: process.pid,
      hostname: os.hostname(),
      startedAt: new Date().toISOString()
    };

    await writeFile(
      ownerFile,
      JSON.stringify(unverifiableOwner, null, 2)
    );

    await assert.rejects(
      () => acquireExecutionLock(stateDirectory),
      /Execution lock owner cannot be verified/
    );

    const preservedOwner = JSON.parse(
      await readFile(ownerFile, 'utf8')
    );

    assert.equal(
      preservedOwner.token,
      'missing-identity-test-token'
    );

    console.log('Unverifiable owner rejected and preserved.');

    // Scenario 4: Simultaneous stale recovery.
    console.log('\n--- Scenario 4: Simultaneous stale recovery ---');

    await rm(lockDirectory, {
      recursive: true,
      force: true
    });

    await mkdir(lockDirectory);

    await writeFile(
      ownerFile,
      JSON.stringify({
        token: 'simultaneous-stale-token',
        pid: 2147483647,
        hostname: os.hostname(),
        processStartTime: '1',
        startedAt: new Date().toISOString()
      }, null, 2)
    );

    const workerA = startWorker(stateDirectory);
    const workerB = startWorker(stateDirectory);

    workers.push(workerA, workerB);

    const events = await waitForWorkerEvents(
      [workerA, workerB],
      2
    );

    const acquired = events.filter(
      event => event.line === 'LOCK_ACQUIRED'
    );

    const rejected = events.filter(
      event => event.line.startsWith('LOCK_REJECTED:')
    );

    assert.equal(
      acquired.length,
      1,
      'Exactly one process must acquire the recovered lock.'
    );

    assert.equal(
      rejected.length,
      1,
      'The competing process must be rejected.'
    );

    console.log('Exactly one process acquired the stale lock.');
    console.log('Competing recovery attempt was rejected.');

    const winner = acquired[0].worker;

    const releaseOutput = waitForWorkerEvents(
      [winner],
      0
    );

    // Use the bounded exit helper for the winning worker.
    winner.stdin.write('release');

    const winnerExitCode = await waitForExit(winner);

    // Keep the worker's release output available for diagnostics.
    await releaseOutput.catch(() => {});

    if (winnerExitCode !== 0) {
      throw new Error(
        `Winning worker exited with code ${winnerExitCode}.`
      );
    }

    console.log('Recovered lock released by winning process.');

    console.log('\n=== ALL STALE LOCK TESTS PASSED ===');
  } finally {
    for (const worker of workers) {
      if (
        worker.exitCode === null &&
        worker.signalCode === null
      ) {
        worker.kill('SIGKILL');
      }
    }

    await rm(stateDirectory, {
      recursive: true,
      force: true
    });
  }
}

runStaleLockTest().catch(error => {
  console.error('\nSTALE LOCK TEST FAILED:');
  console.error(error);
  process.exitCode = 1;
});
