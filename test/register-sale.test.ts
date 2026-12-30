import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { buildSale, MAX_ATTEMPTS, startTestEnvironment } from './test-environment.js';

let environment: Awaited<ReturnType<typeof startTestEnvironment>>;
before(async () => { environment = await startTestEnvironment('test_register_sale', 3); });
after(() => environment?.stop());

test('envía la venta al sistema interno y guarda el identificador de registro', async () => {
  environment.setOutcomes('success');
  await environment.postSale(buildSale('registered-sale'));
  await environment.waitForStatus('registered-sale', 'REGISTERED');

  const row = await environment.findRow('registered-sale');
  assert.equal(row.registration_id, environment.internalSystem.registrationIds.get(row.id));
  const call = environment.internalSystem.requests.find(({ idempotencyKey }) => idempotencyKey === row.id);
  assert.deepEqual(call?.body, buildSale('registered-sale'));
});

test('acepta la venta con el sistema interno caído y la registra cuando se recupera', async () => {
  environment.setOutcomes('failure', 'failure', 'success');
  assert.equal((await environment.postSale(buildSale('recovered-sale'))).status, 202);
  await environment.waitForStatus('recovered-sale', 'REGISTERED');

  const row = await environment.findRow('recovered-sale');
  assert.equal(row.attempts, 3);
  assert.equal(row.last_error, null);
});

test('si la respuesta llega tras el timeout, reintenta con la misma clave y no duplica el registro', async () => {
  environment.setOutcomes('slow', 'success');
  await environment.postSale(buildSale('slow-sale'));
  await environment.waitForStatus('slow-sale', 'REGISTERED');

  const row = await environment.findRow('slow-sale');
  assert.equal(row.attempts, 2);
  assert.equal(row.registration_id, environment.internalSystem.registrationIds.get(row.id));
});

test('al agotar los intentos la venta queda FAILED y aparece en la lista de revisión', async () => {
  environment.setOutcomes('failure');
  await environment.postSale(buildSale('exhausted-sale'));
  await environment.waitForStatus('exhausted-sale', 'FAILED');

  const { body } = await environment.getJson('/sales?status=FAILED');
  const sale = body.find(({ externalId }: { externalId: string }) => externalId === 'exhausted-sale');
  assert.equal(sale.attempts, MAX_ATTEMPTS);
  assert.match(sale.lastError, /503/);
  assert.equal((await environment.getJson('/sales?status=OTHER')).status, 400);
});

test('un rechazo definitivo del sistema interno no se reintenta', async () => {
  environment.setOutcomes('rejection');
  await environment.postSale(buildSale('rejected-sale'));
  await environment.waitForStatus('rejected-sale', 'FAILED');

  const row = await environment.findRow('rejected-sale');
  assert.equal(row.attempts, 1);
  assert.match(row.last_error, /Campaña inexistente/);
});

test('retoma una venta cuya instancia murió mientras la procesaba', async () => {
  environment.setOutcomes('success');
  await environment.pool.query(
    `INSERT INTO sales (external_id, details, correlation_id, status, attempts, next_attempt_at)
     VALUES ('abandoned-sale', $1, 'trace', 'PROCESSING', 1, now() - interval '1 second')`,
    [buildSale('abandoned-sale')],
  );
  await environment.waitForStatus('abandoned-sale', 'REGISTERED');
  assert.equal((await environment.findRow('abandoned-sale')).attempts, 2);
});

test('3 instancias se reparten 60 ventas y envían cada una exactamente una vez', async () => {
  environment.setOutcomes('success');
  const externalIds = Array.from({ length: 60 }, (_, index) => `shared-sale-${index}`);
  await Promise.all(externalIds.map((externalId, index) => environment.postSale(buildSale(externalId), index % 3)));
  await Promise.all(externalIds.map((externalId) => environment.waitForStatus(externalId, 'REGISTERED')));

  const calls = environment.internalSystem.requests
    .map(({ body }) => (body as { externalId: string }).externalId)
    .filter((externalId) => externalId.startsWith('shared-sale-'));
  assert.deepEqual(calls.sort(), externalIds.sort());
});

test('si el sistema interno no acepta conexiones, la venta guarda la causa concreta', async () => {
  environment.internalSystem.server.closeAllConnections();
  environment.internalSystem.server.close();
  assert.equal((await environment.postSale(buildSale('unreachable-sale'))).status, 202);
  await environment.waitForStatus('unreachable-sale', 'FAILED');
  assert.match((await environment.findRow('unreachable-sale')).last_error, /ECONNREFUSED/);
});
