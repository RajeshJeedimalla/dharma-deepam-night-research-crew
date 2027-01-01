import { describe, it, expect, vi } from 'vitest';
import { RepositorySync } from '../src/github/repository-sync.js';

describe('RepositorySync', () => {
  const repository = {
    id: 'test-repository',
    path: '/repos/test-repository'
  };

  it('skips synchronization when local changes exist', async () => {
    const runGit = vi.fn().mockResolvedValue({
      stdout: ' M README.md'
    });

    const sync = new RepositorySync({ runGit });

    const result = await sync.sync(repository);

    expect(result.success).toBe(false);
    expect(result.reason).toBe('LOCAL_CHANGES');
    expect(runGit).toHaveBeenCalledTimes(1);
  });

  it('fetches and updates a clean repository using fast-forward', async () => {
    const runGit = vi.fn()
      .mockResolvedValueOnce({ stdout: '' })
      .mockResolvedValueOnce({ stdout: '' })
      .mockResolvedValueOnce({ stdout: 'main\n' })
      .mockResolvedValueOnce({ stdout: 'origin/main\n' })
      .mockResolvedValueOnce({ stdout: '' })
      .mockResolvedValueOnce({ stdout: '3\n' })
      .mockResolvedValueOnce({ stdout: '' });

    const sync = new RepositorySync({ runGit });

    const result = await sync.sync(repository);

    expect(result.success).toBe(true);
    expect(result.updatedCommits).toBe(3);
    expect(result.branch).toBe('main');

    expect(runGit).toHaveBeenLastCalledWith(
      'git',
      ['merge', '--ff-only', 'origin/main'],
      expect.objectContaining({
        cwd: repository.path
      })
    );
  });

  it('does not merge when repository is already up to date', async () => {
    const runGit = vi.fn()
      .mockResolvedValueOnce({ stdout: '' })
      .mockResolvedValueOnce({ stdout: '' })
      .mockResolvedValueOnce({ stdout: 'main\n' })
      .mockResolvedValueOnce({ stdout: 'origin/main\n' })
      .mockResolvedValueOnce({ stdout: '' })
      .mockResolvedValueOnce({ stdout: '0\n' });

    const sync = new RepositorySync({ runGit });

    const result = await sync.sync(repository);

    expect(result.success).toBe(true);
    expect(result.updatedCommits).toBe(0);
    expect(runGit).toHaveBeenCalledTimes(6);
  });

  it('reports when the branch has no upstream', async () => {
    const runGit = vi.fn()
      .mockResolvedValueOnce({ stdout: '' })
      .mockResolvedValueOnce({ stdout: '' })
      .mockResolvedValueOnce({ stdout: 'main\n' })
      .mockResolvedValueOnce({ stdout: '' });

    const sync = new RepositorySync({ runGit });

    const result = await sync.sync(repository);

    expect(result.success).toBe(false);
    expect(result.reason).toBe('NO_UPSTREAM');
  });

  it('rejects synchronization when branches have diverged', async () => {
    const divergenceError = new Error('Not an ancestor');
    divergenceError.code = 1;

    const runGit = vi.fn()
      .mockResolvedValueOnce({ stdout: '' })
      .mockResolvedValueOnce({ stdout: '' })
      .mockResolvedValueOnce({ stdout: 'main\n' })
      .mockResolvedValueOnce({ stdout: 'origin/main\n' })
      .mockRejectedValueOnce(divergenceError);

    const sync = new RepositorySync({ runGit });

    await expect(sync.sync(repository)).rejects.toThrow(
      'Repository has diverged or local commits need protection.'
    );
  });

  it('rejects a missing repository path', async () => {
    const sync = new RepositorySync({
      runGit: vi.fn()
    });

    await expect(sync.sync({})).rejects.toThrow(
      'Repository path is required.'
    );
  });
});