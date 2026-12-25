import { scanDocumentation } from '../scanner/documentationScanner.js';

export function defineDocumentationAgent(harness, repositoryRoot, runId) {
  return harness.defineAgentProcess({
    name: 'documentation-research-agent',
    duty: 'find broken local documentation links',
    scopes: ['documentation:read', 'findings:write'],
    budget: {
      maxCostUsd: 0.02,
      maxTokens: 1000
    },
    main: async (ctx) => {
      ctx.log('Documentation scan started');

      const findings = await scanDocumentation(repositoryRoot);

      ctx.memory.append({
        text: `Scan completed. Found ${findings.length} issue(s).`,
        data: { findings, runId }
      }, {
        kind: 'observe',
        tags: ['documentation-scan', 'checkpoint']
      });

      const artifact = await ctx.artifacts.put(
        JSON.stringify(findings, null, 2),
        { kind: 'json', label: 'documentation-findings' }
      );

      ctx.log('Documentation scan completed', {
        findings: findings.length
      });

      return { findingsCount: findings.length, artifact };
    }
  });
}
