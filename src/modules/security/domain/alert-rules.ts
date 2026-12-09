import {
  SecurityEventType,
  type SecurityEventType as EventType,
} from '../../../infrastructure/security/security-events.js';

/** Setting keys that hold a rule's threshold. */
export type ThresholdSetting =
  | 'security.failedLoginThreshold'
  | 'security.otpFailureThreshold'
  | 'security.accessDeniedThreshold';

/** Many events for one account (or IP) within the alert window. */
export interface ThresholdRule {
  readonly kind: 'threshold';
  readonly key: string;
  readonly eventType: EventType;
  /** A setting key, or a fixed number. */
  readonly threshold: ThresholdSetting | number;
}

/** Every single event deserves a look. */
export interface InstantRule {
  readonly kind: 'instant';
  readonly key: string;
  readonly eventType: EventType;
}

export type AlertRule = ThresholdRule | InstantRule;

/**
 * When staff are alerted (PRD §28: monitoring of suspicious activity). Keys
 * match the `securityRule` notification labels and the portal's labels.
 */
export const ALERT_RULES: readonly AlertRule[] = [
  {
    kind: 'threshold',
    key: 'login-failures',
    eventType: SecurityEventType.LoginFailed,
    threshold: 'security.failedLoginThreshold',
  },
  {
    kind: 'threshold',
    key: 'otp-guessing',
    eventType: SecurityEventType.OtpFailed,
    threshold: 'security.otpFailureThreshold',
  },
  {
    kind: 'threshold',
    key: 'access-denied',
    eventType: SecurityEventType.AccessDenied,
    threshold: 'security.accessDeniedThreshold',
  },
  { kind: 'threshold', key: 'mfa-refused', eventType: SecurityEventType.MfaRefused, threshold: 5 },
  {
    kind: 'threshold',
    key: 'webhook-signature',
    eventType: SecurityEventType.WebhookSignatureInvalid,
    threshold: 10,
  },
  {
    kind: 'threshold',
    key: 'otp-locked',
    eventType: SecurityEventType.OtpLocked,
    threshold: 3,
  },
  { kind: 'instant', key: 'login-locked', eventType: SecurityEventType.LoginLocked },
  { kind: 'instant', key: 'cnic-duplicate', eventType: SecurityEventType.CnicDuplicate },
  { kind: 'instant', key: 'file-infected', eventType: SecurityEventType.FileInfected },
  { kind: 'instant', key: 'file-scan-failed', eventType: SecurityEventType.FileScanFailed },
  { kind: 'instant', key: 'audit-chain', eventType: SecurityEventType.AuditChainBroken },
];

export const ALERT_RULE_KEYS: readonly string[] = ALERT_RULES.map((rule) => rule.key);

/** Event counts for one subject (an account, or an IP when no account is known). */
export interface SubjectCount {
  readonly subject: string;
  readonly userId: string | null;
  readonly count: number;
}

/**
 * Subjects over a threshold that were not already alerted for this rule in
 * the current window. Pure, so the rule logic is testable without a database.
 */
export function subjectsToAlert(
  counts: readonly SubjectCount[],
  threshold: number,
  alreadyAlerted: ReadonlySet<string>,
): SubjectCount[] {
  return counts.filter((entry) => entry.count >= threshold && !alreadyAlerted.has(entry.subject));
}
