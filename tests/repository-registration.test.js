
import { describe, it, expect, vi } from 'vitest';
import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  stat,
  writeFile,
  access
} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { RepositoryRegistration } from '../src/github/repository-registration.js';

describe('RepositoryRegistration', () => {
  let root;
  let service;
  let runGit;

  async function setup(options = {}) {
    root = await mkdtemp(
      path.join(os.tmpdir(), 'dharma-registration-')
    );

    const repositoriesDirectory = path.join(root, 'repositories');
    const configPath = path.join(
      root,
      '.github/config/repositories.json'
    );

    await mkdir(path.dirname(configPath), { recursive: true });
    await writeFile(configPath, '[]\n');

    runGit = options.runGit ?? vi.fn(async (_command, args) => {
      await mkdir(args.at(-1), { recursive: true });
    });

    service = new RepositoryRegistration({
      cwd: root,
      repositoriesDirectory,
      configPath,
      runGit
    });

    return { repositoriesDirectory, configPath };
  }

  async function cleanup() {
    if (root) {
      await rm(root, { recursive: true, force: true });
      root = undefined;
    }
  }

  const repository = {
    fullName: 'RajeshJeedimalla/test-repository',
    cloneUrl: 'https://github.com/RajeshJeedimalla/test-repository.git'
  };

  it('clones and registers a repository as disabled', async () => {
    const { configPath, repositoriesDirectory } = await setup();

    try {
      const result = await service.register(repository);

      expect(result).toEqual({
        id: 'RajeshJeedimalla-test-repository',
        path: 'repositories/RajeshJeedimalla-test-repository',
        enabled: false
      });

      expect(runGit).toHaveBeenCalledOnce();

      const config = JSON.parse(await readFile(configPath, 'utf8'));
      expect(config).toEqual([result]);

      const repositoryDirectory = path.join(
        repositoriesDirectory,
        result.id
      );

      expect((await stat(repositoryDirectory)).isDirectory()).toBe(true);
    } finally {
      await cleanup();
    }
  });

  it('rejects an invalid GitHub clone URL', async () => {
    await setup();

    try {
      await expect(
        service.register({
          ...repository,
          cloneUrl: 'https://example.com/other/repository.git'
        })
      ).rejects.toThrow('Clone URL does not match');

      expect(runGit).not.toHaveBeenCalled();
    } finally {
      await cleanup();
    }
  });

  it('rejects a repository already registered', async () => {
    const { configPath } = await setup();

    try {
      await writeFile(
        configPath,
        JSON.stringify([{
          id: 'RajeshJeedimalla-test-repository',
          path: 'repositories/RajeshJeedimalla-test-repository',
          enabled: false
        }])
      );

      await expect(service.register(repository))
        .rejects.toThrow('already registered');

      expect(runGit).not.toHaveBeenCalled();
    } finally {
      await cleanup();
    }
  });

  it('rejects an existing destination directory', async () => {
    const { repositoriesDirectory } = await setup();

    try {
      await mkdir(
        path.join(
          repositoriesDirectory,
          'RajeshJeedimalla-test-repository'
        ),
        { recursive: true }
      );

      await expect(service.register(repository))
        .rejects.toThrow('directory already exists');

      expect(runGit).not.toHaveBeenCalled();
    } finally {
      await cleanup();
    }
  });

  it('does not register when cloning fails', async () => {
    const { configPath } = await setup();

    try {
      runGit.mockRejectedValueOnce(new Error('Git clone failed'));

      await expect(service.register(repository))
        .rejects.toThrow('Git clone failed');

      expect(JSON.parse(await readFile(configPath, 'utf8'))).toEqual([]);
    } finally {
      await cleanup();
    }
  });

  it('rejects a second registration while the lock is held', async () => {
    await setup();

    let finishClone;

    runGit.mockImplementationOnce(() => new Promise((resolve) => {
      finishClone = resolve;
    }));

    try {
      const firstRegistration = service.register(repository);

      // Wait until the first registration has acquired its lock.
      while (!finishClone) {
        await new Promise((resolve) => setTimeout(resolve, 1));
      }

      await expect(service.register(repository))
        .rejects.toThrow('Another repository registration is already in progress');

      finishClone({});

      await firstRegistration;
    } finally {
      await cleanup();
    }
  });

  it('removes a partial clone directory when cloning fails', async () => {
    const { repositoriesDirectory } = await setup();

    runGit.mockImplementationOnce(async (_command, args) => {
      await mkdir(args.at(-1), { recursive: true });
      throw new Error('Network interruption');
    });

    try {
      await expect(service.register(repository))
        .rejects.toThrow('Network interruption');

      const destination = path.join(
        repositoriesDirectory,
        'RajeshJeedimalla-test-repository'
      );

      await expect(access(destination)).rejects.toThrow();
    } finally {
      await cleanup();
    }
  });

  it('rejects invalid configuration JSON without overwriting it', async () => {
    const { configPath } = await setup();

    try {
      await writeFile(configPath, '{invalid-json');

      await expect(service.register(repository))
        .rejects.toThrow('invalid JSON');

      expect(await readFile(configPath, 'utf8')).toBe('{invalid-json');
      expect(runGit).not.toHaveBeenCalled();
    } finally {
      await cleanup();
    }
  });

  it('does not leave temporary config files after a successful registration', async () => {
    const { configPath } = await setup();

    try {
      await service.register(repository);

      const { readdir } = await import('node:fs/promises');
      const files = await readdir(path.dirname(configPath));

      expect(files.some((file) => file.endsWith('.tmp'))).toBe(false);
    } finally {
      await cleanup();
    }
  });

  it('rejects an invalid enabled option', async () => {
    await setup();

    try {
      await expect(
        service.register(repository, { enabled: 'yes' })
      ).rejects.toThrow('enabled option must be a boolean');

      expect(runGit).not.toHaveBeenCalled();
    } finally {
      await cleanup();
    }
  });
});
