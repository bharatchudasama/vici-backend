import { IsString, IsNotEmpty, MaxLength, IsOptional } from 'class-validator';

export class ReshuffleGoalDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}

export class PlanWeekDto {
  // No body required — always plans the current active week.
  // Optional override for testing.
  @IsOptional()
  @IsString()
  week_start?: string; // ISO date — defaults to start of current week
}
