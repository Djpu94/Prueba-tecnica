import { createFakeInternalSystem, type Outcome } from './fake-internal-system.js';

const port = Number(process.env.FAKE_PORT ?? 4000);
const failureRate = Number(process.env.FAKE_FAILURE_RATE ?? 0.3);
const slowRate = Number(process.env.FAKE_SLOW_RATE ?? 0.2);

function chooseRandomOutcome(): Outcome {
  const random = Math.random();
  if (random < failureRate) return 'failure';
  return random < failureRate + slowRate ? 'slow' : 'success';
}

const { server } = createFakeInternalSystem(chooseRandomOutcome, 5_000);
server.listen(port, () => console.log(`Sistema interno falso en http://localhost:${port}`));
