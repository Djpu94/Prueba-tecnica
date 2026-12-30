import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { buildSale, startTestEnvironment } from './test-environment.js';

let environment: Awaited<ReturnType<typeof startTestEnvironment>>;
before(async () => { environment = await startTestEnvironment('test_receive_sale', 3); });
after(() => environment?.stop());

test('acepta una venta nueva con 202 y permite consultarla por su identificador externo', async () => {
  const { status, body } = await environment.postSale(buildSale('new-sale'));
  assert.equal(status, 202);
  assert.equal(body.externalId, 'new-sale');

  const found = await environment.getJson('/sales/new-sale');
  assert.equal(found.status, 200);
  assert.equal(found.body.externalId, 'new-sale');
  assert.equal('id' in found.body, false, 'el identificador interno no se expone');
});

test('30 llamadas simultáneas de la misma venta en 3 instancias generan un único registro', async () => {
  const responses = await Promise.all(
    Array.from({ length: 30 }, (_, index) => environment.postSale(buildSale('repeated-sale'), index % 3)),
  );
  const statuses = responses.map(({ status }) => status);
  assert.equal(statuses.filter((status) => status === 202).length, 1);
  assert.equal(statuses.filter((status) => status === 200).length, 29);

  await environment.waitForStatus('repeated-sale', 'REGISTERED');
  const { rows } = await environment.pool.query(`SELECT id FROM sales WHERE external_id = 'repeated-sale'`);
  assert.equal(rows.length, 1);
  const calls = environment.internalSystem.requests.filter(({ idempotencyKey }) => idempotencyKey === rows[0].id);
  assert.equal(calls.length, 1);
});

test('una venta repetida después de registrarse devuelve su estado y no se vuelve a enviar', async () => {
  await environment.postSale(buildSale('late-repeat'));
  await environment.waitForStatus('late-repeat', 'REGISTERED');

  const { status, body } = await environment.postSale(buildSale('late-repeat'));
  assert.equal(status, 200);
  assert.equal(body.status, 'REGISTERED');
  assert.equal((await environment.findRow('late-repeat')).attempts, 1);
});

test('el mismo identificador con contenido distinto se rechaza con 409 y conserva la venta original', async () => {
  await environment.postSale(buildSale('conflicting-sale'));
  const { status } = await environment.postSale({ ...buildSale('conflicting-sale'), amount: 1 });
  assert.equal(status, 409);
  assert.equal((await environment.findRow('conflicting-sale')).details.amount, 1500.5);
});

const invalidChanges: Record<string, object> = {
  'sin identificador': { externalId: undefined },
  'identificador con espacios': { externalId: 'with spaces' },
  'monto negativo': { amount: -5 },
  'monto con más de dos decimales': { amount: 1.234 },
  'monto como texto': { amount: '10' },
  'moneda inexistente': { currency: 'ZZZ' },
  'fecha inválida': { soldAt: '2026-02-31' },
  'campo desconocido': { discount: 5 },
};
for (const [description, change] of Object.entries(invalidChanges)) {
  test(`rechaza con 400 y no guarda una venta inválida: ${description}`, async () => {
    const { status, body } = await environment.postSale({ ...buildSale('invalid-sale'), ...change });
    assert.equal(status, 400);
    assert.ok(body.message[0].includes(Object.keys(change)[0]), 'el mensaje identifica el campo');
    assert.equal(await environment.findRow('invalid-sale'), undefined);
  });
}

test('consultar una venta inexistente devuelve 404', async () => {
  const { status, body } = await environment.getJson('/sales/unknown-sale');
  assert.equal(status, 404);
  assert.match(body.message, /No existe la venta unknown-sale/);
});

test('conserva un x-correlation-id válido hasta el sistema interno y reemplaza uno inseguro', async () => {
  const valid = await environment.postSale(buildSale('traced-sale'), 0, { 'x-correlation-id': 'trace-123' });
  assert.equal(valid.headers.get('x-correlation-id'), 'trace-123');
  await environment.waitForStatus('traced-sale', 'REGISTERED');
  assert.ok(environment.internalSystem.requests.some(({ correlationId }) => correlationId === 'trace-123'));

  const unsafe = await environment.postSale(buildSale('unsafe-trace'), 0, { 'x-correlation-id': 'a b"c' });
  assert.match(unsafe.headers.get('x-correlation-id')!, /^[0-9a-f-]{36}$/);
});
