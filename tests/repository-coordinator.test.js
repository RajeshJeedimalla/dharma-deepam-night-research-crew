import { describe, it, expect, vi } from 'vitest';

vi.mock('../src/repositories/repository-runner.js', () => ({
  runRepository: vi.fn()
}));

import { runRepository } from '../src/repositories/repository-runner.js';
import { runRepositories } from '../src/repositories/repository-coordinator.js';

describe('runRepositories', () => {
  const repositories = [
    { id: 'repo-a', path: '/repos/a', enabled: true },
    { id: 'repo-b', path: '/repos/b', enabled: true },
    { id: 'repo-c', path: '/repos/c', enabled: false }
  ];

  const successfulSync = {
    success: true,
    updatedCommits: 0
  };

  const createSync = () => ({
    sync: vi.fn().mockResolvedValue(successfulSync)
  });

  it('runs enabled repositories sequentially after synchronization', async () => {
    const repositorySync = createSync();

    runRepository.mockResolvedValue({
      status: 'success'
    });

    const results = await runRepositories(repositories, {
      repositorySync
    });

    expect(repositorySync.sync).toHaveBeenCalledTimes(2);
    expect(runRepository).toHaveBeenCalledTimes(2);
    expect(results.map((result) => result.status))
      .toEqual(['success', 'success']);
  });

  it('skips disabled repositories', async () => {
    const repositorySync = createSync();

    runRepository.mockResolvedValue({
      status: 'success'
    });

    await runRepositories(repositories, {
      repositorySync
    });

    expect(repositorySync.sync).toHaveBeenCalledTimes(2);
    expect(runRepository).toHaveBeenCalledTimes(2);
    expect(repositorySync.sync)
      .not.toHaveBeenCalledWith(repositories[2]);
  });

  it('continues when a repository returns a failure', async () => {
    const repositorySync = createSync();

    runRepository
      .mockResolvedValueOnce({ status: 'failed' })
      .mockResolvedValueOnce({ status: 'success' });

    const results = await runRepositories(repositories, {
      repositorySync
    });

    expect(runRepository).toHaveBeenCalledTimes(2);
    expect(results.map((result) => result.status))
      .toEqual(['failed', 'success']);
  });

  it('continues when the repository runner throws an exception', async () => {
    const repositorySync = createSync();

    runRepository
      .mockRejectedValueOnce(new Error('Unexpected runner error'))
      .mockResolvedValueOnce({ status: 'success' });

    const results = await runRepositories(repositories, {
      repositorySync
    });

    expect(results).toHaveLength(2);

    expect(results[0]).toMatchObject({
      repositoryId: 'repo-a',
      status: 'failed',
      error: 'Unexpected runner error'
    });

    expect(results[1].status).toBe('success');
  });

  it('skips a repository when synchronization is unsuccessful', async () => {
    const repositorySync = createSync();

    repositorySync.sync
      .mockResolvedValueOnce({
        success: false,
        reason: 'LOCAL_CHANGES',
        message: 'Local changes detected.'
      })
      .mockResolvedValueOnce(successfulSync);

    runRepository.mockResolvedValue({
      status: 'success'
    });

    const results = await runRepositories(repositories, {
      repositorySync
    });

    expect(runRepository).toHaveBeenCalledTimes(1);
    expect(results[0]).toMatchObject({
      repositoryId: 'repo-a',
      status: 'skipped',
      reason: 'LOCAL_CHANGES'
    });
    expect(results[1].status).toBe('success');
  });

  it('continues when synchronization throws an exception', async () => {
    const repositorySync = createSync();

    repositorySync.sync
      .mockRejectedValueOnce(new Error('Git fetch failed'))
      .mockResolvedValueOnce(successfulSync);

    runRepository.mockResolvedValue({
      status: 'success'
    });

    const results = await runRepositories(repositories, {
      repositorySync
    });

    expect(results[0]).toMatchObject({
      repositoryId: 'repo-a',
      status: 'failed',
      error: 'Git fetch failed'
    });

    expect(results[1].status).toBe('success');
    expect(runRepository).toHaveBeenCalledTimes(1);
  });

  it('returns an empty result when no repositories are enabled', async () => {
    const repositorySync = createSync();

    const results = await runRepositories(
      [{ id: 'repo-c', path: '/repos/c', enabled: false }],
      { repositorySync }
    );

    expect(results).toEqual([]);
    expect(repositorySync.sync).not.toHaveBeenCalled();
    expect(runRepository).not.toHaveBeenCalled();
  });
});