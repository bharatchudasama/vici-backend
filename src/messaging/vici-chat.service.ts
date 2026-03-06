import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { SupabaseService } from '../supabase/supabase.service.js';
import { LlmRouterService } from '../llm/llm-router.service.js';
import { LlmTaskType } from '../llm/llm-task-type.enum.js';
import { MemoryService } from '../memory/memory.service.js';
import { SystemPromptBuilderService } from '../personalization/system-prompt-builder.service.js';
import { buildChatAssistPrompt } from '../llm/prompts/chat-assist.prompt.js';

@Injectable()
export class ViciChatService {
  private readonly logger = new Logger(ViciChatService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly llm: LlmRouterService,
    private readonly memory: MemoryService,
    private readonly systemPromptBuilder: SystemPromptBuilderService,
  ) {}

  async handleViciMention(
    userId: string,
    messageContent: string,
    context: {
      channelId?: string;
      circleId?: string;
      messageId: string;
    },
    broadcastFn: (event: string, payload: unknown) => void,
  ): Promise<void> {
    const viciQuery = messageContent.replace(/@vici/gi, '').trim();
    if (!viciQuery) {
      broadcastFn('vici:response', {
        message_id: randomUUID(),
        content:
          'Hi! What can I help you with? Try asking me something specific about your goal.',
        is_complete: true,
      });
      return;
    }

    try {
      // Mark original message as vici request
      if (context.channelId) {
        await this.supabase.admin
          .from('cohort_messages')
          .update({ is_vici_request: true })
          .eq('message_id', context.messageId);
      } else if (context.circleId) {
        await this.supabase.admin
          .from('circle_messages')
          .update({ is_vici_request: true, vici_query: viciQuery })
          .eq('message_id', context.messageId);
      }

      // Gather user context
      const [profile, memoryContext, convContext] = await Promise.allSettled([
        this.buildUserProfile(userId),
        this.memory
          .retrieveForContext(userId, { query: viciQuery })
          .catch(() => [] as string[]),
        this.buildConversationContext(
          userId,
          context.channelId,
          context.circleId,
        ),
      ]);

      const profileData = profile.status === 'fulfilled' ? profile.value : null;
      const memoryFacts =
        memoryContext.status === 'fulfilled' ? memoryContext.value : [];
      const convText =
        convContext.status === 'fulfilled' ? convContext.value : '';
      const memoryText = Array.isArray(memoryFacts)
        ? memoryFacts.join('\n')
        : String(memoryFacts);

      const prompt = buildChatAssistPrompt({
        displayName: profileData?.displayName ?? 'User',
        domain: profileData?.domain ?? 'General',
        skillLevel: profileData?.skillLevel ?? 50,
        activeGoalTitle: profileData?.activeGoalTitle ?? 'Not set',
        currentPhaseTitle: profileData?.currentPhaseTitle ?? 'Not set',
        memoryFacts: memoryText,
        conversationContext: convText,
        viciQuery,
      });

      // Stream response
      const viciMsgId = randomUUID();
      let fullResponse = '';

      const stream = this.llm.stream({
        taskType: LlmTaskType.CHAT_ASSIST,
        userMessage: prompt,
      });

      for await (const chunk of stream) {
        fullResponse += chunk;
        broadcastFn('vici:response', {
          message_id: viciMsgId,
          content: fullResponse,
          is_complete: false,
        });
      }

      broadcastFn('vici:response', {
        message_id: viciMsgId,
        content: fullResponse,
        is_complete: true,
      });

      // Persist VICI response
      await this.persistViciResponse(context, viciMsgId, fullResponse, userId);
    } catch (err) {
      this.logger.error(
        `ViciChatService.handleViciMention failed: ${String(err)}`,
      );
      broadcastFn('vici:response', {
        message_id: randomUUID(),
        content:
          'I ran into an issue processing your question. Please try again.',
        is_complete: true,
      });
    }
  }

  private async buildUserProfile(userId: string): Promise<{
    displayName: string;
    domain: string;
    skillLevel: number;
    activeGoalTitle: string;
    currentPhaseTitle: string;
  } | null> {
    const [profileRes, goalRes] = await Promise.allSettled([
      this.supabase.admin
        .from('public_profiles')
        .select('profile_document')
        .eq('user_id', userId)
        .maybeSingle(),
      this.supabase.admin
        .from('user_goals')
        .select('title, domain, goal_phases(phase_title, phase_number)')
        .eq('user_id', userId)
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    const profile =
      profileRes.status === 'fulfilled' ? profileRes.value.data : null;
    const goal = goalRes.status === 'fulfilled' ? goalRes.value.data : null;

    const doc =
      (profile as { profile_document: Record<string, unknown> } | null)
        ?.profile_document ?? {};
    const goalRow = goal as {
      title: string;
      domain: string;
      goal_phases?: Array<{ phase_title: string; phase_number: number }>;
    } | null;

    const phases = goalRow?.goal_phases ?? [];
    const currentPhase = [...phases].sort(
      (a, b) => a.phase_number - b.phase_number,
    )[0];

    return {
      displayName: (doc['display_name'] as string) ?? 'User',
      domain: goalRow?.domain ?? (doc['domain'] as string) ?? 'General',
      skillLevel: (doc['skill_level'] as number) ?? 50,
      activeGoalTitle: goalRow?.title ?? 'No active goal',
      currentPhaseTitle: currentPhase?.phase_title ?? 'Not started',
    };
  }

  private async buildConversationContext(
    userId: string,
    channelId?: string,
    circleId?: string,
  ): Promise<string> {
    if (channelId) {
      // Cohort channel: last 10 messages from ALL participants
      const { data } = await this.supabase.admin
        .from('cohort_messages')
        .select('content, user_id, created_at')
        .eq('channel_id', channelId)
        .is('parent_id', null)
        .order('created_at', { ascending: false })
        .limit(10);

      if (!data || data.length === 0) return '';

      return (
        data as Array<{ content: string; user_id: string; created_at: string }>
      )
        .reverse()
        .map((m) => `${m.user_id === userId ? 'You' : 'Member'}: ${m.content}`)
        .join('\n');
    }

    if (circleId) {
      // Circle DM: ONLY the invoking user's messages (privacy protection)
      const { data } = await this.supabase.admin
        .from('circle_messages')
        .select('content, created_at')
        .eq('circle_id', circleId)
        .eq('user_id', userId)
        .eq('e2ee', false) // only readable plaintext
        .order('created_at', { ascending: false })
        .limit(10);

      if (!data || data.length === 0) return '';

      return (data as Array<{ content: string }>)
        .reverse()
        .map((m) => `You: ${m.content}`)
        .join('\n');
    }

    return '';
  }

  private async persistViciResponse(
    context: { channelId?: string; circleId?: string; messageId: string },
    viciMsgId: string,
    responseText: string,
    invokerUserId: string,
  ): Promise<void> {
    if (context.channelId) {
      // Get cohort_id for the channel
      const { data: channel } = await this.supabase.admin
        .from('cohort_channels')
        .select('cohort_id')
        .eq('channel_id', context.channelId)
        .maybeSingle();

      if (!channel) return;

      const cohortId = (channel as { cohort_id: string }).cohort_id;

      // Update original message with vici_response
      await this.supabase.admin
        .from('cohort_messages')
        .update({ vici_response: responseText })
        .eq('message_id', context.messageId);

      // Insert system message in channel
      await this.supabase.admin.from('cohort_messages').insert({
        message_id: viciMsgId,
        cohort_id: cohortId,
        channel_id: context.channelId,
        user_id: invokerUserId,
        content: `VICI: ${responseText}`,
        is_system: true,
      });
    } else if (context.circleId) {
      // Update original message with vici_response
      await this.supabase.admin
        .from('circle_messages')
        .update({ vici_response: responseText })
        .eq('message_id', context.messageId);

      // Insert system message in circle
      await this.supabase.admin.from('circle_messages').insert({
        message_id: viciMsgId,
        circle_id: context.circleId,
        user_id: invokerUserId,
        content: `VICI: ${responseText}`,
        is_system: true,
      });
    }
  }
}
