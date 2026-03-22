import {
  Controller,
  Post,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  IsString,
  IsNotEmpty,
  MaxLength,
  IsObject,
  IsOptional,
  IsNumber,
  IsIn,
  Min,
  Max,
} from 'class-validator';
import { Type } from 'class-transformer';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';
import { CaptureService, type CaptureProposal } from './capture.service.js';

class CaptureDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  text!: string;
}

class CaptureProposalDto {
  @IsIn(['task', 'goal', 'habit', 'agent'])
  type!: 'task' | 'goal' | 'habit' | 'agent';

  @IsNumber()
  @Min(0)
  @Max(1)
  confidence!: number;

  @IsObject()
  proposal!: Record<string, unknown>;

  @IsOptional()
  clarification_needed?: boolean;

  @IsOptional()
  @IsString()
  clarification_question?: string | null;
}

class ConfirmDto {
  @IsObject()
  @Type(() => CaptureProposalDto)
  proposal!: CaptureProposal;

  @IsOptional()
  @IsString()
  goal_id?: string;
}

@Controller('capture')
@UseGuards(SupabaseAuthGuard)
export class CaptureController {
  constructor(private readonly captureService: CaptureService) {}

  /**
   * POST /api/v1/capture
   * Universal entry point. Takes free-form text, returns a structured
   * proposal (task/goal/habit/agent) for the client to confirm.
   */
  @Post()
  @HttpCode(HttpStatus.OK)
  async capture(
    @CurrentUser() user: AuthUser,
    @Body() dto: CaptureDto,
  ) {
    return this.captureService.classify(user, dto.text);
  }

  /**
   * POST /api/v1/capture/confirm
   * Confirm and act on a capture proposal.
   * If type='agent' + confidence >= 0.8, auto-queues an agent run (returns sessionId).
   * Other types return status='skipped' — client handles create flow.
   */
  @Post('confirm')
  @HttpCode(HttpStatus.OK)
  async confirmCapture(
    @CurrentUser() user: AuthUser,
    @Body() dto: ConfirmDto,
  ) {
    return this.captureService.confirm(user, dto.proposal, dto.goal_id);
  }
}
