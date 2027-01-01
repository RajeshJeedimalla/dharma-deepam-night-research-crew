import { promisify } from 'node:util';
import { execFile } from 'node:child_process';

const execute = promisify(execFile);

export class RepositorySync {
  constructor(options = {}) {
    this.runGit = options.runGit ?? execute;
  }

  async sync(repository) {
    if (!repository?.path) {
      throw new Error('Repository path is required.');
    }

    const git = async (...args) =>
      this.runGit('git', args, {
        cwd: repository.path,
        timeout: 30000
      });

    const status = await git('status', '--porcelain');

    if (status.stdout.trim()) {
      return {
        success: false,
        reason: 'LOCAL_CHANGES',
        message: 'Repository has uncommitted changes. Synchronization skipped.'
      };
    }

    await git('fetch', '--prune', 'origin');

    const branchResult = await git(
      'branch',
      '--show-current'
    );

    const branch = branchResult.stdout.trim();

    if (!branch) {
      throw new Error('Unable to determine the current branch.');
    }

    const upstreamResult = await git(
      'rev-parse',
      '--abbrev-ref',
      '--symbolic-full-name',
      '@{u}'
    );

    const upstream = upstreamResult.stdout.trim();

    if (!upstream) {
      return {
        success: false,
        reason: 'NO_UPSTREAM',
        message: 'Current branch has no configured upstream.'
      };
    }

    await git('merge-base', '--is-ancestor', 'HEAD', upstream)
      .catch(async (error) => {
        if (error.code === 1) {
          throw new Error(
            'Repository has diverged or local commits need protection. Synchronization skipped.'
          );
        }

        throw error;
      });

    const behindResult = await git(
      'rev-list',
      '--count',
      `HEAD..${upstream}`
    );

    const behind = Number(behindResult.stdout.trim());

    if (!Number.isInteger(behind)) {
      throw new Error('Unable to determine synchronization status.');
    }

    if (behind > 0) {
      await git('merge', '--ff-only', upstream);
    }

    return {
      success: true,
      repository: repository.id,
      branch,
      upstream,
      updatedCommits: behind,
      message: behind > 0
        ? `Updated with ${behind} commits.`
        : 'Repository is already up to date.'
    };
  }
}