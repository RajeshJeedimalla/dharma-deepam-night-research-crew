import { bootHarness } from './harness.js';

const harness = await bootHarness();

console.log('Omega started successfully');
console.log('Durable:', harness.durable);
console.log('Harness:', harness.name);

await harness.stop();
console.log('Omega stopped successfully');
