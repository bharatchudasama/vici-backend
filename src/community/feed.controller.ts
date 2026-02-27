import {
  Controller,
  Get,
  Post,
  Body,
  Query,
  UseGuards,
  Logger,
  BadRequestException,
} from '@nestjs/common';
import { FeedService } from './feed.service.js';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';
import type { CreatePostDto } from './interfaces/feed.interface.js';
import { SupabaseService } from '../supabase/supabase.service.js';

@Controller()
@UseGuards(SupabaseAuthGuard)
export class FeedController {
  private readonly logger = new Logger(FeedController.name);

  constructor(
    private readonly feedService: FeedService,
    private readonly supabase: SupabaseService,
  ) {}

  /**
   * GET /api/v1/feed
   * Personalized feed with sigmoid-blend algorithm.
   * Query: ?cursor=ISO8601&limit=20
   */
  @Get('feed')
  async getFeed(
    @CurrentUser() user: AuthUser,
    @Query('cursor') cursorStr?: string,
    @Query('limit') limitStr?: string,
  ) {
    const cursor = cursorStr ? new Date(cursorStr) : new Date();
    if (isNaN(cursor.getTime())) {
      throw new BadRequestException('Invalid cursor date format');
    }
    const limit = limitStr ? Math.min(50, Math.max(1, parseInt(limitStr, 10))) : 20;
    return this.feedService.getFeed(user.id, cursor, limit);
  }

  /**
   * POST /api/v1/posts
   * Create a feed post.
   * Body: { content, post_type?, goal_id?, visibility? }
   */
  @Post('posts')
  async createPost(
    @CurrentUser() user: AuthUser,
    @Body() body: CreatePostDto,
  ) {
    if (!body.content?.trim()) {
      throw new BadRequestException('content is required');
    }

    // Get user's active goal domain for domain tagging
    let domain: string | null = null;
    if (body.goal_id) {
      const { data: goal } = await this.supabase.admin
        .from('user_goals')
        .select('domain')
        .eq('id', body.goal_id)
        .eq('user_id', user.id)
        .maybeSingle();
      domain = (goal as { domain?: string } | null)?.domain ?? null;
    } else {
      const { data: mp } = await this.supabase.admin
        .from('match_profiles')
        .select('active_goal_domain')
        .eq('user_id', user.id)
        .maybeSingle();
      domain = (mp as { active_goal_domain?: string } | null)?.active_goal_domain ?? null;
    }

    return this.feedService.createPost(user.id, body, domain);
  }
}
