import {
  Controller,
  Post,
  Delete,
  Get,
  Body,
  Param,
  Query,
  ParseUUIDPipe,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { FeedInteractionService } from './feed-interaction.service.js';
import {
  ReactToPostDto,
  CreateCommentDto,
} from './dto/feed-interaction.dto.js';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';

@Controller()
@UseGuards(SupabaseAuthGuard)
export class FeedInteractionController {
  constructor(
    private readonly feedInteractionService: FeedInteractionService,
  ) {}

  @Post('posts/:id/react')
  @HttpCode(HttpStatus.NO_CONTENT)
  async react(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) postId: string,
    @Body() dto: ReactToPostDto,
  ): Promise<void> {
    await this.feedInteractionService.reactToPost(user.id, postId, dto.emoji);
  }

  @Delete('posts/:id/react')
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeReaction(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) postId: string,
  ): Promise<void> {
    await this.feedInteractionService.removeReaction(user.id, postId);
  }

  @Get('posts/:id/comments')
  getComments(
    @Param('id', ParseUUIDPipe) postId: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    const cursorDate = cursor ? new Date(cursor) : undefined;
    const pageLimit = Math.min(
      Math.max(parseInt(limit ?? '20', 10) || 20, 1),
      100,
    );
    return this.feedInteractionService.getComments(
      postId,
      cursorDate,
      pageLimit,
    );
  }

  @Post('posts/:id/comments')
  addComment(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) postId: string,
    @Body() dto: CreateCommentDto,
  ) {
    return this.feedInteractionService.addComment(
      user.id,
      postId,
      dto.content,
      dto.parent_id,
    );
  }

  @Delete('posts/:id/comments/:commentId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteComment(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) _postId: string,
    @Param('commentId', ParseUUIDPipe) commentId: string,
  ): Promise<void> {
    await this.feedInteractionService.deleteComment(user.id, commentId);
  }
}
