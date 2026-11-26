import { Global, Module } from '@nestjs/common';
import { AppConfig } from '../config/app-config.service.js';
import { TokenCipher } from './token-cipher.js';

@Global()
@Module({
  providers: [
    {
      provide: TokenCipher,
      inject: [AppConfig],
      useFactory: (config: AppConfig) =>
        new TokenCipher(config.get('TOKEN_ENCRYPTION_KEYS')),
    },
  ],
  exports: [TokenCipher],
})
export class CryptoModule {}
