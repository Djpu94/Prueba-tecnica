function readPositiveInteger(name: string, defaultValue: number): number {
  const value = Number(process.env[name] ?? defaultValue);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} debe ser un entero positivo`);
  return value;
}

export const config = {
  port: readPositiveInteger('PORT', 3000),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://sales:sales@localhost:5433/sales',
  internalSystemUrl: process.env.INTERNAL_SYSTEM_URL ?? 'http://localhost:4000',
  internalSystemTimeoutMs: readPositiveInteger('INTERNAL_SYSTEM_TIMEOUT_MS', 3_000),
  maxAttempts: readPositiveInteger('MAX_ATTEMPTS', 10),
  retryBaseDelayMs: readPositiveInteger('RETRY_BASE_DELAY_MS', 2_000),
  retryMaxDelayMs: readPositiveInteger('RETRY_MAX_DELAY_MS', 300_000),
  workerPollIntervalMs: readPositiveInteger('WORKER_POLL_INTERVAL_MS', 1_000),
  workerBatchSize: readPositiveInteger('WORKER_BATCH_SIZE', 10),
};
