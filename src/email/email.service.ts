import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';

export interface SendEmailOptions {
  to: string | string[];
  subject: string;
  text: string;
  html?: string;
  from?: string;
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly resend: Resend;
  private readonly fromEmail: string;

  constructor(private readonly config: ConfigService) {
    const apiKey = this.config.get<string>('RESEND_API_KEY') ?? '';
    this.fromEmail =
      this.config.get<string>('RESEND_FROM_EMAIL') ??
      'VICI <onboarding@resend.dev>';
    this.resend = new Resend(apiKey);
  }

  async sendEmail(options: SendEmailOptions): Promise<{ id: string }> {
    const from = options.from ?? this.fromEmail;

    const { data, error } = await this.resend.emails.send({
      from,
      to: Array.isArray(options.to) ? options.to : [options.to],
      subject: options.subject,
      text: options.text,
      html: options.html,
    });

    if (error || !data) {
      this.logger.error('Failed to send email', error);
      throw new Error(
        `Email send failed: ${(error as { message?: string } | null)?.message ?? 'Unknown error'}`,
      );
    }

    this.logger.log(`Email sent: id=${data.id} to=${String(options.to)}`);
    return { id: data.id };
  }
}
