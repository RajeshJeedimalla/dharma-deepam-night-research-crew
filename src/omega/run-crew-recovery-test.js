
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import path from 'node:path';

const stateDirectory = path.resolve(
  '.omega',
  `integration-recovery-${randomUUID()}`
);

const crewScript = path.resolve('src/omega/run-crew.js');
const children = new Set();
const TIMEOUT_MS = 60000;

function startCrew(stage = '') {
  const child = spawn(process.execPath, [crewScript], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      OMEGA_STATE_DIR: stateDirectory,
      OMEGA_TEST_INTERRUPT_AFTER_RESEARCH:
        stage === 'research' ? '1' : '0',
      OMEGA_TEST_INTERRUPT_AFTER_REVIEW:
        stage === 'review' ? '1' : '0'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  children.add(child);
  child.once('exit', () => children.delete(child));

  return child;
}

function collectOutput(child, marker = null) {
  return new Promise((resolve, reject) => {
    let output = '';
    let stderr = '';
    let settled = false;

    const finish = (error, value) => {
      if (settled) return;

      settled = true;
      clearTimeout(timer);

      child.stdout.off('data', onStdout);
      child.stderr.off('data', onStderr);
      child.off('error', onError);
      child.off('exit', onExit);

      if (error) reject(error);
      else resolve(value);
    };

    const onStdout = chunk => {
      const value = chunk.toString();

      output += value;
      process.stdout.write(value);

      if (marker && output.includes(marker)) {
        finish(null, output);
      }
    };

    const onStderr = chunk => {
      const value = chunk.toString();

      stderr += value;
      process.stderr.write(value);
    };

    const onError = error => finish(error);

    const onExit = code => {
      if (marker && output.includes(marker)) return;

      if (code === 0 && !marker) {
        finish(null, output);
      } else {
        finish(new Error(
          `Crew exited unexpectedly. Code: ${code}\n${stderr}`
        ));
      }
    };

    const timer = setTimeout(() => {
      const error = new Error(
        `Timed out after ${TIMEOUT_MS / 1000} seconds.\n${stderr}`
      );

      // Stop the worker immediately; the outer cleanup also
      // waits for its exit before the test finishes.
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
      }

      finish(error);
    }, TIMEOUT_MS);

    child.stdout.on('data', onStdout);
    child.stderr.on('data', onStderr);
    child.once('error', onError);
    child.once('exit', onExit);
  });
}

async function terminateCrew(child) {
  if (child.exitCode !== null || child.signalCode !== null) {
    children.delete(child);
    return;
  }

  // Register the listener before sending the termination signal.
  const exited = once(child, 'exit');

  child.kill('SIGKILL');

  await exited;
  children.delete(child);
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function extractRunId(output) {
  return output.match(/Run ID: ([a-f0-9-]+)/)?.[1];
}

async function main() {
  console.log('\n=== CREW RECOVERY INTEGRATION TEST ===');
  console.log('Isolated state directory:', stateDirectory);

  // Phase 1: Interrupt after research.
  console.log('\n--- Phase 1: Research checkpoint ---');

  const firstCrew = startCrew('research');

  const firstOutput = await collectOutput(
    firstCrew,
    'READY_FOR_INTERRUPTION'
  );

  const originalRunId = extractRunId(firstOutput);

  assert(originalRunId, 'First run ID was not found.');

  await terminateCrew(firstCrew);

  console.log('Research checkpoint saved; process terminated.');

  // Phase 2: Recover research, complete review, then interrupt.
  console.log('\n--- Phase 2: Review checkpoint ---');

  const secondCrew = startCrew('review');

  const secondOutput = await collectOutput(
    secondCrew,
    'READY_FOR_INTERRUPTION'
  );

  assert(
    extractRunId(secondOutput) === originalRunId,
    'Run ID changed during research recovery.'
  );

  assert(
    secondOutput.includes('Recovered research findings:'),
    'Research checkpoint was not recovered.'
  );

  assert(
    !secondOutput.includes('Documentation scan started'),
    'Research unexpectedly ran again.'
  );

  assert(
    secondOutput.includes('Independent review completed'),
    'Reviewer did not complete.'
  );

  await terminateCrew(secondCrew);

  console.log('Review checkpoint saved; process terminated.');

  // Phase 3: Recover both checkpoints and finish.
  console.log('\n--- Phase 3: Final recovery ---');

  const thirdCrew = startCrew();

  const thirdOutput = await collectOutput(thirdCrew);

  assert(
    extractRunId(thirdOutput) === originalRunId,
    'Run ID changed during final recovery.'
  );

  assert(
    thirdOutput.includes('Recovered research findings:'),
    'Research checkpoint was not recovered.'
  );

  assert(
    thirdOutput.includes('Recovered verified findings:'),
    'Review checkpoint was not recovered.'
  );

  assert(
    !thirdOutput.includes('Documentation scan started'),
    'Research ran again unexpectedly.'
  );

  assert(
    !thirdOutput.includes('Independent review started'),
    'Reviewer ran again unexpectedly.'
  );

  assert(
    thirdOutput.includes('Submitted findings:') &&
    thirdOutput.includes('Verified findings:'),
    'Final results are missing.'
  );

  console.log('\n=== ALL RECOVERY TESTS PASSED ===');
  console.log('Run ID preserved:', originalRunId);
  console.log('Research recovery: PASSED');
  console.log('Review recovery: PASSED');
  console.log('Duplicate execution prevention: PASSED');
}

try {
  await main();
} catch (error) {
  console.error('\n=== RECOVERY TEST FAILED ===');
  console.error(error);
  process.exitCode = 1;
} finally {
  await Promise.all(
    [...children].map(child => terminateCrew(child))
  );
}
