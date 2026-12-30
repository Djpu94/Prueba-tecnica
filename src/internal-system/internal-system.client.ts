import { Injectable } from '@nestjs/common';
import { CORRELATION_ID_HEADER } from '../common/correlation-id.middleware.js';
import { config } from '../config.js';
import type { Sale } from '../sales/sale.js';

const REJECTION_STATUSES = [400, 422];
const MAX_ERROR_LENGTH = 200;

/** El sistema interno entendió la venta y no la acepta: repetir la llamada no cambiaría el resultado. */
export class SaleRejectedError extends Error {}

@Injectable()
export class InternalSystemClient {
  /** Registra la venta y devuelve el identificador que le asignó el sistema interno. */
  async register({ id, details, correlationId }: Sale): Promise<string> {
    const response = await fetch(`${config.internalSystemUrl}/registrations`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        // Igual en todos los reintentos: un timeout no indica si la llamada anterior llegó a registrarse.
        'idempotency-key': id,
        [CORRELATION_ID_HEADER]: correlationId,
      },
      body: JSON.stringify(details),
      signal: AbortSignal.timeout(config.internalSystemTimeoutMs),
    });

    if (!response.ok) {
      const reason = `HTTP ${response.status}: ${(await response.text()).slice(0, MAX_ERROR_LENGTH)}`;
      throw REJECTION_STATUSES.includes(response.status) ? new SaleRejectedError(reason) : new Error(reason);
    }
    const { registrationId } = (await response.json()) as { registrationId?: string };
    if (!registrationId) throw new Error('El sistema interno respondió sin registrationId');
    return registrationId;
  }
}
