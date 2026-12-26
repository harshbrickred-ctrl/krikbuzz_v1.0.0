import { Controller, Get, Param, Query } from '@nestjs/common';
import { BallsService } from './balls.service';

@Controller('api/matches/:id/balls')
export class BallsController {
  constructor(private readonly ballsService: BallsService) {}

  @Get()
  getBalls(@Param('id') idOrSlug: string, @Query('since') since?: string) {
    return this.ballsService.getBallsSince(idOrSlug, since);
  }
}
