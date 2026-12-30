import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

export const CORRELATION_ID_HEADER = 'x-correlation-id';
const SAFE_CORRELATION_ID = /^[\w.:-]{1,100}$/;
const logger = new Logger('HttpRequest');

/** Garantiza un identificador de correlación en cada petición y registra su resultado, incluidos los rechazos. */
export function correlationIdMiddleware(request: Request, response: Response, next: NextFunction) {
  const receivedId = request.get(CORRELATION_ID_HEADER) ?? '';
  const correlationId = SAFE_CORRELATION_ID.test(receivedId) ? receivedId : randomUUID();
  request.headers[CORRELATION_ID_HEADER] = correlationId;
  response.setHeader(CORRELATION_ID_HEADER, correlationId);

  const { method, originalUrl: url } = request;
  response.on('finish', () =>
    logger.log({ event: 'request_completed', method, url, status: response.statusCode, correlationId }),
  );
  next();
}
