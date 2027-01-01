
export class RepositoryDiscovery {
  constructor(githubClient) {
    if (!githubClient || typeof githubClient.request !== 'function') {
      throw new Error('A valid GitHub client is required.');
    }

    this.githubClient = githubClient;
  }

  async listRepositories(options = {}) {
    const {
      perPage = 100,
      maxPages = 10,
      visibility = 'all',
      affiliation = 'owner,collaborator,organization_member'
    } = options;

    if (!Number.isInteger(perPage) || perPage < 1 || perPage > 100) {
      throw new Error('perPage must be between 1 and 100.');
    }

    if (!Number.isInteger(maxPages) || maxPages < 1) {
      throw new Error('maxPages must be a positive integer.');
    }

    const repositories = [];

    for (let page = 1; page <= maxPages; page++) {
      const query = new URLSearchParams({
        per_page: String(perPage),
        page: String(page),
        visibility,
        affiliation,
        sort: 'updated',
        direction: 'desc'
      });

      const response = await this.githubClient.request(
        `/user/repos?${query.toString()}`
      );

      if (!Array.isArray(response)) {
        throw new Error('GitHub returned an invalid repository list.');
      }

      repositories.push(
        ...response.map((repository) => ({
          id: repository.id,
          name: repository.name,
          fullName: repository.full_name,
          owner: repository.owner?.login,
          private: repository.private,
          cloneUrl: repository.clone_url,
          defaultBranch: repository.default_branch,
          htmlUrl: repository.html_url
        }))
      );

      if (response.length < perPage) {
        break;
      }
    }

    return repositories;
  }
}
