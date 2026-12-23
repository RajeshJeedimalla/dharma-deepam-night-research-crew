import path from 'node:path';
import { scanDocumentation } from './scanner/documentationScanner.js';

const targetDirectory = path.resolve(process.argv[2] || '.');

console.log(`Scanning documentation in: ${targetDirectory}`);

try {
  const findings = await scanDocumentation(targetDirectory);

  if (findings.length === 0) {
    console.log('No broken local Markdown links found.');
  } else {
    console.log(`Found ${findings.length} documentation issue(s):`);

    for (const finding of findings) {
      console.log(
        `[${finding.type}] ${finding.source} -> ${finding.target}`
      );
    }

    process.exitCode = 1;
  }
} catch (error) {
  console.error('Documentation scan failed:', error.message);
  process.exitCode = 1;
}
