import { Processor, Process } from '@nestjs/bull';
import { Logger } from '@nestjs/common';
import * as Bull from 'bull';
import { ProactiveService } from './proactive.service.js';
import { BriefWebSocketGateway } from './brief-websocket.gateway.js';
import type {
  DailyExecutionJobData,
  AgenticTaskRow,
} from './interfaces/agentic.interface.js';

/**
 * AgenticQueueProcessor — BullMQ worker for the 'proactive' queue.
 *
 * Handles 'daily-execution' jobs and emits real-time WebSocket progress
 * to the subscribing client during execution.
 */
@Processor('proactive')
export class AgenticQueueProcessor {
  private readonly logger = new Logger(AgenticQueueProcessor.name);

  constructor(
    private readonly proactive: ProactiveService,
    private readonly wsGateway: BriefWebSocketGateway,
  ) {}

  @Process('daily-execution')
  async handleDailyExecution(
    job: Bull.Job<DailyExecutionJobData>,
  ): Promise<void> {
    const { userId } = job.data;

    this.logger.log(`Processing daily-execution job ${job.id} for user=${userId}`);

    this.wsGateway.emitToBrief(userId, {
      type: 'execution_started',
      message: 'VICI is working on your tasks…',
    });

    try {
      const brief = await this.proactive.runDailyExecution(userId, {
        onTaskComplete: (task: AgenticTaskRow) => {
          const inputData = task.input_data as {
            task_title?: string;
            task_index?: number;
            total_tasks?: number;
          };

          this.wsGateway.emitToBrief(userId, {
            type: 'task_completed',
            task_id: task.agentic_task_id,
            task_title: inputData.task_title,
            status: task.status,
            completed: inputData.task_index,
            total: inputData.total_tasks,
          });

          // Update BullMQ job progress
          const pct =
            inputData.task_index && inputData.total_tasks
              ? Math.round((inputData.task_index / inputData.total_tasks) * 100)
              : 0;
          void job.progress(pct);
        },
      });

      this.wsGateway.emitToBrief(userId, {
        type: 'execution_completed',
        brief,
      });

      this.logger.log(`Completed daily-execution job ${job.id} for user=${userId}`);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unknown execution error';

      this.logger.error(
        `Daily-execution job ${job.id} failed for user=${userId}: ${message}`,
      );

      this.wsGateway.emitToBrief(userId, {
        type: 'execution_failed',
        error: message,
      });

      throw err; // BullMQ will retry per job config
    }
  }
}
