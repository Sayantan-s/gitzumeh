import { Module } from '@nestjs/common';
import { AI_PROVIDER } from './ai-provider.js';
import { GeminiProvider } from './gemini.provider.js';

/** Swap the provider here; nothing else imports an SDK. */
@Module({
  providers: [
    GeminiProvider,
    { provide: AI_PROVIDER, useExisting: GeminiProvider },
  ],
  exports: [AI_PROVIDER],
})
export class AiModule {}
