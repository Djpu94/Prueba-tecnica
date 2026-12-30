import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { json } from 'node:stream/consumers';
import { setTimeout as sleep } from 'node:timers/promises';

export type Outcome = 'success' | 'failure' | 'slow' | 'rejection';

/** Simula la API interna. Repetir una Idempotency-Key devuelve el registro original, sin crear otro. */
export function createFakeInternalSystem(chooseOutcome: () => Outcome, slowResponseMs: number) {
  const registrationIds = new Map<string, string>();
  const requests: { idempotencyKey: string; correlationId: string; body: unknown }[] = [];

  const server = createServer(async (request, response) => {
    const respond = (status: number, body: object) =>
      response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    const idempotencyKey = String(request.headers['idempotency-key']);
    const body = await json(request);
    requests.push({ idempotencyKey, correlationId: String(request.headers['x-correlation-id']), body });

    const outcome = chooseOutcome();
    if (outcome === 'failure') return respond(503, { message: 'Sistema interno no disponible' });
    if (outcome === 'rejection') return respond(422, { message: 'Campaña inexistente' });

    const registrationId = registrationIds.get(idempotencyKey) ?? randomUUID();
    registrationIds.set(idempotencyKey, registrationId);
    // El caso difícil: la venta ya quedó registrada, pero la respuesta llega después del timeout.
    if (outcome === 'slow') await sleep(slowResponseMs);
    respond(201, { registrationId });
  });

  return { server, registrationIds, requests };
}
