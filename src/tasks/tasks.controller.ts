import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  HttpCode,
  HttpStatus,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';
import { TasksService } from './tasks.service.js';
import {
  CreateTaskDto,
  UpdateTaskDto,
  RescheduleTaskDto,
  LogHabitDto,
  GenerateWeekTasksDto,
} from './dto/create-task.dto.js';

@UseGuards(SupabaseAuthGuard)
@Controller()
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  // ── Week task generation (from goal milestones) ──────────────────────────

  /**
   * POST /goals/:goalId/tasks/generate-week
   * Breaks this week's milestones for the goal into tasks + habits via LLM.
   * Idempotent — returns existing tasks if already generated for the week.
   * Add ?force=true to regenerate (deletes existing week tasks first).
   */
  @Post('goals/:goalId/tasks/generate-week')
  @HttpCode(HttpStatus.OK)
  async generateWeekTasks(
    @Param('goalId', ParseUUIDPipe) goalId: string,
    @Body() dto: GenerateWeekTasksDto,
    @Query('force') force: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.tasksService.generateWeekTasks(
      goalId,
      user.id,
      dto.week_start,
      force === 'true',
    );
  }

  // ── Task CRUD ────────────────────────────────────────────────────────────

  /** GET /tasks/today — tasks due today + this week's unscheduled tasks */
  @Get('tasks/today')
  async getTodayTasks(@CurrentUser() user: AuthUser) {
    return this.tasksService.getTodayTasks(user.id);
  }

  /**
   * GET /tasks/week — all tasks for a week
   * Optional query: ?week_start=2026-02-24 (defaults to current Monday)
   */
  @Get('tasks/week')
  async getWeekTasks(
    @Query('week_start') weekStart: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.tasksService.getWeekTasks(user.id, weekStart);
  }

  /** GET /tasks/habits — all active habits (with recurrence rules) */
  @Get('tasks/habits')
  async getHabits(@CurrentUser() user: AuthUser) {
    return this.tasksService.getHabits(user.id);
  }

  /** POST /tasks — manually create a task or habit */
  @Post('tasks')
  @HttpCode(HttpStatus.CREATED)
  async createTask(@Body() dto: CreateTaskDto, @CurrentUser() user: AuthUser) {
    return this.tasksService.createTask(user.id, dto);
  }

  /** PATCH /tasks/:id — update title, status, priority, schedule, etc. */
  @Patch('tasks/:id')
  async updateTask(
    @Param('id', ParseUUIDPipe) taskId: string,
    @Body() dto: UpdateTaskDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.tasksService.updateTask(taskId, user.id, dto);
  }

  /** PATCH /tasks/:id/complete — mark a TASK as DONE (binary) */
  @Patch('tasks/:id/complete')
  async completeTask(
    @Param('id', ParseUUIDPipe) taskId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.tasksService.completeTask(taskId, user.id);
  }

  /** POST /tasks/:id/reschedule — change the due_at of a task (intraweek reschedule) */
  @Post('tasks/:id/reschedule')
  @HttpCode(HttpStatus.OK)
  async rescheduleTask(
    @Param('id', ParseUUIDPipe) taskId: string,
    @Body() dto: RescheduleTaskDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.tasksService.rescheduleTask(taskId, user.id, dto);
  }

  /** DELETE /tasks/:id — delete a task */
  @Delete('tasks/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteTask(
    @Param('id', ParseUUIDPipe) taskId: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.tasksService.deleteTask(taskId, user.id);
  }

  // ── Habit logging ────────────────────────────────────────────────────────

  /**
   * POST /habits/:id/log — log a habit completion
   * Body: { value?, unit?, logged_date?, notes? }
   * For binary habits (did it / didn't it): omit value.
   * For quantitative habits (ran 4.8km): provide value + unit.
   */
  @Post('habits/:id/log')
  @HttpCode(HttpStatus.CREATED)
  async logHabit(
    @Param('id', ParseUUIDPipe) taskId: string,
    @Body() dto: LogHabitDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.tasksService.logHabit(taskId, user.id, dto);
  }

  /** GET /habits/:id/logs — habit completion history (last 30 logs) */
  @Get('habits/:id/logs')
  async getHabitLogs(
    @Param('id', ParseUUIDPipe) taskId: string,
    @Query('limit') limit: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    const limitNum = limit ? parseInt(limit, 10) : 30;
    return this.tasksService.getHabitLogs(taskId, user.id, limitNum);
  }
}
