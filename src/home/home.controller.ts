import { Controller, Get, UseGuards } from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';
import { HomeService } from './home.service.js';

@Controller('home')
@UseGuards(SupabaseAuthGuard)
export class HomeController {
  constructor(private readonly homeService: HomeService) {}

  /**
   * GET /api/v1/home
   * Returns prioritised attention cards for the Home screen.
   * Each card has a type, priority, and data payload.
   */
  @Get()
  async getHome(@CurrentUser() user: AuthUser) {
    const cards = await this.homeService.getHomeCards(user);
    return { cards };
  }
}
