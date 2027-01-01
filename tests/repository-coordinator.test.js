
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/repositories/repository-runner.js', () => ({
  runRepository: vi.fn()
}));

import { runRepository } from '../src/repositories/repository-runner.js';
import { runRepositories } from '../src/repositories/repository-coordinator.js';

describe('runRepositories', () => {
  afterEach(() => {
    vi.resetAllMocks();
  });

  it('runs enabled repositories sequentially', async () => {
    const repositories = [
      { id: 'repo-a', path: '/repos/a', enabled: true },
      { id: 'repo-b', path: '/repos/b', enabled: true }
    ];

    runRepository
      .mockResolvedValueOnce({
        repositoryId: 'repo-a',
        status: 'success'
      })
      .mockResolvedValueOnce({
        repositoryId: 'repo-b',
        status: 'success'
      });

    const results = await runRepositories(repositories);

    expect(runRepository).toHaveBeenCalledTimes(2);
    expect(results.map((result) => result.status))
      .toEqual(['success', 'success']);
  });

  it('skips disabled repositories', async () => {
    const repositories = [
      { id: 'repo-a', path: '/repos/a', enabled: false },
      { id: 'repo-b', path: '/repos/b', enabled: true }
    ];

    runRepository.mockResolvedValue({
      repositoryId: 'repo-b',
      status: 'success'
    });

    const results = await runRepositories(repositories);

    expect(runRepository).toHaveBeenCalledTimes(1);
    expect(runRepository).toHaveBeenCalledWith(
      repositories[1],
      {}
    );
    expect(results).toHaveLength(1);
    expect(results[0].repositoryId).toBe('repo-b');
  });

  it('continues when a repository returns a failure', async () => {
    const repositories = [
      { id: 'repo-a', path: '/repos/a', enabled: true },
      { id: 'repo-b', path: '/repos/b', enabled: true }
    ];

    runRepository
      .mockResolvedValueOnce({
        repositoryId: 'repo-a',
        status: 'failed',
        error: 'Scan failed'
      })
      .mockResolvedValueOnce({
        repositoryId: 'repo-b',
        status: 'success'
      });

    const results = await runRepositories(repositories);

    expect(runRepository).toHaveBeenCalledTimes(2);
    expect(results.map((result) => result.status))
      .toEqual(['failed', 'success']);
  });

  it('continues when the repository runner throws an exception', async () => {
    const repositories = [
      { id: 'repo-a', path: '/repos/a', enabled: true },
      { id: 'repo-b', path: '/repos/b', enabled: true }
    ];

    runRepository
      .mockRejectedValueOnce(new Error('Unexpected runner error'))
      .mockResolvedValueOnce({
        repositoryId: 'repo-b',
        status: 'success'
      });

    const results = await runRepositories(repositories);

    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      repositoryId: 'repo-a',
      status: 'failed',
      error: 'Unexpected runner error'
    });
    expect(results[1].status).toBe('success');
  });

  it('returns an empty result when no repositories are enabled', async () => {
    const results = await runRepositories([
      { id: 'repo-a', path: '/repos/a', enabled: false }
    ]);

    expect(results).toEqual([]);
    expect(runRepository).not.toHaveBeenCalled();
  });
});
