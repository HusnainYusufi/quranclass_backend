import { describe, expect, it } from 'vitest';
import type { NotificationChannel } from '../../../generated/prisma/enums.js';
import { planChannels } from './delivery-policy.js';
import { applyOverrides, sampleData, unknownPlaceholders } from './template-overrides.js';
import type { TemplateDefinition } from './templates.js';

const ALL: ReadonlySet<NotificationChannel> = new Set([
  'IN_APP',
  'EMAIL',
  'SMS',
  'PUSH',
  'WHATSAPP',
]);
const none = new Set<NotificationChannel>();

describe('planChannels', () => {
  it('adds push to email messages only for users with a subscribed browser', () => {
    const base = { disabled: none, enabled: none, available: ALL };
    expect(planChannels(['IN_APP', 'EMAIL'], { ...base, hasPush: true })).toEqual([
      'IN_APP',
      'EMAIL',
      'PUSH',
    ]);
    expect(planChannels(['IN_APP', 'EMAIL'], { ...base, hasPush: false })).toEqual([
      'IN_APP',
      'EMAIL',
    ]);
    expect(planChannels(['IN_APP'], { ...base, hasPush: true })).toEqual(['IN_APP']);
  });

  it('sends WhatsApp only to users who opted in', () => {
    const urgent: NotificationChannel[] = ['IN_APP', 'EMAIL', 'SMS'];
    const context = { disabled: none, available: ALL, hasPush: false };
    expect(planChannels(urgent, { ...context, enabled: none })).not.toContain('WHATSAPP');
    expect(planChannels(urgent, { ...context, enabled: new Set(['WHATSAPP']) })).toContain(
      'WHATSAPP',
    );
  });

  it('respects turned-off and unavailable channels but never drops in-app', () => {
    const context = {
      disabled: new Set<NotificationChannel>(['IN_APP', 'EMAIL']),
      enabled: new Set<NotificationChannel>(['WHATSAPP']),
      available: new Set<NotificationChannel>(['IN_APP', 'EMAIL', 'SMS']),
      hasPush: true,
    };
    expect(planChannels(['IN_APP', 'EMAIL', 'SMS'], context)).toEqual(['IN_APP', 'SMS']);
  });
});

const template: TemplateDefinition = {
  channels: ['IN_APP', 'EMAIL'],
  en: { title: 'Class at {startsAt}', body: 'Pay {amountMinor} for {status:missedLearner}.' },
  ur: { title: 'کلاس {startsAt}', body: 'ادائیگی {amountMinor}' },
};

describe('template overrides', () => {
  it('refuses placeholders the template does not provide', () => {
    expect(
      unknownPlaceholders({ title: 'Hi {recipientName}', body: 'At {startsAt}' }, template),
    ).toEqual([]);
    expect(unknownPlaceholders({ title: 'Hi {name}', body: '{startsAt:x}' }, template)).toEqual([
      '{name}',
      '{startsAt:x}',
    ]);
  });

  it('lays staff text over one language and keeps the other', () => {
    const merged = applyOverrides(template, { ur: { title: 'نیا', body: 'متن' } });
    expect(merged.en).toBe(template.en);
    expect(merged.ur).toEqual({ title: 'نیا', body: 'متن' });
    expect(applyOverrides(template, undefined)).toBe(template);
  });

  it('builds realistic sample data for previews', () => {
    const data = sampleData(template, new Date('2026-12-08T00:00:00Z'));
    expect(data['startsAt']).toBe('2026-12-09T00:00:00.000Z');
    expect(data['amountMinor']).toBe(250_000);
    expect(data['status']).toBe('STUDENT_NO_SHOW');
    expect(data['recipientName']).toBeTruthy();
  });
});
