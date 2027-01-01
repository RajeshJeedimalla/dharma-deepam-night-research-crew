import { runRepository } from './repository-runner.js';
import { RepositorySync } from '../github/repository-sync.js';

export async function runRepositories(repositories, options = {}) {
  const enabledRepositories = repositories.filter(
    (repository) => repository.enabled
  );

  const results = [];

  const repositorySync =
    options.repositorySync ?? new RepositorySync();

  for (const repository of enabledRepositories) {
    console.log(`\n===== Repository: ${repository.id} =====`);
    console.log(`Path: ${repository.path}`);

    let result;

    try {
      const syncResult = await repositorySync.sync(repository);

      if (!syncResult.success) {
        result = {
          repositoryId: repository.id,
          status: 'skipped',
          reason: syncResult.reason,
          message: syncResult.message
        };
      } else {
        result = await runRepository(repository, options);

        if (
          !result ||
          typeof result !== 'object' ||
          typeof result.status !== 'string'
        ) {
          throw new Error('Repository runner returned an invalid result.');
        }

        result = {
          ...result,
          synchronization: syncResult
        };
      }
    } catch (error) {
      result = {
        repositoryId: repository.id,
        status: 'failed',
        error: error.message
      };
    }

    results.push({
      repositoryId: repository.id,
      ...result
    });

    console.log(
      `Repository ${repository.id}: ${result.status.toUpperCase()}`
    );
  }

  return results;
}