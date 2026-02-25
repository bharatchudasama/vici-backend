import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { LlmModule } from '../llm/llm.module.js';
import { CalendarModule } from '../calendar/calendar.module.js';
import { ReshufflingService } from './reshuffling.service.js';
import { ReshufflingController } from './reshuffling.controller.js';
import { StagnationService } from './stagnation.service.js';
import { ConstraintService } from './constraint.service.js';

@Module({
  imports: [
    AuthModule,  // provides AuthGuard
    LlmModule,   // provides LlmRouterService
    CalendarModule, // provides CalendarService
  ],
  controllers: [ReshufflingController],
  providers: [
    ReshufflingService,
    StagnationService,
    ConstraintService,
  ],
  exports: [ReshufflingService],
})
export class ReshufflingModule {}
