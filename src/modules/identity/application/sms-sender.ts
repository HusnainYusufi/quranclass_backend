/** What the provider returned for one accepted message. */
export interface SmsReceipt {
  /** Provider message ID (Twilio "SM..."), used to match delivery-status callbacks. */
  readonly providerRef: string | null;
}

/** Sends SMS messages. A port: the provider (Twilio or a Pakistani gateway) is an adapter. */
export interface SmsSender {
  /**
   * Sends one message. Unicode (Urdu) text is fine: providers switch to UCS-2.
   * @throws InvalidInputError (`phone-not-reachable`) when the number cannot receive SMS.
   * @throws UnavailableError when the provider fails; the caller may retry.
   */
  send(to: string, text: string): Promise<SmsReceipt>;
}

export const SMS_SENDER = Symbol('SMS_SENDER');
