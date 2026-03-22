import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bull';
import { AgenticModule } from '../agentic/agentic.module.js';
import { WebhookController } from './webhook.controller.js';
import { WebhookService } from './webhook.service.js';

@Module({
  imports: [
    AgenticModule,
    BullModule.registerQueue({ name: 'proactive' }),
  ],
  controllers: [WebhookController],
  providers: [WebhookService],
})
export class WebhookModule {}
