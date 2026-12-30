import { setTimeout as sleep } from 'node:timers/promises';
import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { config } from '../config.js';
import { InternalSystemClient, SaleRejectedError } from '../internal-system/internal-system.client.js';
import type { Sale } from './sale.js';
import { SalesRepository } from './sales.repository.js';

// La reserva debe durar más que la llamada HTTP para que otra instancia no tome una venta aún en curso.
const LEASE_MS = config.internalSystemTimeoutMs + 10_000;

/** Espera exponencial con variación aleatoria, para no golpear a la vez a un sistema que se recupera. */
function calculateRetryDelayMs(attempts: number): number {
  const exponentialDelayMs = Math.min(config.retryBaseDelayMs * 2 ** (attempts - 1), config.retryMaxDelayMs);
  return exponentialDelayMs * (0.5 + Math.random() / 2);
}

/** `fetch` resume los fallos de red como "fetch failed"; el motivo útil (p. ej. ECONNREFUSED) está en `cause`. */
function describeError(error: unknown): string {
  const { cause } = error as { cause?: { code?: string } };
  return cause?.code ? `${error} (${cause.code})` : String(error);
}

@Injectable()
export class SaleRegistrationWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(SaleRegistrationWorker.name);
  private readonly shutdown = new AbortController();
  private running = Promise.resolve();

  constructor(
    private readonly repository: SalesRepository,
    private readonly internalSystem: InternalSystemClient,
  ) {}

  onApplicationBootstrap() {
    this.running = this.run();
  }

  /** Termina las ventas en curso antes de que se cierren las conexiones. */
  async onModuleDestroy() {
    this.shutdown.abort();
    await this.running;
  }

  private async run(): Promise<void> {
    const { signal } = this.shutdown;
    while (!signal.aborted) {
      const processedCount = await this.processDueSales();
      // La espera solo falla cuando el apagado la cancela, y el bucle ya comprueba esa señal.
      if (processedCount === 0) await sleep(config.workerPollIntervalMs, undefined, { signal }).catch(() => undefined);
    }
  }

  private async processDueSales(): Promise<number> {
    try {
      const sales = await this.repository.claimDueSales(config.workerBatchSize, LEASE_MS);
      await Promise.all(sales.map((sale) => this.register(sale)));
      return sales.length;
    } catch (error) {
      // Sin base de datos no hay nada que guardar: al vencer la reserva, la venta se retoma sola.
      this.logger.error({ event: 'worker_iteration_failed', reason: String(error) });
      return 0;
    }
  }

  private async register(sale: Sale): Promise<void> {
    const { externalId, correlationId, attempts } = sale;
    let registrationId: string;
    try {
      registrationId = await this.internalSystem.register(sale);
    } catch (error) {
      const reason = describeError(error);
      const canRetry = !(error instanceof SaleRejectedError) && attempts < config.maxAttempts;
      await this.repository.markFailedAttempt(sale, reason, canRetry ? calculateRetryDelayMs(attempts) : null);
      if (canRetry) this.logger.warn({ event: 'sale_retry_scheduled', externalId, correlationId, attempts, reason });
      else this.logger.error({ event: 'sale_failed', externalId, correlationId, attempts, reason });
      return;
    }
    await this.repository.markRegistered(sale, registrationId);
    this.logger.log({ event: 'sale_registered', externalId, correlationId, attempts, registrationId });
  }
}
