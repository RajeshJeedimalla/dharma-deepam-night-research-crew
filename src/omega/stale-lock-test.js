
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
    const onDataHandlers = new Map();
    const onErrorHandlers = new Map();
    const onExitHandlers = new Map();

    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);

      for (const worker of workers) {
        worker.stdout.off('data', onDataHandlers.get(worker));
        worker.off('error', onErrorHandlers.get(worker));
        worker.off('exit', onExitHandlers.get(worker));
      }
    };

    const finish = (callback, value) => {
      if (settled) return;

      settled = true;
      cleanup();
      callback(value);
    };

    function recordLine(worker, line) {
      if (
        line !== 'LOCK_ACQUIRED' &&
        !line.startsWith('LOCK_REJECTED:')
      ) {
        return;
      }

      if (events.some(event => event.worker === worker)) {
        return;
      }

      events.push({ worker, line });

      if (events.length === expectedCount) {
        finish(resolve, events);
      }
    }

    for (const worker of workers) {
      buffers.set(worker, '');

      const onData = chunk => {
        const output = buffers.get(worker) + chunk.toString();
        const lines = output.split('\n');

        buffers.set(worker, lines.pop());

        for (const line of lines) {
          recordLine(worker, line.trim());
        }
      };

      const onError = error => finish(reject, error);

      const onExit = code => {
        const remaining = buffers.get(worker)?.trim();

        if (remaining) {
          recordLine(worker, remaining);
          buffers.set(worker, '');
        }

        if (
          !settled &&
          !events.some(event => event.worker === worker) &&
          events.length < expectedCount
        ) {
          finish(
            reject,
            new Error(
              `Worker exited with code ${code} without reporting an event.`
            )
          );
        }
      };

      onDataHandlers.set(worker, onData);
      onErrorHandlers.set(worker, onError);
      onExitHandlers.set(worker, onExit);

      worker.stdout.on('data', onData);
      worker.once('error', onError);
      worker.once('exit', onExit);
    }

    const timer = setTimeout(() => {
      finish(
        reject,
        new Error(
          `Timed out after ${TIMEOUT_MS}ms waiting for worker events. ` +
          `Received ${events.length} of ${expectedCount}.`
        )
      );
    }, TIMEOUT_MS);
  });
}

function waitForExit(worker) {
  return new Promise((resolve, reject) => {
    if (worker.exitCode !== null) {
      resolve(worker.exitCode);
      return;
    }

    let settled = false;

    const finish = (callback, value) => {
      if (settled) return;

      settled = true;
      clearTimeout(timer);
      worker.off('exit', onExit);
      worker.off('error', onError);
      callback(value);
    };

    const onExit = code => finish(resolve, code);
    const onError = error => finish(reject, error);

    const timer = setTimeout(() => {
      worker.kill('SIGKILL');

      finish(
        reject,
        new Error(`Worker did not exit within ${TIMEOUT_MS}ms.`)
      );
    }, TIMEOUT_MS);

    worker.once('exit', onExit);
    worker.once('error', onError);
  });
}

async function writeOwner(lockDirectory, owner) {
  await mkdir(lockDirectory, { recursive: true });

  await writeFile(
    path.join(lockDirectory, 'owner.json'),
    JSON.stringify(owner, null, 2)
  );
}

async function runStaleLockTest() {
  const stateDirectory = await mkdtemp(
    path.join(os.tmpdir(), 'omega-stale-lock-test-')
  );

  const workers = [];

  const lockDirectory = path.join(
    stateDirectory,
    'crew-execution.lock'
  );

  const ownerFile = path.join(lockDirectory, 'owner.json');

  try {
    console.log('=== STALE LOCK RECOVERY TEST ===');

    // Scenario 1: Recover a stale lock.
    console.log('\n--- Scenario 1: Stale lock ---');

    await writeOwner(lockDirectory, {
      token: 'stale-test-token',
      pid: 2147483647,
      hostname: os.hostname(),
      processStartTime: '1',
      startedAt: new Date().toISOString()
    });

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

    // Scenario 3: Reject unverifiable process identity.
    console.log('\n--- Scenario 3: Missing process identity ---');

    const missingIdentityOwner = {
      token: 'missing-identity-token',
      pid: process.pid,
      hostname: os.hostname(),
      startedAt: new Date().toISOString()
    };

    await writeFile(
      ownerFile,
      JSON.stringify(missingIdentityOwner, null, 2)
    );

    await assert.rejects(
      () => acquireExecutionLock(stateDirectory),
      /Execution lock owner cannot be verified/
    );

    assert.deepEqual(
      JSON.parse(await readFile(ownerFile, 'utf8')),
      missingIdentityOwner
    );

    console.log('Missing process identity rejected and preserved.');

    // Scenario 4: Simultaneous stale recovery.
    console.log('\n--- Scenario 4: Simultaneous stale recovery ---');

    await rm(lockDirectory, {
      recursive: true,
      force: true
    });

    await writeOwner(lockDirectory, {
      token: 'simultaneous-stale-token',
      pid: 2147483647,
      hostname: os.hostname(),
      processStartTime: '1',
      startedAt: new Date().toISOString()
    });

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
    const loser = rejected[0].worker;

    const loserExitCode = await waitForExit(loser);

    assert.equal(
      loserExitCode,
      2,
      `Losing worker exited with code ${loserExitCode}.`
    );

    const winnerExit = waitForExit(winner);

    winner.stdin.write('release');

    const winnerExitCode = await winnerExit;

    assert.equal(
      winnerExitCode,
      0,
      `Winning worker exited with code ${winnerExitCode}.`
    );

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
