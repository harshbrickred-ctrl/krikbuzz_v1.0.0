import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { CreateChatMessageSchema } from '@krikbuzz/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ChatService, RateLimitExceededException } from './chat.service';

interface CreateChatBody {
  text: string;
}

@Controller('api/matches/:id/chat')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(JwtAuthGuard)
  async postMessage(
    @Param('id') idOrSlug: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(CreateChatMessageSchema)) body: CreateChatBody,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    try {
      return await this.chatService.postMessage(
        idOrSlug,
        user,
        body.text,
        idempotencyKey,
      );
    } catch (err: unknown) {
      if (err instanceof RateLimitExceededException) {
        res.setHeader('Retry-After', String(err.retryAfterSeconds));
      }
      throw err;
    }
  }

  @Get()
  listMessages(
    @Param('id') idOrSlug: string,
    @Query('limit') limit?: string,
    @Query('before') before?: string,
  ) {
    return this.chatService.listMessages(idOrSlug, limit, before);
  }
}
