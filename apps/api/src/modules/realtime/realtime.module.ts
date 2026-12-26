import { Global, Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MatchesModule } from '../matches/matches.module';
import { MatchHubService } from './match-hub.service';
import { MatchWsGateway } from './match-ws.gateway';
import { RealtimeMetricsService } from './realtime-metrics.service';

@Global()
@Module({
  imports: [AuthModule, MatchesModule],
  providers: [RealtimeMetricsService, MatchHubService, MatchWsGateway],
  exports: [RealtimeMetricsService, MatchHubService],
})
export class RealtimeModule {}
