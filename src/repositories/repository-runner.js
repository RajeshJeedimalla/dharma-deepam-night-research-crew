
import path from 'node:path';
import { spawn } from 'node:child_process';

export function runRepository(repository, options = {}) {
  const {
    stateRoot = path.resolve('.omega/repositories'),
    timeoutMs = 30 * 60 * 1000,
    scriptPath = path.resolve('src/omega/run-crew.js'),
    spawnProcess = spawn,
    killGraceMs = 5000
  } = options;

  const stateDirectory = path.join(stateRoot, repository.id);

  return new Promise((resolve) => {
    let settled = false;
    let timedOut = false;
    let timer;
    let killTimer;

    const finish = (result) => {
      if (settled) return;

      settled = true;
      clearTimeout(timer);
      clearTimeout(killTimer);

      resolve({
        repositoryId: repository.id,
        ...result
      });
    };

    const safelyKill = (child, signal) => {
      try {
        return child.kill(signal);
      } catch {
        return false;
      }
    };

    let child;

    try {
      child = spawnProcess(process.execPath, [scriptPath], {
        cwd: repository.path,
        env: {
          ...process.env,
          OMEGA_STATE_DIR: stateDirectory
        },
        stdio: 'inherit'
      });
    } catch (error) {
      finish({
        status: 'failed',
        error: error.message
      });
      return;
    }

    timer = setTimeout(() => {
      timedOut = true;

      safelyKill(child, 'SIGTERM');

      killTimer = setTimeout(() => {
        if (!settled) {
          safelyKill(child, 'SIGKILL');
        }
      }, killGraceMs);
    }, timeoutMs);

    child.once('error', (error) => {
      finish({
        status: 'failed',
        error: error.message
      });
    });

    child.once('close', (code, signal) => {
      finish({
        status: timedOut
          ? 'timeout'
          : code === 0
            ? 'success'
            : 'failed',
        exitCode: code,
        signal
      });
    });
  });
}
