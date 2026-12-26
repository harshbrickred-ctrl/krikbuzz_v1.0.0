import { Module } from '@nestjs/common';
import { MatchesModule } from '../matches/matches.module';
import { BallsController } from './balls.controller';
import { BallsService } from './balls.service';

@Module({
  imports: [MatchesModule],
  controllers: [BallsController],
  providers: [BallsService],
  exports: [BallsService],
})
export class BallsModule {}
