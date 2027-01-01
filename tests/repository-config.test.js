import { describe, expect, it } from 'vitest';
import path from 'node:path';

import { validateRepositoryConfig } from '../src/repositories/repository-config.js';

describe('validateRepositoryConfig', () => {
  it('resolves repository paths relative to the configuration directory', () => {
    const result = validateRepositoryConfig(
      [{ id: 'project-a', path: './project-a' }],
      '/workspace'
    );

    expect(result).toEqual([
      {
        id: 'project-a',
        path: path.resolve('/workspace', './project-a'),
        enabled: true
      }
    ]);
  });

  it('rejects duplicate repository IDs', () => {
    expect(() => validateRepositoryConfig([
      { id: 'project-a', path: './a' },
      { id: 'project-a', path: './b' }
    ])).toThrow('Duplicate repository ID');
  });

  it('rejects invalid repository IDs', () => {
    expect(() => validateRepositoryConfig([
      { id: 'project/a', path: './a' }
    ])).toThrow('invalid ID');
  });

  it('rejects missing repository paths', () => {
    expect(() => validateRepositoryConfig([
      { id: 'project-a', path: ' ' }
    ])).toThrow('valid path');
  });

  it('rejects an empty configuration', () => {
    expect(() => validateRepositoryConfig([]))
      .toThrow('At least one repository');
  });

  it('rejects non-array configuration', () => {
    expect(() => validateRepositoryConfig({}))
      .toThrow('must be an array');
  });
});