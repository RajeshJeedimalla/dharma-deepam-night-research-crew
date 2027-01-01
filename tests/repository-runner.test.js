
import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { runRepository } from '../src/repositories/repository-runner.js';

function createChild() {
  const child = new EventEmitter();
  child.kill = vi.fn();
  return child;
}

describe('runRepository', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reports successful execution', async () => {
    const child = createChild();
    const spawnProcess = vi.fn(() => child);

    const resultPromise = runRepository(
      { id: 'repo-a', path: '/workspace/repo-a' },
      { spawnProcess }
    );

    child.emit('close', 0, null);

    await expect(resultPromise).resolves.toMatchObject({
      repositoryId: 'repo-a',
      status: 'success',
      exitCode: 0
    });
  });

  it('reports failed execution', async () => {
    const child = createChild();

    const resultPromise = runRepository(
      { id: 'repo-a', path: '/workspace/repo-a' },
      { spawnProcess: () => child }
    );

    child.emit('close', 1, null);

    await expect(resultPromise).resolves.toMatchObject({
      repositoryId: 'repo-a',
      status: 'failed',
      exitCode: 1
    });
  });

  it('reports child-process startup errors', async () => {
    const resultPromise = runRepository(
      { id: 'repo-a', path: '/workspace/repo-a' },
      {
        spawnProcess: () => {
          throw new Error('Unable to start process');
        }
      }
    );

    await expect(resultPromise).resolves.toMatchObject({
      repositoryId: 'repo-a',
      status: 'failed',
      error: 'Unable to start process'
    });
  });

  it('terminates a timed-out process and reports timeout after close', async () => {
    vi.useFakeTimers();

    const child = createChild();

    const resultPromise = runRepository(
      { id: 'repo-a', path: '/workspace/repo-a' },
      {
        spawnProcess: () => child,
        timeoutMs: 100,
        killGraceMs: 50
      }
    );

    await vi.advanceTimersByTimeAsync(100);
    expect(child.kill).toHaveBeenCalledWith('SIGTERM');

    await vi.advanceTimersByTimeAsync(50);
    expect(child.kill).toHaveBeenCalledWith('SIGKILL');

    child.emit('close', null, 'SIGKILL');

    await expect(resultPromise).resolves.toMatchObject({
      repositoryId: 'repo-a',
      status: 'timeout'
    });
  });

  it('assigns independent state directories to repositories', async () => {
    const children = [createChild(), createChild()];
    const spawnProcess = vi.fn()
      .mockReturnValueOnce(children[0])
      .mockReturnValueOnce(children[1]);

    const options = {
      stateRoot: '/workspace/.omega/repositories',
      spawnProcess
    };

    const first = runRepository(
      { id: 'repo-a', path: '/workspace/repo-a' },
      options
    );

    const second = runRepository(
      { id: 'repo-b', path: '/workspace/repo-b' },
      options
    );

    expect(spawnProcess.mock.calls[0][2].env.OMEGA_STATE_DIR)
      .toBe('/workspace/.omega/repositories/repo-a');

    expect(spawnProcess.mock.calls[1][2].env.OMEGA_STATE_DIR)
      .toBe('/workspace/.omega/repositories/repo-b');

    children[0].emit('close', 0, null);
    children[1].emit('close', 0, null);

    await expect(first).resolves.toMatchObject({ status: 'success' });
    await expect(second).resolves.toMatchObject({ status: 'success' });
  });
});
