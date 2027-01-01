
import { runRepository } from './repository-runner.js';

export async function runRepositories(repositories, options = {}) {
  const enabledRepositories = repositories.filter(
    (repository) => repository.enabled
  );

  const results = [];

  for (const repository of enabledRepositories) {
    console.log(`\n===== Repository: ${repository.id} =====`);
    console.log(`Path: ${repository.path}`);

    let result;

    try {
      result = await runRepository(repository, options);

      if (
        !result ||
        typeof result !== 'object' ||
        typeof result.status !== 'string'
      ) {
        throw new Error('Repository runner returned an invalid result.');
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
