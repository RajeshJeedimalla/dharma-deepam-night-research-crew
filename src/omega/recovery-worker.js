import { bootHarness } from './harness.js';

const stateDirectory = process.argv[2];

if (!stateDirectory) {
  throw new Error('State directory argument is required');
}

const harness = await bootHarness(stateDirectory);

const agent = harness.defineAgentProcess({
  name: 'recovery-test-agent',
  duty: 'save a checkpoint before simulated interruption',

  main: async (ctx) => {
    ctx.memory.append(
      {
        text: 'Checkpoint saved before interruption',
        data: { stage: 'checkpoint-saved' }
      },
      { tags: ['recovery-test', 'checkpoint'] }
    );

    console.log(JSON.stringify({
      processId: ctx.processId,
      checkpointSaved: true
    }));

    await new Promise(() => {});
  }
});

await agent.start();
