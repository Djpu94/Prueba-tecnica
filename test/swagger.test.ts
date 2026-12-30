import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startTestEnvironment } from './test-environment.js';

let environment: Awaited<ReturnType<typeof startTestEnvironment>>;
let document: any;
before(async () => {
  environment = await startTestEnvironment('test_swagger', 1);
  document = (await environment.getJson('/docs-json')).body;
});
after(() => environment?.stop());

test('documenta cada endpoint con todas sus respuestas', () => {
  const responseCodes = (path: string, method: string) =>
    Object.keys(document.paths?.[path]?.[method]?.responses ?? {});
  assert.deepEqual(responseCodes('/sales', 'post'), ['200', '202', '400', '409', '500']);
  assert.deepEqual(responseCodes('/sales', 'get'), ['200', '400', '500']);
  assert.deepEqual(responseCodes('/sales/{externalId}', 'get'), ['200', '404', '500']);
});

test('el ejemplo documentado de una venta es aceptado por la API', async () => {
  const { properties, required } = document.components.schemas.CreateSaleDto;
  const example = Object.fromEntries(required.map((name: string) => [name, properties[name].example]));
  const { status, body } = await environment.postSale(example);
  assert.equal(status, 202);
  assert.deepEqual(Object.keys(body), Object.keys(document.components.schemas.PublicSaleDto.properties));
});

test('la lista de revisión devuelve exactamente los campos documentados', async () => {
  environment.setOutcomes('rejection');
  await environment.postSale({
    externalId: 'review-sale', sellerId: 's', campaignId: 'c', amount: 1, currency: 'USD', soldAt: '2026-12-30',
  });
  await environment.waitForStatus('review-sale', 'FAILED');
  const { body } = await environment.getJson('/sales?status=FAILED');
  assert.deepEqual(Object.keys(body[0]).sort(), Object.keys(document.components.schemas.Sale.properties).sort());
});
