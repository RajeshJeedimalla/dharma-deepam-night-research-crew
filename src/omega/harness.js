import { defineHarness } from '@future-agi/omega-sdk';
import path from 'node:path';

const defaultStateDirectory = path.resolve(
  '.omega/dharma-deepam-state'
);

export async function bootHarness(
  stateDirectory = defaultStateDirectory
) {
  return defineHarness({
    name: 'dharma-deepam-night-research-crew',
    rootDir: stateDirectory,
    sandbox: 'local',
    budgetDefaults: {
      maxCostUsd: 0.10,
      maxTokens: 5000,
      killOnExceeded: true
    }
  }).start();
}