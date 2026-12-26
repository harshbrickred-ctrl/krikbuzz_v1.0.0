import { Global, Module } from '@nestjs/common';
import { createAiProvider } from '@krikbuzz/ai-provider';
import { MatchesModule } from '../matches/matches.module';
import { AiController } from './ai.controller';
import { AI_PROVIDER_TOKEN } from './ai.tokens';
import { AskMatchService } from './ask-match.service';

@Global()
@Module({
  imports: [MatchesModule],
  controllers: [AiController],
  providers: [
    {
      provide: AI_PROVIDER_TOKEN,
      useFactory: () => createAiProvider(process.env),
    },
    AskMatchService,
  ],
  exports: [AI_PROVIDER_TOKEN, AskMatchService],
})
export class AiModule {}
