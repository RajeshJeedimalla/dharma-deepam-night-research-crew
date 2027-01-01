import path from 'node:path';

export function validateRepositoryConfig(config, baseDirectory = process.cwd()) {
  if (!Array.isArray(config)) {
    throw new Error('Repository configuration must be an array.');
  }

  if (config.length === 0) {
    throw new Error('At least one repository must be configured.');
  }

  const ids = new Set();

  return config.map((repository, index) => {
    if (!repository || typeof repository !== 'object' || Array.isArray(repository)) {
      throw new Error(`Repository entry ${index + 1} must be an object.`);
    }

    const { id, path: repositoryPath, enabled = true } = repository;

    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(id)) {
      throw new Error(`Repository entry ${index + 1} has an invalid ID.`);
    }

    if (ids.has(id)) {
      throw new Error(`Duplicate repository ID: ${id}`);
    }

    if (typeof repositoryPath !== 'string' || repositoryPath.trim() === '') {
      throw new Error(`Repository "${id}" must have a valid path.`);
    }

    if (typeof enabled !== 'boolean') {
      throw new Error(`Repository "${id}" enabled must be a boolean.`);
    }

    ids.add(id);

    return {
      id,
      path: path.resolve(baseDirectory, repositoryPath),
      enabled
    };
  });
}