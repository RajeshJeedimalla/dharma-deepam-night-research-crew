
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { validateRepositoryConfig } from './repository-config.js';
import { runRepositories } from './repository-coordinator.js';

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);

const configPath = path.resolve(
  process.argv[2] ||
    path.join(projectRoot, '.github/config/repositories.json')
);

try {
  const rawConfig = JSON.parse(
    await readFile(configPath, 'utf8')
  );

  const repositories = validateRepositoryConfig(
    rawConfig,
    path.dirname(configPath)
  );

  const results = await runRepositories(repositories, {
    stateRoot: path.join(projectRoot, '.omega/repositories'),
    scriptPath: path.join(projectRoot, 'src/omega/run-crew.js')
  });

  console.log('\n===== MULTI-REPOSITORY SUMMARY =====');

  let successful = 0;
  let failed = 0;

  for (const result of results) {
    const status =
      typeof result?.status === 'string'
        ? result.status
        : 'failed';

    const repositoryId = result?.repositoryId || 'unknown';

    console.log(`${repositoryId}: ${status.toUpperCase()}`);

    if (status === 'success') {
      successful++;
    } else {
      failed++;

      if (result?.error) {
        console.error(`  Error: ${result.error}`);
      }
    }
  }

  console.log(
    `\nTotal: ${results.length}, Successful: ${successful}, Failed: ${failed}`
  );

  if (failed > 0) {
    process.exitCode = 1;
  }
} catch (error) {
  console.error(
    'Multi-repository execution failed:',
    error.message
  );

  process.exitCode = 1;
}
