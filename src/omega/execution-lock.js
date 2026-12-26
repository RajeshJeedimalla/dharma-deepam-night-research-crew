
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

async function getProcessStartTime(pid) {
  if (process.platform !== 'linux') return null;

  const stat = await readFile(`/proc/${pid}/stat`, 'utf8');
  const closingParen = stat.lastIndexOf(')');

  if (closingParen === -1) {
    throw new Error(`Invalid process stat data for PID ${pid}.`);
  }

  const fields = stat.slice(closingParen + 1).trim().split(/\s+/);
  const value = fields[19];

  if (!value || !/^\d+$/.test(value)) {
    throw new Error(`Cannot determine process start time for PID ${pid}.`);
  }

  return value;
}

async function readOwner(ownerFile) {
  try {
    return JSON.parse(await readFile(ownerFile, 'utf8'));
  } catch {
    throw new Error(
      'Execution lock owner cannot be verified. Manual inspection is required.'
    );
  }
}

async function createStagedLock(stateDirectory, lockDirectory, owner) {
  const stagingDirectory = path.join(
    stateDirectory,
    `.crew-lock-${randomUUID()}`
  );

  await mkdir(stagingDirectory);

  try {
    await writeFile(
      path.join(stagingDirectory, 'owner.json'),
      JSON.stringify(owner, null, 2),
      { flag: 'wx' }
    );

    await rename(stagingDirectory, lockDirectory);
    return true;
  } catch (error) {
    await rm(stagingDirectory, { recursive: true, force: true });
    if (error.code === 'EEXIST' || error.code === 'ENOTEMPTY') {
      return false;
    }
    throw error;
  }
}

async function isOwnerAlive(owner) {
  if (
    owner.hostname !== os.hostname() ||
    !Number.isInteger(owner.pid) ||
    owner.pid <= 0 ||
    typeof owner.token !== 'string'
  ) {
    throw new Error(
      'Execution lock owner cannot be verified. Manual inspection is required.'
    );
  }

  try {
    process.kill(owner.pid, 0);
  } catch (error) {
    if (error.code === 'ESRCH') return false;

    if (error.code === 'EPERM') {
      throw new Error(`Cannot verify lock owner PID ${owner.pid}.`);
    }

    throw error;
  }

  if (process.platform !== 'linux') {
    throw new Error(
      'Cannot safely verify process identity on this platform. ' +
      'Manual inspection is required.'
    );
  }

  let actualStartTime;

  try {
    actualStartTime = await getProcessStartTime(owner.pid);
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }

  if (
    typeof owner.processStartTime !== 'string' ||
    actualStartTime !== owner.processStartTime
  ) {
    return false;
  }

  return true;
}

export async function acquireExecutionLock(stateDirectory) {
  const lockDirectory = path.join(
    stateDirectory,
    'crew-execution.lock'
  );

  const ownerFile = path.join(lockDirectory, 'owner.json');
  const recoveryDirectory = `${lockDirectory}.recovery`;

  await mkdir(stateDirectory, { recursive: true });

  const owner = {
    token: randomUUID(),
    pid: process.pid,
    hostname: os.hostname(),
    processStartTime: await getProcessStartTime(process.pid),
    startedAt: new Date().toISOString()
  };

  if (!(await createStagedLock(stateDirectory, lockDirectory, owner))) {
    const observedOwner = await readOwner(ownerFile);

    if (await isOwnerAlive(observedOwner)) {
      throw new Error(
        `Another Crew instance is running (PID ${observedOwner.pid}).`
      );
    }

    // Only one stale-recovery operation may run at a time.
    try {
      await mkdir(recoveryDirectory);
    } catch (error) {
      if (error.code === 'EEXIST') {
        throw new Error(
          'Another stale-lock recovery is in progress. ' +
          'Manual inspection is required if it does not finish.'
        );
      }
      throw error;
    }

    let staleDirectory;

    try {
      const currentOwner = await readOwner(ownerFile);

      if (currentOwner.token !== observedOwner.token) {
        throw new Error(
          'Lock ownership changed during recovery. Please retry.'
        );
      }

      if (await isOwnerAlive(currentOwner)) {
        throw new Error(
          `Another Crew instance is running (PID ${currentOwner.pid}).`
        );
      }

      staleDirectory = `${lockDirectory}.stale-${randomUUID()}`;

      await rename(lockDirectory, staleDirectory);

      const movedOwner = await readOwner(
        path.join(staleDirectory, 'owner.json')
      );

      if (movedOwner.token !== currentOwner.token) {
        // Never delete a lock that changed ownership during takeover.
        try {
          await rename(staleDirectory, lockDirectory);
          staleDirectory = null;
        } catch {
          throw new Error(
            'Lock ownership changed during takeover. ' +
            'The displaced lock was preserved for manual inspection.'
          );
        }

        throw new Error('Lock ownership changed during recovery. Retry.');
      }

      if (!(await createStagedLock(stateDirectory, lockDirectory, owner))) {
        throw new Error(
          'Another Crew instance acquired the lock during recovery.'
        );
      }

      await rm(staleDirectory, { recursive: true, force: false });
      staleDirectory = null;
    } finally {
      await rm(recoveryDirectory, {
        recursive: true,
        force: true
      });

      // Preserve any displaced directory if recovery did not finish.
      if (staleDirectory) {
        // Intentionally retained for manual inspection.
      }
    }
  }

  let released = false;

  return async function releaseExecutionLock() {
    if (released) return;

    const currentOwner = await readOwner(ownerFile);

    if (currentOwner.token !== owner.token) {
      throw new Error(
        'Execution lock ownership changed; refusing to release it.'
      );
    }

    const releaseDirectory =
      `${lockDirectory}.release-${randomUUID()}`;

    await rename(lockDirectory, releaseDirectory);

    try {
      const movedOwner = await readOwner(
        path.join(releaseDirectory, 'owner.json')
      );

      if (movedOwner.token !== owner.token) {
        try {
          await rename(releaseDirectory, lockDirectory);
        } catch {
          throw new Error(
            'Lock ownership changed during release. ' +
            'The displaced lock was preserved.'
          );
        }

        throw new Error(
          'Execution lock ownership changed; refusing to release it.'
        );
      }

      await rm(releaseDirectory, {
        recursive: true,
        force: false
      });

      released = true;
    } catch (error) {
      throw error;
    }
  };
}
