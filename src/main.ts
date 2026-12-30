import 'reflect-metadata';
import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { config } from './config.js';
import { setupSwagger } from './swagger.js';

const app = await NestFactory.create(AppModule, { logger: new ConsoleLogger({ json: true }) });
setupSwagger(app);
app.enableShutdownHooks();
await app.listen(config.port);
