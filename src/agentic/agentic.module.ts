import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bull';
import { DiscoveryModule } from '@nestjs/core';

// Core services
import { AgenticService } from './agentic.service.js';
import { AgentStateService } from './agent-state.service.js';
import { AgentRunnerService } from './agent-runner.service.js';
import { ToolRegistryService } from './tool-registry.service.js';
import { SandboxService } from './sandbox.service.js';
import { AgenticQueueProcessor } from './agentic-queue.processor.js';
import { ProactiveSchedulerService } from './proactive-scheduler.service.js';
import { BriefWebSocketGateway } from './brief-websocket.gateway.js';
import { AgenticController } from './agentic.controller.js';

// Phase A–D: planning, routing, discovery, learning
import { IntentParserService } from './intent-parser.service.js';
import { TaskGraphPlannerService } from './task-graph-planner.service.js';
import { PlaybookService } from './playbook.service.js';
import { CriticService } from './critic.service.js';
import { AuditTrailService } from './audit-trail.service.js';
import { CapabilityRouterService } from './capability-router.service.js';
import { DiscoveryEngineService } from './discovery-engine.service.js';

// Meta-prompt architecture (Stage 1–3)
import { TaskClassifierService } from './task-classifier.service.js';
import { DomainPlannerService } from './domain-planner.service.js';

// Tool providers (base)
import { FileTool } from './tools/base/file.tool.js';
import { PipelineTool } from './tools/base/pipeline.tool.js';
import { PipelineStateService } from './pipeline-state.service.js';
import { WebTool } from './tools/base/web.tool.js';
import { ResearchTool } from './tools/base/research.tool.js';
import { CodeTool } from './tools/base/code.tool.js';
import { MemoryTool } from './tools/base/memory.tool.js';
import { DocumentTool } from './tools/base/document.tool.js';
import { CommunicationTool } from './tools/base/communication.tool.js';
import { MediaTool } from './tools/base/media.tool.js';
import { TaskTool } from './tools/base/task.tool.js';
import { MetaTool } from './tools/base/meta.tool.js';
import { VisionTool } from './tools/base/vision.tool.js';
import { IntegrationTool } from './tools/base/integration.tool.js';

// Tool providers (registry)
import { SearchToolsTool } from './tools/registry/search-tools.tool.js';
import { UseToolTool } from './tools/registry/use-tool.tool.js';

// Infrastructure modules
import { LlmModule } from '../llm/llm.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { TasksModule } from '../tasks/tasks.module.js';
import { MemoryModule } from '../memory/memory.module.js';
import { ReshufflingModule } from '../reshuffling/reshuffling.module.js';
import { BehavioralModule } from '../behavioral/behavioral.module.js';
import { VelocityModule } from '../velocity/velocity.module.js';
import { IntegrationsModule } from '../integrations/integrations.module.js';

@Module({
  imports: [
    // NestJS DiscoveryModule — enables @AgentToolProvider() scanning
    DiscoveryModule,

    // BullMQ 'proactive' queue
    BullModule.registerQueue({
      name: 'proactive',
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 3000 },
        removeOnComplete: 100,
        removeOnFail: 500,
      },
    }),

    LlmModule,
    AuthModule,
    TasksModule,
    MemoryModule,
    ReshufflingModule,
    BehavioralModule,
    VelocityModule,
    IntegrationsModule,
  ],
  controllers: [AgenticController],
  providers: [
    // Core services
    AgenticService,
    AgentStateService,
    AgentRunnerService,
    ToolRegistryService,
    SandboxService,
    AgenticQueueProcessor,
    ProactiveSchedulerService,
    BriefWebSocketGateway,

    // Phase A–D
    IntentParserService,
    TaskGraphPlannerService,
    PlaybookService,
    CriticService,
    AuditTrailService,
    CapabilityRouterService,
    DiscoveryEngineService,

    // Meta-prompt architecture (Stage 1–3)
    TaskClassifierService,
    DomainPlannerService,

    // Tool providers — auto-discovered by ToolRegistryService via @AgentToolProvider()
    PipelineStateService,
    FileTool,
    PipelineTool,
    WebTool,
    ResearchTool,
    CodeTool,
    MemoryTool,
    DocumentTool,
    CommunicationTool,
    MediaTool,
    TaskTool,
    MetaTool,
    VisionTool,
    IntegrationTool,

    // Meta-tools (registry tools)
    SearchToolsTool,
    UseToolTool,
  ],
  exports: [
    AgenticService,
    AgentStateService,
    AgentRunnerService,
    ToolRegistryService,
    AuditTrailService,
    CapabilityRouterService,
  ],
})
export class AgenticModule {}
