import {
  Logger, type MiddlewareConsumer, Module, type NestModule, type OnApplicationShutdown, ValidationPipe,
} from '@nestjs/common';
import { APP_PIPE } from '@nestjs/core';
import { Pool } from 'pg';
import { correlationIdMiddleware } from './common/correlation-id.middleware.js';
import { config } from './config.js';
import { InternalSystemClient } from './internal-system/internal-system.client.js';
import { SaleRegistrationWorker } from './sales/sale-registration.worker.js';
import { SalesController } from './sales/sales.controller.js';
import { SalesRepository } from './sales/sales.repository.js';
import { SalesService } from './sales/sales.service.js';

function createPool(): Pool {
  const pool = new Pool({ connectionString: config.databaseUrl });
  // Sin este manejador, perder una conexión inactiva terminaría el proceso; el pool la reemplaza solo.
  pool.on('error', ({ message }) => new Logger('Database').error({ event: 'idle_connection_lost', reason: message }));
  return pool;
}

@Module({
  controllers: [SalesController],
  providers: [
    { provide: Pool, useFactory: createPool },
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    },
    SalesRepository,
    SalesService,
    InternalSystemClient,
    SaleRegistrationWorker,
  ],
})
export class AppModule implements NestModule, OnApplicationShutdown {
  constructor(private readonly pool: Pool) {}

  configure(consumer: MiddlewareConsumer) {
    consumer.apply(correlationIdMiddleware).forRoutes('*path');
  }

  async onApplicationShutdown() {
    await this.pool.end();
  }
}
