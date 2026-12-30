import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

const DESCRIPTION = `
Recibe ventas de campañas publicitarias y las registra en el sistema interno de forma asíncrona.

**Flujo:** \`POST /sales\` guarda la venta y responde \`202\`. El resultado se consulta en \`GET /sales/{externalId}\`.

| Estado | Significado |
|---|---|
| \`PENDING\` | Recibida; espera su próximo intento |
| \`PROCESSING\` | Se está enviando al sistema interno |
| \`REGISTERED\` | Registrada; estado final |
| \`FAILED\` | No se pudo registrar; requiere revisión |

**Reintentos seguros:** ante un \`500\` o un corte de red, repite la misma llamada. Una venta nunca se guarda dos veces.

**Trazabilidad:** toda respuesta incluye la cabecera \`x-correlation-id\`. Indícala al reportar un problema.`;

/** Publica la documentación interactiva en `/docs` y el documento OpenAPI en `/docs-json`. */
export function setupSwagger(app: INestApplication) {
  const options = new DocumentBuilder()
    .setTitle('API de ventas de campañas')
    .setDescription(DESCRIPTION)
    .setVersion('1.0.0')
    .addTag('Ventas', 'Recepción, consulta y revisión de ventas')
    .build();
  SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, options));
}
