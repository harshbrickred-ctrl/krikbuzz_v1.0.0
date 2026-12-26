import 'reflect-metadata';
import path from 'node:path';
import dotenv from 'dotenv';
import pino from 'pino';
import { NestFactory } from '@nestjs/core';
import { parseEnv } from '@krikbuzz/validation';
import { AppModule } from './app.module';

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const logger = pino({ name: 'krikbuzz-worker' });

async function bootstrap(): Promise<void> {
  const env = parseEnv(process.env);
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });

  app.enableShutdownHooks();
  logger.info(
    { env: env.NODE_ENV, aiProvider: env.AI_PROVIDER },
    'Krikbuzz Live Worker initialized (Simulator + Outbox + Commentary + Scorer + Summary)',
  );

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Shutting down worker gracefully');
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err: unknown) => {
  logger.fatal({ err }, 'Failed to bootstrap Krikbuzz Live Worker');
  process.exit(1);
});
