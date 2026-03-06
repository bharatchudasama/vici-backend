import { Controller, Post, Logger, HttpCode, HttpStatus } from '@nestjs/common';
import { SeedService } from './seed.service.js';

/**
 * SeedController
 *
 * POST /api/v1/admin/seed-test-users
 *
 * No auth guard — for dev/demo use only.
 * Creates 30 archetype test users with embeddings + tags for manual match testing.
 * Idempotent: skips already-existing users.
 */
@Controller('admin')
export class SeedController {
  private readonly logger = new Logger(SeedController.name);

  constructor(private readonly seedService: SeedService) {}

  @Post('seed-test-users')
  @HttpCode(HttpStatus.OK)
  async seedTestUsers() {
    this.logger.log(
      'Seed test users triggered via POST /admin/seed-test-users',
    );
    const result = await this.seedService.seedTestUsers();
    return {
      message: 'Seed complete',
      ...result,
    };
  }
}
