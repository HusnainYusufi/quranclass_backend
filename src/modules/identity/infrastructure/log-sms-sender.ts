import { Injectable, Logger } from '@nestjs/common';
import type { SmsSender } from '../application/sms-sender.js';

/** Development and test only: writes messages to the log. The env schema forbids it in production. */
@Injectable()
export class LogSmsSender implements SmsSender {
  private readonly logger = new Logger('SMS');

  send(to: string, text: string): Promise<void> {
    this.logger.log({ to }, text);
    return Promise.resolve();
  }
}
