import 'reflect-metadata';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Pool } from 'pg';
import { createFakeInternalSystem, type Outcome } from '../fake-internal-system/fake-internal-system.js';

const DATABASE_URL = process.env.DATABASE_URL ?? 'postgres://sales:sales@localhost:5433/sales';
const TIMEOUT_MS = 1_000;

export const MAX_ATTEMPTS = 3;

export const buildSale = (externalId: string) => ({
  externalId,
  sellerId: 'seller-1',
  campaignId: 'campaign-1',
  amount: 1500.5,
  currency: 'USD',
  soldAt: '2026-12-30T10:00:00Z',
});

/** Levanta varias instancias de la API contra un PostgreSQL real, en un esquema propio del archivo de pruebas. */
export async function startTestEnvironment(schema: string, instanceCount: number) {
  const pool = new Pool({ connectionString: DATABASE_URL, options: `-c search_path=${schema}` });
  await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE; CREATE SCHEMA ${schema}`);
  await pool.query(await readFile('database/schema.sql', 'utf8'));

  let chooseOutcome: () => Outcome = () => 'success';
  const internalSystem = createFakeInternalSystem(() => chooseOutcome(), TIMEOUT_MS * 1.5);
  await new Promise<void>((resolve) => internalSystem.server.listen(0, resolve));

  Object.assign(process.env, {
    DATABASE_URL: `${DATABASE_URL}?options=${encodeURIComponent(`-c search_path=${schema}`)}`,
    INTERNAL_SYSTEM_URL: `http://localhost:${(internalSystem.server.address() as AddressInfo).port}`,
    INTERNAL_SYSTEM_TIMEOUT_MS: TIMEOUT_MS,
    MAX_ATTEMPTS,
    RETRY_BASE_DELAY_MS: 20,
    WORKER_POLL_INTERVAL_MS: 50,
  });
  // Import dinámico: la configuración se lee al cargar el módulo y depende de las variables anteriores.
  const { AppModule } = await import('../src/app.module.js');
  const { setupSwagger } = await import('../src/swagger.js');
  const startInstance = async (): Promise<INestApplication> => {
    const app = await NestFactory.create(AppModule, { logger: false });
    setupSwagger(app);
    return app.listen(0).then(() => app);
  };
  const apps = await Promise.all(Array.from({ length: instanceCount }, startInstance));
  const urls = await Promise.all(apps.map((app) => app.getUrl().then((url) => url.replace('[::1]', 'localhost'))));

  const getJson = async (path: string) => {
    const response = await fetch(`${urls[0]}${path}`);
    return { status: response.status, body: await response.json() };
  };

  return {
    pool,
    internalSystem,
    getJson,
    /** Cada llamada consume un resultado; el último se repite indefinidamente. */
    setOutcomes(...outcomes: Outcome[]) {
      chooseOutcome = () => (outcomes.length > 1 ? outcomes.shift()! : outcomes[0]);
    },
    async postSale(sale: object, instance = 0, headers: Record<string, string> = {}) {
      const response = await fetch(`${urls[instance]}/sales`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(sale),
      });
      return { status: response.status, headers: response.headers, body: await response.json() };
    },
    async waitForStatus(externalId: string, expectedStatus: string) {
      const deadline = Date.now() + 10_000;
      while (Date.now() < deadline) {
        const { status, body } = await getJson(`/sales/${externalId}`);
        if (status !== 200) break;
        if (body.status === expectedStatus) return;
        await sleep(25);
      }
      throw new Error(`La venta ${externalId} no llegó al estado ${expectedStatus}`);
    },
    async findRow(externalId: string) {
      const { rows } = await pool.query('SELECT * FROM sales WHERE external_id = $1', [externalId]);
      return rows[0];
    },
    async stop() {
      await Promise.all(apps.map((app) => app.close()));
      internalSystem.server.closeAllConnections();
      internalSystem.server.close();
      await pool.query(`DROP SCHEMA ${schema} CASCADE`);
      await pool.end();
    },
  };
}
