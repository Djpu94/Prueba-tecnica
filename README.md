# API de ventas de campañas

Recibe las ventas de campañas de un sistema externo, las guarda una sola vez en PostgreSQL y las registra en un sistema interno que puede fallar o tardar. Node.js, TypeScript y NestJS.

```
Sistema externo ──POST /sales──▶ API ──INSERT único──▶ PostgreSQL
       ◀────────202 Accepted─────┘                         ▲ │ reserva (SKIP LOCKED)
                                                           │ ▼
                       Sistema interno ◀──timeout, reintentos── Worker (en cada instancia)
```

## Instalar y ejecutar

Requisitos: Node.js 22 o superior y Docker. Los valores por defecto funcionan sin configurar nada; para cambiarlos, copia `.env.example` como `.env`.

```powershell
npm install
docker compose up -d --wait
npm run build
```

Después, en dos terminales:

```powershell
npm run start:fake-internal-system
```

```powershell
npm start
```

El sistema interno falso responde con error el 30 % de las veces y tarda más que el timeout el 20 %. Se ajusta con `FAKE_FAILURE_RATE` y `FAKE_SLOW_RATE`. El esquema de `database/schema.sql` se aplica solo al crear el volumen; para recrearlo (borra los datos): `docker compose down -v`.

### Datos de prueba (opcional)

```powershell
npm run db:seed
```

Carga 50 ventas (`seed-sale-001` a `seed-sale-050`): 30 `REGISTERED`, 10 `FAILED`, 7 `PENDING` y 3 `PROCESSING`. Se puede repetir sin duplicar ni modificar ventas. Con la API en marcha, el worker procesa enseguida las 10 pendientes o en proceso, así que conviene tener también el sistema interno falso. Para borrarlas: `DELETE FROM sales WHERE external_id LIKE 'seed-sale-%'`.

## Probar

```powershell
npm test
```

Necesita PostgreSQL levantado. Cada archivo de pruebas crea y borra su propio esquema, sin tocar los datos de desarrollo.

Prueba manual en PowerShell:

```powershell
$sale = @{ externalId='sale-1'; sellerId='seller-1'; campaignId='campaign-1'; amount=1500.5; currency='USD'; soldAt='2026-12-30T10:00:00Z' } | ConvertTo-Json
Invoke-RestMethod http://localhost:3000/sales -Method Post -ContentType 'application/json' -Body $sale
Invoke-RestMethod http://localhost:3000/sales/sale-1
```

## Endpoints

Documentación interactiva (Swagger UI) en `http://localhost:3000/docs` y documento OpenAPI en `http://localhost:3000/docs-json`.

| Endpoint | Respuestas |
|---|---|
| `POST /sales` | `202` nueva · `200` repetida, con su estado actual · `400` inválida · `409` mismo identificador con otro contenido |
| `GET /sales/:externalId` | `200` con el estado · `404` si no existe |
| `GET /sales?status=FAILED` | Uso interno: hasta 100 ventas con intentos, último error e identificadores |

## Respuestas a las preguntas del ejercicio

**¿Cómo se evitan los duplicados?** En ambos lados, pero la garantía está en la base de datos.
1. *Al recibir:* `UNIQUE (external_id)` con `INSERT ... ON CONFLICT DO NOTHING`. Consultar antes de insertar fallaría con dos llamadas simultáneas. El código solo interpreta el resultado.
2. *Al enviar:* cada intento usa el identificador interno como `Idempotency-Key`. Un timeout no dice si la venta llegó a registrarse, así que **esta parte depende de que el sistema interno respete la clave**. Sin ese soporte, habría que consultarle si la venta existe antes de reintentar.

**¿Qué se responde con el sistema interno caído?** `202 Accepted`, con proceso posterior. La venta ya está guardada y su registro es responsabilidad nuestra; devolver un error obligaría al sistema externo a gestionar un fallo ajeno. El costo es la consistencia eventual: `202` significa "recibida", no "registrada", y el resultado se consulta con `GET`. Si lo que falla es PostgreSQL se responde `500`, porque no se puede prometer nada; reintentar es seguro.

**¿Qué pasa con una venta inválida?** Se rechaza con `400` y el detalle por campo. No se guarda ni se reintenta, porque solo quien la envió puede corregirla. Si es válida para nosotros pero el sistema interno la rechaza (`400` o `422`), se aparta como `FAILED` sin reintentos.

**¿Se separan los identificadores?** Sí, son tres: `external_id` (del sistema externo), `id` (UUID propio, que no se expone en las respuestas al sistema externo) y `registration_id` (del sistema interno). Así, un cambio de formato ajeno no afecta a nuestras claves.

**¿Qué cambiaría con tres instancias?** Nada en el código: las pruebas ya usan tres. `UNIQUE` resuelve la recepción y `FOR UPDATE SKIP LOCKED` reparte el trabajo. Habría que vigilar el total de conexiones a PostgreSQL (10 por instancia) y el límite de carga del sistema interno, porque la concurrencia se multiplica por tres.

## Decisiones técnicas

- **Estados:** `PENDING → PROCESSING → REGISTERED`, o `FAILED` si se agotan los intentos o hay rechazo definitivo. Un fallo temporal vuelve a `PENDING`.
- **Timeout:** 3 s por llamada.
- **Reintentos:** 10 intentos con espera exponencial desde 2 s, tope de 5 min y variación aleatoria. Cubren una caída de unos 7 a 13 minutos, según la variación; una más larga deja ventas en `FAILED`. Se reintenta todo salvo `400` y `422`: un `401` o `404` suele ser un problema de configuración, no de la venta.
- **Caída de una instancia:** la reserva vence (timeout + 10 s) y otra instancia retoma la venta. Ninguna transacción queda abierta durante la llamada HTTP.
- **Cola en PostgreSQL y no en Redis o RabbitMQ:** la venta y su trabajo pendiente se guardan en una sola operación, sin otra pieza que operar. A cambio hay hasta 1 s de espera por el sondeo y menos capacidad que un broker.
- **SQL directo con `pg`, sin ORM:** las garantías dependen de `ON CONFLICT` y `SKIP LOCKED`, y conviene verlas.
- **Trazabilidad:** `x-correlation-id` se acepta o se genera, se guarda con la venta y llega al sistema interno. Los logs son JSON.

Para reencolar ventas revisadas:

```sql
UPDATE sales SET status = 'PENDING', attempts = 0, next_attempt_at = now() WHERE external_id = 'sale-1' AND status = 'FAILED';
```

## Escenarios probados

**Automatizados** (25 pruebas, con PostgreSQL real y tres instancias de la aplicación en un mismo proceso):
- 30 llamadas simultáneas de la misma venta: un `202`, 29 `200`, una fila y un envío.
- Repetición tardía y repetición con contenido distinto.
- Ocho tipos de contenido inválido, sin guardar nada.
- Caída y recuperación, sistema inaccesible, respuesta posterior al timeout, intentos agotados y rechazo definitivo.
- Venta abandonada a medias, y 60 ventas repartidas entre tres instancias con un envío cada una.
- Correlación de extremo a extremo.
- Documentación OpenAPI: respuestas de cada endpoint, ejemplo aceptado por la API y campos que coinciden con los reales.

**Manuales**, con dos procesos y el sistema falso fallando al azar: se mató una instancia durante el proceso y se detuvo PostgreSQL. Las 31 ventas aceptadas terminaron registradas una sola vez. Con PostgreSQL detenido se obtuvo `500`, y la API se recuperó sin reiniciarla.

## Escenarios no probados

- Carga sostenida, volumen alto y tiempos de respuesta bajo presión.
- Instancias en máquinas distintas y conmutación por error de PostgreSQL.
- Apagado ordenado (`SIGTERM`) con ventas en curso: está implementado, sin prueba específica.
- Una caída del sistema interno más larga que todos los reintentos reales; se probó con 3 intentos y esperas cortas.
- Respuestas mal formadas del sistema interno: se reintentan, sin prueba.

## Supuestos

- Hay un solo sistema externo, por lo que `externalId` es único globalmente. Con varios, la unicidad sería por origen e identificador.
- Una repetición legítima trae exactamente los mismos valores; otro formato de la misma fecha cuenta como conflicto.
- El sistema interno respeta `Idempotency-Key` y responde `{ "registrationId": "..." }`.
- El monto tiene como máximo dos decimales.

## Pendiente para la siguiente iteración

1. Autenticación del sistema externo y acceso restringido a `GET /sales?status=`. **Hoy no hay ninguna, así que no debe exponerse a internet.** Incluye decidir si `/docs` se publica en producción.
2. Endpoint para reencolar ventas `FAILED`, con registro de quién lo hizo, e historial de cada intento.
3. Alertas y métricas: ventas fallidas, antigüedad de la cola y latencia del sistema interno.
4. Cortacircuitos, para no gastar intentos durante caídas largas.
5. Migraciones versionadas, comprobación de salud, Dockerfile e integración continua.
