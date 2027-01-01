
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { GitHubClient } from './github-client.js';
import { RepositoryDiscovery } from './repository-discovery.js';
import { RepositoryRegistration } from './repository-registration.js';

export async function registerRepository(fullName, options = {}) {
  if (
    typeof fullName !== 'string' ||
    !/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(fullName)
  ) {
    throw new Error(
      'Provide a valid repository name in owner/repository format.'
    );
  }

  const githubClient =
    options.githubClient ?? new GitHubClient();

  const discovery =
    options.discovery ?? new RepositoryDiscovery(githubClient);

  const registration =
    options.registration ?? new RepositoryRegistration();

  console.log(`Discovering GitHub repository: ${fullName}`);

  const repositories = await discovery.listRepositories();

  const repository = repositories.find(
    (item) => item.fullName.toLowerCase() === fullName.toLowerCase()
  );

  if (!repository) {
    throw new Error(
      `Repository not found or not accessible: ${fullName}`
    );
  }

  console.log(`Repository found: ${repository.fullName}`);
  console.log('Starting local registration...');

  const result = await registration.register(repository, {
    enabled: false
  });

  console.log('Repository registered successfully.');
  console.log(`ID: ${result.id}`);
  console.log(`Local path: ${result.path}`);
  console.log(`Enabled: ${result.enabled}`);

  return result;
}

async function main() {
  const fullName = process.argv[2];

  if (!fullName) {
    console.error(
      'Usage: npm run register-repo -- owner/repository'
    );
    process.exitCode = 1;
    return;
  }

  try {
    await registerRepository(fullName);
  } catch (error) {
    console.error(`Registration failed: ${error.message}`);
    process.exitCode = 1;
  }
}

const currentFile = fileURLToPath(import.meta.url);
const invokedFile = process.argv[1]
  ? path.resolve(process.argv[1])
  : '';

if (currentFile === invokedFile) {
  await main();
}
