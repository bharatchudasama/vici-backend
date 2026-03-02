import {
  Controller,
  Get,
  Post,
  HttpCode,
  HttpStatus,
  UseGuards,
  Query,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';
import { AnalyticsService } from './analytics.service.js';

/**
 * AnalyticsController — Growth Score endpoints.
 *
 * GET  /api/v1/analytics/growth          → current score + 7-day trend
 * GET  /api/v1/analytics/growth/history  → last N days of daily snapshots
 * POST /api/v1/analytics/growth/compute  → force recompute today's score
 */
@Controller('analytics')
@UseGuards(SupabaseAuthGuard)
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  /**
   * GET /api/v1/analytics/growth
   * Returns today's cached growth summary (or computes if missing).
   */
  @Get('growth')
  async getGrowth(@CurrentUser() user: AuthUser) {
    return this.analytics.getGrowthSummary(user.id);
  }

  /**
   * GET /api/v1/analytics/growth/history?days=30
   * Returns daily snapshots for the last N days (max 90).
   */
  @Get('growth/history')
  async getHistory(
    @CurrentUser() user: AuthUser,
    @Query('days') daysStr?: string,
  ) {
    const days = Math.min(Math.max(parseInt(daysStr ?? '30', 10) || 30, 1), 90);
    return this.analytics.getHistory(user.id, days);
  }

  /**
   * POST /api/v1/analytics/growth/compute
   * Force-recomputes today's growth score and persists it.
   * Useful to call after completing tasks, logging habits, or milestone completion.
   */
  @Post('growth/compute')
  @HttpCode(HttpStatus.OK)
  async computeGrowth(@CurrentUser() user: AuthUser) {
    return this.analytics.computeAndSave(user.id);
  }
}
