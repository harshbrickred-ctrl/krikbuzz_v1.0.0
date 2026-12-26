import { Module } from '@nestjs/common';
import { DatabaseModule } from './database/database.module';
import { AiModule } from './modules/ai/ai.module';
import { AuthModule } from './modules/auth/auth.module';
import { BallsModule } from './modules/balls/balls.module';
import { ChatModule } from './modules/chat/chat.module';
import { HealthModule } from './modules/health/health.module';
import { LeaderboardModule } from './modules/leaderboard/leaderboard.module';
import { MatchesModule } from './modules/matches/matches.module';
import { MetricsModule } from './modules/metrics/metrics.module';
import { PredictionsModule } from './modules/predictions/predictions.module';
import { RealtimeModule } from './modules/realtime/realtime.module';
import { TeamsModule } from './modules/teams/teams.module';

@Module({
  imports: [
    DatabaseModule,
    AiModule,
    AuthModule,
    HealthModule,
    TeamsModule,
    MatchesModule,
    BallsModule,
    RealtimeModule,
    MetricsModule,
    PredictionsModule,
    LeaderboardModule,
    ChatModule,
  ],
})
export class AppModule {}
