import { describe, it, expect } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { scanDocumentation } from '../src/scanner/documentationScanner.js';

describe('scanDocumentation', () => {
  it('reports documentation links to missing files', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'docs-scan-'));

    try {
      await writeFile(
        path.join(dir, 'README.md'),
        '[Architecture](docs/architecture.md)'
      );

      const findings = await scanDocumentation(dir);

      expect(findings).toContainEqual(
        expect.objectContaining({ type: 'missing-file' })
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
