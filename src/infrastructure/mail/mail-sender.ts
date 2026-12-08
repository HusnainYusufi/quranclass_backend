import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, type Transporter } from 'nodemailer';
import type { Env } from '../../config/env.js';

export interface MailMessage {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html?: string;
}

/** Sends email over SMTP (Mailpit in development), or logs it with MAIL_PROVIDER=log. */
@Injectable()
export class MailSender {
  private readonly logger = new Logger(MailSender.name);
  private readonly transport: Transporter | null;
  private readonly from: string;

  constructor(config: ConfigService<Env, true>) {
    this.from = config.get('MAIL_FROM', { infer: true });
    this.transport =
      config.get('MAIL_PROVIDER', { infer: true }) === 'smtp'
        ? createTransport(withTimeouts(config.get('SMTP_URL', { infer: true })))
        : null;
  }

  /** "log" when email is only logged; otherwise whether the SMTP server accepts a connection. */
  async verify(): Promise<'log' | boolean> {
    if (!this.transport) {
      return 'log';
    }
    try {
      return await this.transport.verify();
    } catch {
      return false;
    }
  }

  async send(message: MailMessage): Promise<void> {
    if (!this.transport) {
      this.logger.log({ to: message.to, subject: message.subject }, 'Email (log provider)');
      return;
    }
    await this.transport.sendMail({ from: this.from, ...message });
  }
}

/** Adds connection, greeting and socket timeouts to an SMTP URL (nodemailer reads them from the query). */
function withTimeouts(url: string): string {
  const parsed = new URL(url);
  for (const [key, value] of [
    ['connectionTimeout', '10000'],
    ['greetingTimeout', '10000'],
    ['socketTimeout', '20000'],
  ] as const) {
    if (!parsed.searchParams.has(key)) {
      parsed.searchParams.set(key, value);
    }
  }
  return parsed.toString();
}
