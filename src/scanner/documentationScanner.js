import { readdir, readFile, access } from 'node:fs/promises';
import path from 'node:path';

async function findMarkdownFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;

    const fullPath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      files.push(...await findMarkdownFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      files.push(fullPath);
    }
  }

  return files;
}

export async function scanDocumentation(rootDirectory) {
  const files = await findMarkdownFiles(rootDirectory);
  const findings = [];
  const linkPattern = /\[[^\]]+\]\(([^)]+)\)/g;

  for (const file of files) {
    const content = await readFile(file, 'utf8');
    let match;

    while ((match = linkPattern.exec(content)) !== null) {
      const target = match[1].trim().split('#')[0];

      if (!target || /^[a-z]+:\/\//i.test(target) || target.startsWith('#')) {
        continue;
      }

      const targetPath = path.resolve(path.dirname(file), target);

      try {
        await access(targetPath);
      } catch {
        findings.push({
          type: 'missing-file',
          source: path.relative(rootDirectory, file),
          target
        });
      }
    }
  }

  return findings;
}
