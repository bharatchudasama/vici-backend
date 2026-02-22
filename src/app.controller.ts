import { Controller, Get } from '@nestjs/common';

/**
 * AppController — handles non-API routes.
 * The /health endpoint is excluded from the global api/v1 prefix
 * (configured in main.ts) so Railway and AWS ALB can reach it directly.
 */
@Controller()
export class AppController {
  /** GET /health — required for Railway routing and AWS ALB health checks. */
  @Get('health')
  health(): { status: string; timestamp: string } {
    return { status: 'ok', timestamp: new Date().toISOString() };
  }
}
