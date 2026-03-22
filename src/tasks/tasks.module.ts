import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bull';
import { TasksService } from './tasks.service.js';
import { TasksController } from './tasks.controller.js';
import { AgentPromptPlannerService } from './agent-prompt-planner.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { LlmModule } from '../llm/llm.module.js';
import { BehavioralModule } from '../behavioral/behavioral.module.js';

@Module({
  imports: [
    AuthModule,
    LlmModule,
    BullModule.registerQueue({ name: 'proactive' }),
    BehavioralModule,
  ],
  providers: [TasksService, AgentPromptPlannerService],
  controllers: [TasksController],
  exports: [TasksService, AgentPromptPlannerService],
})
export class TasksModule {}
