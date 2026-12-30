CREATE TABLE sales (
  -- Identificador interno: clave primaria y clave de idempotencia ante el sistema interno.
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Identificador del sistema externo: UNIQUE es la garantía real contra duplicados.
  external_id     TEXT NOT NULL UNIQUE,
  details         JSONB NOT NULL,
  status          TEXT NOT NULL DEFAULT 'PENDING'
                  CHECK (status IN ('PENDING', 'PROCESSING', 'REGISTERED', 'FAILED')),
  attempts        INTEGER NOT NULL DEFAULT 0,
  -- En PENDING: cuándo toca el próximo intento. En PROCESSING: cuándo vence la reserva del worker.
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error      TEXT,
  -- Identificador que devolvió el sistema interno al registrar la venta.
  registration_id TEXT,
  correlation_id  TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX sales_due_index ON sales (next_attempt_at) WHERE status IN ('PENDING', 'PROCESSING');
CREATE INDEX sales_failed_index ON sales (updated_at) WHERE status = 'FAILED';
