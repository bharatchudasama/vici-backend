import { Module, OnModuleInit } from '@nestjs/common';
import { MessagingGateway } from './messaging.gateway.js';
import { MessagingService } from './messaging.service.js';
import { ViciChatService } from './vici-chat.service.js';
import { LlmModule } from '../llm/llm.module.js';
import { MemoryModule } from '../memory/memory.module.js';
import { PersonalizationModule } from '../personalization/personalization.module.js';

@Module({
  imports: [LlmModule, MemoryModule, PersonalizationModule],
  providers: [MessagingGateway, MessagingService, ViciChatService],
  exports: [MessagingGateway, MessagingService],
})
export class MessagingModule implements OnModuleInit {
  constructor(
    private readonly gateway: MessagingGateway,
    private readonly viciChatService: ViciChatService,
  ) {}

  onModuleInit(): void {
    // Wire ViciChatService into gateway after all providers are initialized
    this.gateway.setViciChatService(this.viciChatService);
  }
}
