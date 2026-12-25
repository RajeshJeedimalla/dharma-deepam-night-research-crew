import { access, readFile } from 'node:fs/promises';
import path from 'node:path';

export function defineReviewerAgent(harness, repositoryRoot, findings, runId) {
  const root = path.resolve(repositoryRoot);

  function isInsideRepository(filePath) {
    const relative = path.relative(root, filePath);

    return relative !== '' &&
      !relative.startsWith(`..${path.sep}`) &&
      relative !== '..' &&
      !path.isAbsolute(relative);
  }

  return harness.defineAgentProcess({
    name: 'documentation-reviewer-agent',
    duty: 'independently verify reported broken documentation links',
    scopes: ['documentation:read', 'findings:review'],
    budget: {
      maxCostUsd: 0.02,
      maxTokens: 1000
    },

    main: async (ctx) => {
      ctx.log('Independent review started', {
        submittedFindings: findings.length
      });

      const verified = [];

      for (const finding of findings) {
        if (finding.type !== 'missing-file') continue;

        const sourcePath = path.resolve(root, finding.source);
        const targetPath = path.resolve(
          path.dirname(sourcePath),
          finding.target
        );

        if (
          !isInsideRepository(sourcePath) ||
          !isInsideRepository(targetPath)
        ) {
          continue;
        }

        try {
          const content = await readFile(sourcePath, 'utf8');

          if (!content.includes(finding.target)) continue;

          try {
            await access(targetPath);
          } catch {
            verified.push(finding);
          }
        } catch {
          // Ignore findings whose source file cannot be verified.
        }
      }

      ctx.memory.append({
        text: `Independent review completed. Verified ${verified.length} finding(s).`,
      data: { verified, runId }
      }, {
        kind: 'observe',
        tags: ['documentation-review', 'verified-findings']
      });

      const artifact = await ctx.artifacts.put(
        JSON.stringify(verified, null, 2),
        {
          kind: 'json',
          label: 'verified-documentation-findings'
        }
      );

      ctx.log('Independent review completed', {
        verified: verified.length
      });

      return {
        submittedCount: findings.length,
        verifiedCount: verified.length,
        artifact
      };
    }
  });
}
