import { Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import type { CreateSaleDto } from './create-sale.dto.js';
import type { Sale, SaleStatus } from './sale.js';

const LIST_LIMIT = 100;
const SALE_COLUMNS = `
  id, external_id AS "externalId", details, status, attempts, last_error AS "lastError",
  registration_id AS "registrationId", correlation_id AS "correlationId",
  created_at AS "createdAt", updated_at AS "updatedAt"`;

@Injectable()
export class SalesRepository {
  constructor(private readonly pool: Pool) {}

  /** Devuelve `undefined` si la venta ya existía: PostgreSQL decide, aunque lleguen copias simultáneas. */
  async insertIfAbsent(details: CreateSaleDto, correlationId: string): Promise<Sale | undefined> {
    const { rows } = await this.pool.query<Sale>(
      `INSERT INTO sales (external_id, details, correlation_id) VALUES ($1, $2, $3)
       ON CONFLICT (external_id) DO NOTHING
       RETURNING ${SALE_COLUMNS}`,
      [details.externalId, details, correlationId],
    );
    return rows[0];
  }

  async findByExternalId(externalId: string): Promise<Sale | undefined> {
    const { rows } = await this.pool.query<Sale>(
      `SELECT ${SALE_COLUMNS} FROM sales WHERE external_id = $1`,
      [externalId],
    );
    return rows[0];
  }

  async findByStatus(status: SaleStatus): Promise<Sale[]> {
    const { rows } = await this.pool.query<Sale>(
      `SELECT ${SALE_COLUMNS} FROM sales WHERE status = $1 ORDER BY updated_at DESC LIMIT ${LIST_LIMIT}`,
      [status],
    );
    return rows;
  }

  /**
   * Reserva ventas pendientes, o cuya reserva venció porque su instancia murió.
   * SKIP LOCKED evita que dos instancias tomen la misma venta sin hacerlas esperar.
   */
  async claimDueSales(batchSize: number, leaseMs: number): Promise<Sale[]> {
    const { rows } = await this.pool.query<Sale>(
      `WITH due_sales AS MATERIALIZED (
         SELECT id AS due_id FROM sales
         WHERE status IN ('PENDING', 'PROCESSING') AND next_attempt_at <= now()
         ORDER BY next_attempt_at LIMIT $1
         FOR UPDATE SKIP LOCKED
       )
       UPDATE sales
       SET status = 'PROCESSING', attempts = attempts + 1, updated_at = now(),
           next_attempt_at = now() + $2 * interval '1 millisecond'
       FROM due_sales WHERE id = due_id
       RETURNING ${SALE_COLUMNS}`,
      [batchSize, leaseMs],
    );
    return rows;
  }

  // Al cerrar un intento, comparar `attempts` impide que un worker con la reserva vencida pise a quien lo relevó.

  async markRegistered({ id, attempts }: Sale, registrationId: string): Promise<void> {
    await this.pool.query(
      `UPDATE sales SET status = 'REGISTERED', registration_id = $3, last_error = NULL, updated_at = now()
       WHERE id = $1 AND attempts = $2 AND status = 'PROCESSING'`,
      [id, attempts, registrationId],
    );
  }

  /** Programa otro intento o, si `retryDelayMs` es `null`, aparta la venta como FAILED. */
  async markFailedAttempt({ id, attempts }: Sale, reason: string, retryDelayMs: number | null): Promise<void> {
    await this.pool.query(
      `UPDATE sales
       SET status = CASE WHEN $4::float8 IS NULL THEN 'FAILED' ELSE 'PENDING' END, last_error = $3, updated_at = now(),
           next_attempt_at = now() + coalesce($4::float8, 0) * interval '1 millisecond'
       WHERE id = $1 AND attempts = $2 AND status = 'PROCESSING'`,
      [id, attempts, reason, retryDelayMs],
    );
  }
}
