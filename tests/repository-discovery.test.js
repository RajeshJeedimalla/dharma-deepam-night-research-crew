
import { describe, it, expect, vi } from 'vitest';
import { RepositoryDiscovery } from '../src/github/repository-discovery.js';

describe('RepositoryDiscovery', () => {
  it('maps GitHub repositories into application records', async () => {
    const githubClient = {
      request: vi.fn().mockResolvedValue([
        {
          id: 123,
          name: 'sample-repo',
          full_name: 'owner/sample-repo',
          owner: { login: 'owner' },
          private: true,
          clone_url: 'https://github.com/owner/sample-repo.git',
          default_branch: 'main',
          html_url: 'https://github.com/owner/sample-repo'
        }
      ])
    };

    const discovery = new RepositoryDiscovery(githubClient);
    const repositories = await discovery.listRepositories();

    expect(repositories).toEqual([
      {
        id: 123,
        name: 'sample-repo',
        fullName: 'owner/sample-repo',
        owner: 'owner',
        private: true,
        cloneUrl: 'https://github.com/owner/sample-repo.git',
        defaultBranch: 'main',
        htmlUrl: 'https://github.com/owner/sample-repo'
      }
    ]);
  });

  it('supports pagination', async () => {
    const firstPage = Array.from({ length: 2 }, (_, index) => ({
      id: index + 1,
      name: `repo-${index + 1}`,
      full_name: `owner/repo-${index + 1}`
    }));

    const secondPage = [
      {
        id: 3,
        name: 'repo-3',
        full_name: 'owner/repo-3'
      }
    ];

    const githubClient = {
      request: vi.fn()
        .mockResolvedValueOnce(firstPage)
        .mockResolvedValueOnce(secondPage)
    };

    const discovery = new RepositoryDiscovery(githubClient);

    const repositories = await discovery.listRepositories({
      perPage: 2
    });

    expect(repositories).toHaveLength(3);
    expect(githubClient.request).toHaveBeenCalledTimes(2);
  });

  it('stops when the returned page is empty', async () => {
    const githubClient = {
      request: vi.fn().mockResolvedValue([])
    };

    const discovery = new RepositoryDiscovery(githubClient);
    const repositories = await discovery.listRepositories();

    expect(repositories).toEqual([]);
    expect(githubClient.request).toHaveBeenCalledOnce();
  });

  it('rejects an invalid API response', async () => {
    const githubClient = {
      request: vi.fn().mockResolvedValue({
        message: 'Not an array'
      })
    };

    const discovery = new RepositoryDiscovery(githubClient);

    await expect(
      discovery.listRepositories()
    ).rejects.toThrow('invalid repository list');
  });

  it('validates pagination settings', async () => {
    const githubClient = {
      request: vi.fn()
    };

    const discovery = new RepositoryDiscovery(githubClient);

    await expect(
      discovery.listRepositories({ perPage: 101 })
    ).rejects.toThrow('perPage');

    await expect(
      discovery.listRepositories({ maxPages: 0 })
    ).rejects.toThrow('maxPages');

    expect(githubClient.request).not.toHaveBeenCalled();
  });

  it('rejects an invalid GitHub client', () => {
    expect(
      () => new RepositoryDiscovery(null)
    ).toThrow('valid GitHub client');
  });
});
