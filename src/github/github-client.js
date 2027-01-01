import { getGitHubToken } from './github-auth.js';

const GITHUB_API_BASE = 'https://api.github.com';

export class GitHubClient {
  constructor(options = {}) {
    this.token = options.token ?? getGitHubToken();
    this.fetch = options.fetch ?? globalThis.fetch;
    this.baseUrl = options.baseUrl ?? GITHUB_API_BASE;

    if (typeof this.fetch !== 'function') {
      throw new Error('A valid fetch implementation is required.');
    }
  }

  async request(endpoint, options = {}) {
    const url = new URL(endpoint, this.baseUrl);

    const response = await this.fetch(url, {
      ...options,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${this.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...options.headers
      }
    });

    if (!response.ok) {
      throw new Error(
        `GitHub API request failed: ${response.status} ${response.statusText}`
      );
    }

    if (response.status === 204) {
      return null;
    }

    return response.json();
  }
}
