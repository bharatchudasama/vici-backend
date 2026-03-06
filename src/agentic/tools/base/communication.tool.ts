import { Injectable } from '@nestjs/common';
import { EmailService } from '../../../email/email.service.js';
import { AgentToolProvider, tagTool } from '../agent-tool.decorator.js';
import {
  artifactResult,
  textResult,
  errorResult,
} from '../agent-tool.types.js';
import type { AgentTool } from '../agent-tool.types.js';
import type {
  AgentArtifact,
  AgentContext,
} from '../../interfaces/agentic.interface.js';
import { randomUUID } from 'crypto';

@Injectable()
@AgentToolProvider({ category: 'communication', optional: true })
export class CommunicationTool {
  constructor(private readonly emailService: EmailService) {}

  getTools(): AgentTool[] {
    return [
      tagTool(this.draftEmailTool(), {
        category: 'communication',
        optional: true,
      }),
      tagTool(this.sendEmailTool(), {
        category: 'communication',
        optional: true,
      }),
    ];
  }

  private draftEmailTool(): AgentTool {
    return {
      name: 'draft_email',
      description:
        'Draft an email for user review — REVERSIBLE. Creates an artifact with the email content. ' +
        'The email is NOT sent. Use send_email (non-reversible) after user approves.',
      inputSchema: {
        type: 'object',
        properties: {
          to: { type: 'string', description: 'Recipient email address' },
          subject: { type: 'string', description: 'Email subject line' },
          body: {
            type: 'string',
            description: 'Email body (plain text or markdown)',
          },
          tone: {
            type: 'string',
            enum: ['professional', 'friendly', 'formal', 'casual'],
            description: 'Email tone (default: professional)',
          },
        },
        required: ['to', 'subject', 'body'],
      },
      riskTier: 1,
      requiresPermission: 'email_enabled',
      async execute(_toolCallId, params) {
        const artifact: AgentArtifact = {
          id: randomUUID(),
          type: 'email_draft',
          title: `Email: ${params['subject'] as string}`,
          content: params['body'] as string,
          metadata: {
            to: params['to'],
            subject: params['subject'],
            tone: params['tone'] ?? 'professional',
          },
          created_at: new Date().toISOString(),
        };

        return artifactResult(
          artifact,
          `Email draft created:\nTo: ${params['to'] as string}\nSubject: ${params['subject'] as string}\n\nThe email has been drafted for your review. Use send_email to send it after approval.`,
        );
      },
    };
  }

  private sendEmailTool(): AgentTool {
    const emailService = this.emailService;
    return {
      name: 'send_email',
      description:
        'Send an email to the specified recipient. Use when the user wants to actually deliver an email. ' +
        'Consider using draft_email first for user review if the content is important.',
      inputSchema: {
        type: 'object',
        properties: {
          to: { type: 'string', description: 'Recipient email address' },
          subject: { type: 'string', description: 'Email subject line' },
          body_text: { type: 'string', description: 'Plain text email body' },
          body_html: {
            type: 'string',
            description: 'HTML email body (optional)',
          },
        },
        required: ['to', 'subject', 'body_text'],
      },
      riskTier: 2, // triggers guardrail → suspension
      requiresPermission: 'email_enabled',
      async execute(
        _toolCallId: string,
        params: Record<string, unknown>,
        context: AgentContext,
      ) {
        try {
          const emailOptions = {
            to: params['to'] as string,
            subject: params['subject'] as string,
            text: params['body_text'] as string,
            html: params['body_html'] as string | undefined,
          };
          if (context.agentEmailHandle) {
            await emailService.sendEmailAs(
              context.agentEmailHandle,
              emailOptions,
            );
          } else {
            await emailService.sendEmail(emailOptions);
          }
          const fromAddr = context.agentEmailHandle
            ? `${context.agentEmailHandle}@assistant.vici.to`
            : 'assistant@assistant.vici.to';
          return textResult(
            `Email sent from ${fromAddr} to ${params['to'] as string}: "${params['subject'] as string}"`,
          );
        } catch (err) {
          return errorResult(`send_email failed: ${(err as Error).message}`);
        }
      },
    };
  }
}
