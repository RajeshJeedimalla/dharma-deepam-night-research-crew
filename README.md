# Dharma Deepam Night Research Crew

An autonomous documentation-maintenance crew built with Tirion and Omega.

## Features

- Scans Markdown documentation for broken local links.
- Uses a separate reviewer agent to verify findings.
- Uses Omega persistent memory and checkpoints.
- Demonstrates checkpoint-based recovery after simulated interruption.

## Requirements

- Node.js 24 or later
- npm and Git

## Installation

```bash
git clone https://github.com/RajeshJeedimalla/dharma-deepam-night-research-crew.git
cd dharma-deepam-night-research-crew
npm ci
```

## Run tests

```bash
npm test
```

## Run documentation scanner

```bash
npm run scan -- test-fixtures
```

## Run Omega crew

```bash
npm run omega
```

The research agent scans documentation and saves findings. The reviewer independently verifies them.

## Test checkpoint recovery

```bash
node src/omega/run-recovery-test.js
```

This test simulates worker interruption, restarts the Omega harness, retrieves the persisted checkpoint, and starts a replacement agent using the recovered checkpoint.

## Licence

MIT. See LICENSE.
