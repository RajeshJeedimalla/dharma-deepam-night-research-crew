
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execute = promisify(execFile);

export class RepositoryRegistration {
  constructor(options = {}) {
    this.cwd = path.resolve(options.cwd ?? process.cwd());

    this.repositoriesDirectory = path.resolve(
      this.cwd,
      options.repositoriesDirectory ?? 'repositories'
    );

    this.configPath = path.resolve(
      this.cwd,
      options.configPath ?? '.github/config/repositories.json'
    );

    this.runGit = options.runGit ?? execute;
  }

  validateRepository(repository) {
    if (!repository || typeof repository !== 'object') {
      throw new Error('A valid GitHub repository is required.');
    }

    const { fullName, cloneUrl } = repository;

    if (
      typeof fullName !== 'string' ||
      !/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(fullName)
    ) {
      throw new Error('Invalid GitHub repository identity.');
    }

    if (typeof cloneUrl !== 'string') {
      throw new Error('A valid GitHub clone URL is required.');
    }

    let url;

    try {
      url = new URL(cloneUrl);
    } catch {
      throw new Error('A valid GitHub clone URL is required.');
    }

    const [owner, name] = fullName.split('/');
    const urlPath = url.pathname
      .replace(/\.git$/, '')
      .split('/')
      .filter(Boolean);

    if (
      url.protocol !== 'https:' ||
      url.hostname !== 'github.com' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      urlPath.length !== 2 ||
      urlPath[0].toLowerCase() !== owner.toLowerCase() ||
      urlPath[1].toLowerCase() !== name.toLowerCase()
    ) {
      throw new Error(
        'Clone URL does not match the GitHub repository.'
      );
    }

    return { owner, name, cloneUrl };
  }

  async acquireLock() {
    await fs.mkdir(path.dirname(this.configPath), {
      recursive: true
    });

    const lockPath = `${this.configPath}.lock`;

    try {
      const handle = await fs.open(lockPath, 'wx');

      await handle.writeFile(
        JSON.stringify({
          pid: process.pid,
          createdAt: new Date().toISOString()
        })
      );

      return async () => {
        await handle.close();
        await fs.rm(lockPath, { force: true });
      };
    } catch (error) {
      if (error.code === 'EEXIST') {
        throw new Error(
          'Another repository registration is already in progress.'
        );
      }

      throw error;
    }
  }

  async register(repository, options = {}) {
    const { owner, name, cloneUrl } =
      this.validateRepository(repository);

    if (
      options.enabled !== undefined &&
      typeof options.enabled !== 'boolean'
    ) {
      throw new Error('Repository enabled option must be a boolean.');
    }

    const id = `${owner}-${name}`.replace(/\./g, '-');

    const destination = path.join(
      this.repositoriesDirectory,
      id
    );

    const releaseLock = await this.acquireLock();

    let cloneAttempted = false;
    let registrationCompleted = false;

    try {
      const config = await this.readConfig();

      if (config.some((entry) => entry.id === id)) {
        throw new Error(`Repository is already registered: ${id}`);
      }

      await fs.mkdir(this.repositoriesDirectory, {
        recursive: true
      });

      if (await this.pathExists(destination)) {
        throw new Error(
          `Repository directory already exists: ${id}`
        );
      }

      cloneAttempted = true;

      await this.runGit(
        'git',
        ['clone', '--depth', '1', '--', cloneUrl, destination],
        {
          cwd: this.cwd,
          timeout: 10 * 60 * 1000
        }
      );

      const registration = {
        id,
        path: path.relative(this.cwd, destination),
        enabled: options.enabled ?? false
      };

      config.push(registration);

      await this.writeConfig(config);

      registrationCompleted = true;

      return registration;
    } catch (error) {
      if (cloneAttempted && !registrationCompleted) {
        await fs.rm(destination, {
          recursive: true,
          force: true
        }).catch(() => {});
      }

      throw new Error(
        `Repository registration failed: ${error.message}`
      );
    } finally {
      await releaseLock();
    }
  }

  async readConfig() {
    let content;

    try {
      content = await fs.readFile(this.configPath, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') {
        return [];
      }

      throw error;
    }

    let config;

    try {
      config = JSON.parse(content);
    } catch {
      throw new Error('Repository configuration contains invalid JSON.');
    }

    if (!Array.isArray(config)) {
      throw new Error('Repository configuration must be an array.');
    }

    return config;
  }

  async writeConfig(config) {
    const temporaryPath =
      `${this.configPath}.${process.pid}.${randomUUID()}.tmp`;

    let handle;

    try {
      handle = await fs.open(temporaryPath, 'wx');

      await handle.writeFile(
        `${JSON.stringify(config, null, 2)}\n`,
        'utf8'
      );

      await handle.sync();
      await handle.close();
      handle = undefined;

      await fs.rename(temporaryPath, this.configPath);
    } catch (error) {
      if (handle) {
        await handle.close().catch(() => {});
      }

      await fs.rm(temporaryPath, { force: true }).catch(() => {});

      throw error;
    }
  }

  async pathExists(target) {
    try {
      await fs.access(target);
      return true;
    } catch (error) {
      if (error.code === 'ENOENT') {
        return false;
      }

      throw error;
    }
  }
}
