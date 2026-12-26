import { Module } from '@nestjs/common';
import { createAiProvider } from '@krikbuzz/ai-provider';
import { WORKER_AI_PROVIDER_TOKEN } from './ai/ai.tokens';
import { CommentaryWorkerService } from './commentary/commentary.worker';
import { PrismaService } from './database/prisma.service';
import { RedisService } from './database/redis.service';
import { OutboxPublisherService } from './outbox/outbox-publisher.service';
import { PredictionScorerService } from './prediction-scorer/prediction-scorer.service';
import { BallPersistenceService } from './simulator/ball-persistence.service';
import { SimulatorCoordinatorService } from './simulator/simulator-coordinator.service';
import { InningsSummaryWorkerService } from './summary/innings-summary.worker';

@Module({
  providers: [
    PrismaService,
    RedisService,
    {
      provide: WORKER_AI_PROVIDER_TOKEN,
      useFactory: () => createAiProvider(process.env),
    },
    BallPersistenceService,
    PredictionScorerService,
    CommentaryWorkerService,
    InningsSummaryWorkerService,
    SimulatorCoordinatorService,
    OutboxPublisherService,
  ],
  exports: [
    PrismaService,
    RedisService,
    WORKER_AI_PROVIDER_TOKEN,
    BallPersistenceService,
    PredictionScorerService,
    CommentaryWorkerService,
    InningsSummaryWorkerService,
    SimulatorCoordinatorService,
    OutboxPublisherService,
  ],
})
export class AppModule {}
