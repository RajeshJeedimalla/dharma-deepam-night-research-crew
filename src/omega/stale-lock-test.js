
import assert from 'node:assert/strict';
import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  writeFile
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { acquireExecutionLock } from './execution-lock.js';

const tempDirectory = await mkdtemp(
  path.join(os.tmpdir(), 'omega-stale-lock-test-')
);

async function runStaleLockTest() {
  console.log('\n=== STALE LOCK RECOVERY TEST ===');

  try {
    // Scenario 1: Recover a stale lock.
    console.log('\n--- Scenario 1: Stale lock ---');

    const stateDirectory = path.join(
      tempDirectory,
      'stale-lock-scenario'
    );

    const lockDirectory = path.join(
      stateDirectory,
      'crew-execution.lock'
    );

    const ownerFile = path.join(
      lockDirectory,
      'owner.json'
    );

    await mkdir(lockDirectory, { recursive: true });

    // Use a PID that should not exist.
    await writeFile(
      ownerFile,
      JSON.stringify({
        token: 'stale-test-token',
        pid: 2147483647,
        hostname: os.hostname(),
        startedAt: new Date().toISOString()
      }, null, 2)
    );

    const release = await acquireExecutionLock(stateDirectory);

    const newOwner = JSON.parse(
      await readFile(ownerFile, 'utf8')
    );

    assert.notEqual(
      newOwner.token,
      'stale-test-token',
      'A new owner token should replace the stale token.'
    );

    assert.equal(
      newOwner.pid,
      process.pid,
      'The current process should own the recovered lock.'
    );

    console.log('Stale lock recovered successfully.');

    await release();

    console.log('Recovered lock released successfully.');

    // Scenario 2: Malformed owner information.
    console.log('\n--- Scenario 2: Malformed lock ---');

    const malformedStateDirectory = path.join(
      tempDirectory,
      'malformed-lock-scenario'
    );

    const malformedLockDirectory = path.join(
      malformedStateDirectory,
      'crew-execution.lock'
    );

    const malformedOwnerFile = path.join(
      malformedLockDirectory,
      'owner.json'
    );

    await mkdir(malformedLockDirectory, {
      recursive: true
    });

    const malformedContent = '{ invalid json';

    await writeFile(
      malformedOwnerFile,
      malformedContent
    );

    await assert.rejects(
      () => acquireExecutionLock(malformedStateDirectory),
      /owner cannot be verified|manual inspection/i
    );

    const preservedContent = await readFile(
      malformedOwnerFile,
      'utf8'
    );

    assert.equal(
      preservedContent,
      malformedContent,
      'Malformed lock information must not be deleted.'
    );

    console.log('Malformed lock preserved safely.');

    console.log('\n=== ALL STALE LOCK TESTS PASSED ===');
  } finally {
    await rm(tempDirectory, {
      recursive: true,
      force: true
    });
  }
}

runStaleLockTest().catch((error) => {
  console.error('\nSTALE LOCK TEST FAILED:');
  console.error(error);
  process.exitCode = 1;
});
