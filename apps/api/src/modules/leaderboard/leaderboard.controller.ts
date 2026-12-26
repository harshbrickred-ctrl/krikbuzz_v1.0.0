import { Controller, Get, Param } from '@nestjs/common';
import { LeaderboardService } from './leaderboard.service';

@Controller('api/matches/:id/leaderboard')
export class LeaderboardController {
  constructor(private readonly leaderboardService: LeaderboardService) {}

  @Get()
  getLeaderboard(@Param('id') idOrSlug: string) {
    return this.leaderboardService.getLeaderboard(idOrSlug);
  }
}
