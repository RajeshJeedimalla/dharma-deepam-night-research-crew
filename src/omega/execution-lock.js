
import { randomUUID } from 'node:crypto';
import {
  mkdir,
  readFile,
  rename,
  rm,
  writeFile
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export async function acquireExecutionLock(stateDirectory) {
  const lockDirectory = path.join(
    stateDirectory,
    'crew-execution.lock'
  );

  const ownerFile = path.join(lockDirectory, 'owner.json');
  const token = randomUUID();

  await mkdir(stateDirectory, { recursive: true });

  async function tryAcquire() {
    try {
      await mkdir(lockDirectory);
    } catch (error) {
      if (error.code === 'EEXIST') return false;
      throw error;
    }

    try {
      await writeFile(
        ownerFile,
        JSON.stringify({
          token,
          pid: process.pid,
          hostname: os.hostname(),
          startedAt: new Date().toISOString()
        }, null, 2),
        { flag: 'wx' }
      );

      return true;
    } catch (error) {
      // Do not remove a lock directory whose ownership
      // cannot be established.
      throw new Error(
        `Execution lock initialization failed: ${error.message}`
      );
    }
  }

  if (!(await tryAcquire())) {
    let owner;

    try {
      owner = JSON.parse(await readFile(ownerFile, 'utf8'));
    } catch {
      throw new Error(
        'Execution lock owner cannot be verified. ' +
        'Manual inspection is required.'
      );
    }

    if (
      owner.hostname !== os.hostname() ||
      !Number.isInteger(owner.pid) ||
      owner.pid <= 0
    ) {
      throw new Error(
        'Execution lock owner cannot be verified. ' +
        'Manual inspection is required.'
      );
    }

    try {
      process.kill(owner.pid, 0);

      throw new Error(
        `Another Crew instance is running (PID ${owner.pid}).`
      );
    } catch (error) {
      if (error.code === 'EPERM') {
        throw new Error(
          `Cannot verify lock owner PID ${owner.pid}.`
        );
      }

      if (error.code !== 'ESRCH') throw error;
    }

    const staleDirectory =
      `${lockDirectory}.stale-${randomUUID()}`;

    try {
      await rename(lockDirectory, staleDirectory);
    } catch (error) {
      throw new Error(
        `Stale lock takeover failed safely: ${error.message}`
      );
    }

    await rm(staleDirectory, {
      recursive: true,
      force: true
    });

    if (!(await tryAcquire())) {
      throw new Error(
        'Another Crew instance acquired the execution lock.'
      );
    }
  }

  let released = false;

  return async function releaseExecutionLock() {
    if (released) return;

    const currentOwner = JSON.parse(
      await readFile(ownerFile, 'utf8')
    );

    if (currentOwner.token !== token) {
      throw new Error(
        'Execution lock ownership changed; refusing to release it.'
      );
    }

    await rm(lockDirectory, {
      recursive: true,
      force: false
    });

    released = true;
  };
}
