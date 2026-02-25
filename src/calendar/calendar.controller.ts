import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Query,
  HttpCode,
  HttpStatus,
  UseGuards,
  Logger,
} from '@nestjs/common';
import { IsArray, IsOptional, IsString } from 'class-validator';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';
import { CalendarService } from './calendar.service.js';
import { SupabaseService } from '../supabase/supabase.service.js';

class UpdateBusyBlocksDto {
  @IsArray()
  busy_blocks!: Array<{
    day?: string;
    date?: string;
    start: string;
    end: string;
    title: string;
    recurring?: boolean;
  }>;
}

class CalendarStateQueryDto {
  @IsOptional()
  @IsString()
  from?: string;

  @IsOptional()
  @IsString()
  days?: string;
}

@Controller('calendar')
@UseGuards(SupabaseAuthGuard)
export class CalendarController {
  private readonly logger = new Logger(CalendarController.name);

  constructor(
    private readonly calendarService: CalendarService,
    private readonly supabase: SupabaseService,
  ) {}

  /**
   * GET /api/v1/calendar/state?from=YYYY-MM-DD&days=7
   * Returns busy blocks + computed free slots for the date range.
   */
  @Get('state')
  async getState(
    @CurrentUser() user: AuthUser,
    @Query() query: CalendarStateQueryDto,
  ) {
    const days = parseInt(query.days ?? '7', 10);
    const from = query.from ?? new Date().toISOString().slice(0, 10);
    const to = new Date(from);
    to.setDate(to.getDate() + days - 1);
    const toStr = to.toISOString().slice(0, 10);

    return this.calendarService.getState(user.id, from, toStr);
  }

  /**
   * POST /api/v1/calendar/seed
   * Seeds 14 days of realistic mock calendar events (idempotent).
   * Demo/testing only — replaces existing mock events.
   */
  @Post('seed')
  @HttpCode(HttpStatus.OK)
  async seedMock(@CurrentUser() user: AuthUser) {
    await this.calendarService.seedMock(user.id);
    return { seeded: true, message: '14 days of mock events created.' };
  }

  /**
   * PATCH /api/v1/users/me/busy-blocks
   * Update user's recurring non-negotiable busy blocks (stored in user_profiles).
   * These act as hard walls during scheduling — nothing can be booked here.
   */
  @Patch('/me/busy-blocks')
  @HttpCode(HttpStatus.OK)
  async updateBusyBlocks(
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateBusyBlocksDto,
  ) {
    const { error } = await this.supabase.admin
      .from('user_profiles')
      .update({ busy_blocks: dto.busy_blocks })
      .eq('user_id', user.id);

    if (error) {
      this.logger.error(`busy_blocks update failed: ${error.message}`);
    }

    return { updated: !error, busy_blocks: dto.busy_blocks };
  }
}
