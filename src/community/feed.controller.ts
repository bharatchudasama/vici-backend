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
import { randomUUID } from 'crypto';
import { FeedService } from './feed.service.js';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';
import type {
  CreatePostDto,
  UploadUrlRequest,
  UploadUrlResponse,
} from './interfaces/feed.interface.js';
import { SupabaseService } from '../supabase/supabase.service.js';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'video/mp4',
  'video/quicktime',
  'video/webm',
]);

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
};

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
    const limit = limitStr
      ? Math.min(50, Math.max(1, parseInt(limitStr, 10)))
      : 20;
    return this.feedService.getFeed(user.id, cursor, limit);
  }

  /**
   * POST /api/v1/posts/upload
   * Get a signed upload URL for post media (image or video).
   * Body: { file_name: string, content_type: string }
   * Returns: { upload_url, public_url, path, expires_in }
   *
   * Flow:
   *   1. Client calls this endpoint → receives upload_url + public_url
   *   2. Client PUTs file directly to upload_url (Supabase Storage)
   *   3. Client creates post with media_urls: [public_url]
   */
  @Post('posts/upload')
  async getUploadUrl(
    @CurrentUser() user: AuthUser,
    @Body() body: UploadUrlRequest,
  ): Promise<UploadUrlResponse> {
    if (!body.file_name?.trim())
      throw new BadRequestException('file_name is required');
    if (!body.content_type?.trim())
      throw new BadRequestException('content_type is required');
    if (!ALLOWED_MIME_TYPES.has(body.content_type)) {
      throw new BadRequestException(
        `content_type must be one of: ${[...ALLOWED_MIME_TYPES].join(', ')}`,
      );
    }

    const ext = MIME_TO_EXT[body.content_type] ?? 'bin';
    const path = `${user.id}/${randomUUID()}.${ext}`;

    const { data, error } = await this.supabase.admin.storage
      .from('post-media')
      .createSignedUploadUrl(path, { upsert: false });

    if (error || !data) {
      this.logger.error(
        `createSignedUploadUrl failed: ${error?.message ?? 'unknown'}`,
      );
      throw new BadRequestException('Failed to create upload URL');
    }

    const supabaseUrl = process.env['SUPABASE_URL'] ?? '';
    const publicUrl = `${supabaseUrl}/storage/v1/object/public/post-media/${path}`;

    return {
      upload_url: data.signedUrl,
      public_url: publicUrl,
      path,
      expires_in: 3600,
    };
  }

  /**
   * POST /api/v1/posts
   * Create a feed post.
   * Body: { content, post_type?, goal_id?, visibility?, media_urls? }
   */
  @Post('posts')
  async createPost(@CurrentUser() user: AuthUser, @Body() body: CreatePostDto) {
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
      domain =
        (mp as { active_goal_domain?: string } | null)?.active_goal_domain ??
        null;
    }

    return this.feedService.createPost(user.id, body, domain);
  }
}
