
import { describe, it, expect, vi } from 'vitest';
import { getGitHubToken } from '../src/github/github-auth.js';
import { GitHubClient } from '../src/github/github-client.js';

describe('GitHub authentication', () => {
  it('returns a configured token', () => {
    const token = getGitHubToken({
      DHARMA_GITHUB_TOKEN: 'test-token'
    });

    expect(token).toBe('test-token');
  });

  it('rejects a missing token', () => {
    expect(() => getGitHubToken({})).toThrow(
      'DHARMA_GITHUB_TOKEN is not configured'
    );
  });

  it('trims whitespace from the token', () => {
    const token = getGitHubToken({
      DHARMA_GITHUB_TOKEN: '  test-token  '
    });

    expect(token).toBe('test-token');
  });
});

describe('GitHubClient', () => {
  it('sends authenticated GitHub API requests', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        login: 'RajeshJeedimalla'
      })
    });

    const client = new GitHubClient({
      token: 'test-token',
      fetch: fetchMock
    });

    const result = await client.request('/user');

    expect(result.login).toBe('RajeshJeedimalla');
    expect(fetchMock).toHaveBeenCalledOnce();

    const [url, options] = fetchMock.mock.calls[0];

    expect(url.toString()).toBe('https://api.github.com/user');
    expect(options.headers.Authorization).toBe('Bearer test-token');
    expect(options.headers.Accept).toBe(
      'application/vnd.github+json'
    );
  });

  it('throws when GitHub API returns an error', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      statusText: 'Unauthorized'
    });

    const client = new GitHubClient({
      token: 'invalid-token',
      fetch: fetchMock
    });

    await expect(client.request('/user')).rejects.toThrow(
      'GitHub API request failed: 401 Unauthorized'
    );
  });

  it('returns null for HTTP 204', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 204,
      statusText: 'No Content'
    });

    const client = new GitHubClient({
      token: 'test-token',
      fetch: fetchMock
    });

    const result = await client.request('/user');

    expect(result).toBeNull();
  });
});
