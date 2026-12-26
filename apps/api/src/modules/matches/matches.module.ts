import { Module } from '@nestjs/common';
import { MatchLookupService } from './match-lookup.service';
import { MatchesController } from './matches.controller';
import { MatchesService } from './matches.service';

@Module({
  controllers: [MatchesController],
  providers: [MatchLookupService, MatchesService],
  exports: [MatchLookupService, MatchesService],
})
export class MatchesModule {}
