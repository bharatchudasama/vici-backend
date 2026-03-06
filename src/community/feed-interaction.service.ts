import {
  Injectable,
  Logger,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import type { PostCommentRow } from './interfaces/feed-interaction.interface.js';

@Injectable()
export class FeedInteractionService {
  private readonly logger = new Logger(FeedInteractionService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async reactToPost(
    userId: string,
    postId: string,
    emoji: string,
  ): Promise<void> {
    const allowed = ['like', 'fire', 'insightful', 'mindblown'];
    if (!allowed.includes(emoji)) {
      throw new ForbiddenException('Invalid emoji');
    }

    await this.supabase.admin
      .from('post_reactions')
      .upsert(
        { post_id: postId, user_id: userId, emoji },
        { onConflict: 'post_id,user_id' },
      );
  }

  async removeReaction(userId: string, postId: string): Promise<void> {
    await this.supabase.admin
      .from('post_reactions')
      .delete()
      .eq('post_id', postId)
      .eq('user_id', userId);
  }

  async getComments(
    postId: string,
    cursor?: Date,
    limit: number = 20,
  ): Promise<PostCommentRow[]> {
    let query = this.supabase.admin
      .from('post_comments')
      .select('*')
      .eq('post_id', postId)
      .is('parent_id', null) // top-level only
      .order('created_at', { ascending: true })
      .limit(limit);

    if (cursor) {
      query = query.gt('created_at', cursor.toISOString());
    }

    const { data, error } = await query;
    if (error) {
      this.logger.error(`getComments failed: ${error.message}`);
      return [];
    }

    return (data ?? []) as PostCommentRow[];
  }

  async getCommentReplies(commentId: string): Promise<PostCommentRow[]> {
    const { data } = await this.supabase.admin
      .from('post_comments')
      .select('*')
      .eq('parent_id', commentId)
      .order('created_at', { ascending: true })
      .limit(50);

    return (data ?? []) as PostCommentRow[];
  }

  async addComment(
    userId: string,
    postId: string,
    content: string,
    parentId?: string,
  ): Promise<PostCommentRow> {
    if (parentId) {
      // Verify parent belongs to same post
      const { data: parent } = await this.supabase.admin
        .from('post_comments')
        .select('post_id')
        .eq('comment_id', parentId)
        .maybeSingle();

      if (!parent || (parent as { post_id: string }).post_id !== postId) {
        throw new NotFoundException('Parent comment not found');
      }
    }

    const { data, error } = await this.supabase.admin
      .from('post_comments')
      .insert({
        post_id: postId,
        user_id: userId,
        content,
        parent_id: parentId ?? null,
      })
      .select()
      .single();

    if (error || !data) {
      throw new Error(`Failed to add comment: ${error?.message ?? 'unknown'}`);
    }

    return data as PostCommentRow;
  }

  async deleteComment(userId: string, commentId: string): Promise<void> {
    const { data: comment } = await this.supabase.admin
      .from('post_comments')
      .select('user_id')
      .eq('comment_id', commentId)
      .maybeSingle();

    if (!comment) throw new NotFoundException('Comment not found');
    if ((comment as { user_id: string }).user_id !== userId) {
      throw new ForbiddenException("Cannot delete another user's comment");
    }

    await this.supabase.admin
      .from('post_comments')
      .delete()
      .eq('comment_id', commentId);
  }
}
