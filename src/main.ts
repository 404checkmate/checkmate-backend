import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

async function bootstrap() {
  if (process.env.NODE_ENV === 'production' && process.env.AUTH_DEV_BYPASS === 'true') {
    throw new Error('AUTH_DEV_BYPASS must be false in production');
  }

  const app = await NestFactory.create(AppModule, {
    logger: ['log', 'error', 'warn', 'debug', 'verbose'],
  });

  const config = app.get(ConfigService);
  const port = config.get<number>('app.port', 8080);
  const apiPrefix = config.get<string>('app.apiPrefix', 'api');

  configureApp(app);

  await app.listen(port);
  Logger.log(`🚀 Checkmate API listening on http://localhost:${port}/${apiPrefix}`, 'Bootstrap');
}

bootstrap();
