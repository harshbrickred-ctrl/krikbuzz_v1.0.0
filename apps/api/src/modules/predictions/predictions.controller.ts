import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { CreatePredictionSchema } from '@krikbuzz/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import {
  type CreatePredictionInput,
  PredictionsService,
} from './predictions.service';

@Controller('api/matches/:id/predictions')
export class PredictionsController {
  constructor(private readonly predictionsService: PredictionsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(JwtAuthGuard)
  createPrediction(
    @Param('id') idOrSlug: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(CreatePredictionSchema))
    body: CreatePredictionInput,
  ) {
    return this.predictionsService.createPrediction(idOrSlug, user.id, body);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  getMyPredictions(
    @Param('id') idOrSlug: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.predictionsService.getMyPredictions(idOrSlug, user.id);
  }
}
