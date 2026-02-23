import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  ParseUUIDPipe,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { MemoryService } from './memory.service.js';
import { LogMilestoneDto } from './dto/log-milestone.dto.js';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';

@Controller('memory')
@UseGuards(SupabaseAuthGuard)
export class MemoryController {
  constructor(private readonly memoryService: MemoryService) {}

  /**
   * GET /api/v1/memory
   * Returns user's active + core memories (non-archived, non-deleted, non-expired).
   */
  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.memoryService.listForUser(user.id);
  }

  /**
   * POST /api/v1/memory/milestone
   * User explicitly logs a personal milestone ("I lost 5kg", "Got promoted").
   * Triggers extraction + storage with source_type = 'milestone'.
   * Returns immediately — extraction is fire-and-forget.
   */
  @Post('milestone')
  @HttpCode(HttpStatus.ACCEPTED)
  async logMilestone(
    @CurrentUser() user: AuthUser,
    @Body() dto: LogMilestoneDto,
  ): Promise<{ message: string }> {
    void this.memoryService.extractAndStore({
      userId: user.id,
      sourceType: 'milestone',
      content: dto.content,
      goalId: dto.goal_id,
    });
    return { message: 'Milestone received. Memory extraction in progress.' };
  }

  /**
   * DELETE /api/v1/memory/:id
   * Soft-deletes a memory (is_deleted = true).
   * Core tier memories are soft-deleted only — never hard deleted.
   */
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  delete(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.memoryService.softDelete(user.id, id);
  }

  /**
   * GET /api/v1/memory/context
   * Debug endpoint: returns the memory facts that would be injected into
   * LLM prompts right now for this user.
   */
  @Get('context')
  getContext(@CurrentUser() user: AuthUser) {
    return this.memoryService.getContextDebug(user.id);
  }
}
