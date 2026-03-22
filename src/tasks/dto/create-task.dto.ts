import {
  IsString,
  IsOptional,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsBoolean,
  IsUUID,
  IsISO8601,
  IsObject,
  Min,
  Max,
  MinLength,
} from 'class-validator';
import type {
  EnergyLevel,
  RecurrenceRule,
  TaskType,
  TimeOfDay,
} from '../interfaces/task.interface.js';

export class CreateTaskDto {
  @IsString()
  @MinLength(1)
  title!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsEnum(['TASK', 'HABIT'])
  task_type?: TaskType;

  @IsOptional()
  @IsUUID()
  goal_id?: string;

  @IsOptional()
  @IsUUID()
  milestone_id?: string;

  @IsOptional()
  @IsUUID()
  parent_task_id?: string;

  @IsOptional()
  @IsUUID()
  cohort_id?: string;

  @IsOptional()
  @IsIn(['personal', 'cohort', 'agent', 'system'])
  source?: string;

  @IsOptional()
  @IsUUID()
  blocking_task_id?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  priority?: number;

  @IsOptional()
  @IsISO8601()
  due_at?: string;

  @IsOptional()
  @IsISO8601()
  start_at?: string;

  @IsOptional()
  @IsISO8601()
  week_start?: string;

  /** Actual booked calendar start — e.g. "2026-03-03T14:00:00Z" */
  @IsOptional()
  @IsISO8601()
  scheduled_at?: string;

  /** Actual booked calendar end — e.g. "2026-03-03T15:30:00Z" */
  @IsOptional()
  @IsISO8601()
  scheduled_end_at?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expected_duration_minutes?: number;

  @IsOptional()
  @IsEnum(['low', 'medium', 'high'])
  energy_level_required?: EnergyLevel;

  @IsOptional()
  @IsEnum(['morning', 'afternoon', 'evening', 'night'])
  optimal_time_of_day?: TimeOfDay;

  @IsOptional()
  @IsObject()
  recurrence_rule?: RecurrenceRule;

  @IsOptional()
  @IsISO8601()
  recurrence_ends_at?: string;

  /** Free-form metadata — e.g. { habit_target_value: 3, habit_target_unit: 'L' } */
  @IsOptional()
  @IsObject()
  content?: Record<string, unknown>;

  @IsOptional()
  @IsBoolean()
  is_recommended?: boolean;

  @IsOptional()
  @IsBoolean()
  auto_verify_enabled?: boolean;

  @IsOptional()
  @IsString()
  integration_source?: string;

  @IsOptional()
  @IsObject()
  integration_config?: Record<string, unknown>;
}

export class UpdateTaskDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  title?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsEnum(['TODO', 'IN_PROGRESS', 'BLOCKED', 'REVIEW', 'DONE', 'CANCELLED'])
  status?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  priority?: number;

  @IsOptional()
  @IsISO8601()
  due_at?: string;

  @IsOptional()
  @IsISO8601()
  start_at?: string;

  @IsOptional()
  @IsISO8601()
  week_start?: string;

  @IsOptional()
  @IsISO8601()
  scheduled_at?: string;

  @IsOptional()
  @IsISO8601()
  scheduled_end_at?: string;

  @IsOptional()
  @IsBoolean()
  auto_verify_enabled?: boolean;

  @IsOptional()
  @IsString()
  integration_source?: string;

  @IsOptional()
  @IsObject()
  integration_config?: Record<string, unknown>;
}

export class RescheduleTaskDto {
  @IsOptional()
  @IsISO8601()
  due_at?: string;

  @IsOptional()
  @IsISO8601()
  start_at?: string;

  /** Set to null to un-schedule; provide ISO timestamp to book a specific slot */
  @IsOptional()
  @IsISO8601()
  scheduled_at?: string;

  @IsOptional()
  @IsISO8601()
  scheduled_end_at?: string;
}

export class LogHabitDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  value?: number;

  @IsOptional()
  @IsString()
  unit?: string;

  @IsOptional()
  @IsISO8601()
  logged_date?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class GenerateWeekTasksDto {
  @IsOptional()
  @IsISO8601()
  week_start?: string; // defaults to current Monday
}
