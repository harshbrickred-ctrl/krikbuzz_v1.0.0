import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AskMatchSchema } from '@krikbuzz/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AskMatchService } from './ask-match.service';

interface AskMatchInput {
  question: string;
}

@Controller('api/matches/:id')
export class AiController {
  constructor(private readonly askMatchService: AskMatchService) {}

  @Post('ask')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  askMatch(
    @Param('id') idOrSlug: string,
    @Body(new ZodValidationPipe(AskMatchSchema)) body: AskMatchInput,
  ) {
    return this.askMatchService.askMatch(idOrSlug, body.question);
  }

  @Get('commentary')
  getCommentary(@Param('id') idOrSlug: string, @Query('since') since?: string) {
    return this.askMatchService.getCommentarySince(idOrSlug, since);
  }

  @Get('summaries')
  getSummaries(@Param('id') idOrSlug: string) {
    return this.askMatchService.getSummaries(idOrSlug);
  }
}
