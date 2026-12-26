import { Module } from '@nestjs/common';
import { MatchesModule } from '../matches/matches.module';
import { ChatModerationService } from './chat-moderation.service';
import { ChatRateLimiterService } from './chat-rate-limiter.service';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';

@Module({
  imports: [MatchesModule],
  controllers: [ChatController],
  providers: [ChatRateLimiterService, ChatModerationService, ChatService],
  exports: [ChatRateLimiterService, ChatModerationService, ChatService],
})
export class ChatModule {}
