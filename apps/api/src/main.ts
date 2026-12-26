import 'reflect-metadata';
import path from 'node:path';
import dotenv from 'dotenv';
import pino from 'pino';
import { NestFactory } from '@nestjs/core';
import { WsAdapter } from '@nestjs/platform-ws';
import { parseEnv } from '@krikbuzz/validation';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const logger = pino({ name: 'krikbuzz-api' });

async function bootstrap(): Promise<void> {
  const env = parseEnv(process.env);

  const app = await NestFactory.create(AppModule, {
    logger: ['error', 'warn', 'log'],
  });

  app.useWebSocketAdapter(new WsAdapter(app));
  app.useGlobalFilters(new AllExceptionsFilter());

  const allowedOrigins = env.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.enableCors({
    origin: allowedOrigins.length > 0 ? allowedOrigins : true,
    credentials: true,
  });

  app.enableShutdownHooks();

  await app.listen(env.API_PORT, '0.0.0.0');
  logger.info(
    { port: env.API_PORT, instanceId: env.INSTANCE_ID, env: env.NODE_ENV },
    'Krikbuzz Live API listening',
  );
}

bootstrap().catch((err: unknown) => {
  logger.fatal({ err }, 'Failed to bootstrap Krikbuzz Live API');
  process.exit(1);
});
