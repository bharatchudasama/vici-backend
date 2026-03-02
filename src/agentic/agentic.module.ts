import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bull';
import { AgenticService } from './agentic.service.js';
import { AgenticController } from './agentic.controller.js';
import { SkillRegistryService } from './skill-registry.service.js';
import { SandboxService } from './sandbox.service.js';
import { ProactiveService } from './proactive.service.js';
import { AgenticQueueProcessor } from './agentic-queue.processor.js';
import { BriefWebSocketGateway } from './brief-websocket.gateway.js';
import { LlmModule } from '../llm/llm.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { TasksModule } from '../tasks/tasks.module.js';
import { MemoryModule } from '../memory/memory.module.js';

@Module({
  imports: [
    // BullMQ 'proactive' queue — backed by Upstash Redis
    BullModule.registerQueue({
      name: 'proactive',
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 3000 },
        removeOnComplete: 100,
        removeOnFail: 500,
      },
    }),

    LlmModule,    // LlmRouterService (all LLM calls)
    AuthModule,   // SupabaseAuthGuard + CurrentUser
    TasksModule,  // TasksService.getTodayTasks()
    MemoryModule, // MemoryService.retrieveForContext()
  ],
  controllers: [AgenticController],
  providers: [
    AgenticService,
    SkillRegistryService,
    SandboxService,
    ProactiveService,
    AgenticQueueProcessor,
    BriefWebSocketGateway,
  ],
  exports: [AgenticService, ProactiveService, SkillRegistryService],
})
export class AgenticModule {}
