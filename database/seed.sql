-- 50 ventas de prueba en todos los estados. Es repetible: no modifica ni duplica ventas existentes.
WITH samples AS (
  SELECT
    number,
    'seed-sale-' || lpad(number::text, 3, '0') AS external_id,
    CASE WHEN number <= 30 THEN 'REGISTERED' WHEN number <= 40 THEN 'FAILED'
         WHEN number <= 47 THEN 'PENDING' ELSE 'PROCESSING' END AS status,
    -- Los fallos alternan entre rechazo definitivo (1 intento) e intentos agotados (10).
    number % 2 = 0 AS is_rejection,
    date_trunc('second', now()) - (51 - number) * interval '3 hours' AS sold_at
  FROM generate_series(1, 50) AS number
)
INSERT INTO sales (external_id, details, status, attempts, next_attempt_at, last_error, registration_id,
                   correlation_id, created_at, updated_at)
SELECT
  external_id,
  jsonb_build_object(
    'externalId', external_id,
    'sellerId', 'seller-' || (number % 8 + 1),
    'campaignId', 'campaign-' || (number % 5 + 1),
    'amount', 100 + number * 37.25,
    'currency', (ARRAY['USD', 'EUR', 'COP', 'MXN'])[number % 4 + 1],
    'soldAt', to_char(sold_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
  ),
  status,
  CASE status WHEN 'REGISTERED' THEN number % 3 + 1 WHEN 'PENDING' THEN 0 WHEN 'PROCESSING' THEN 1
              ELSE CASE WHEN is_rejection THEN 1 ELSE 10 END END,
  now(),
  CASE WHEN status <> 'FAILED' THEN NULL
       WHEN is_rejection THEN 'Error: HTTP 422: {"message":"Campaña inexistente"}'
       ELSE 'Error: HTTP 503: {"message":"Sistema interno no disponible"}' END,
  CASE WHEN status = 'REGISTERED' THEN gen_random_uuid()::text END,
  'seed-' || number,
  sold_at + interval '5 seconds',
  sold_at + interval '1 minute'
FROM samples
ON CONFLICT (external_id) DO NOTHING;
