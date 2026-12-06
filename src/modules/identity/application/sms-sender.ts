/** Sends SMS messages. A port: the provider (Twilio or a Pakistani gateway) is an adapter. */
export interface SmsSender {
  /** @throws UnavailableError when the provider fails. */
  send(to: string, text: string): Promise<void>;
}

export const SMS_SENDER = Symbol('SMS_SENDER');
