import { Module } from '@nestjs/common';
import { OAuthService } from './oauth.service.js';
import { IntegrationReaderService } from './integration-reader.service.js';
import { IntegrationOAuthController } from './integration-oauth.controller.js';
import { LlmModule } from '../llm/llm.module.js';

@Module({
  imports: [LlmModule],
  controllers: [IntegrationOAuthController],
  providers: [OAuthService, IntegrationReaderService],
  exports: [OAuthService, IntegrationReaderService],
})
export class IntegrationsModule {}
