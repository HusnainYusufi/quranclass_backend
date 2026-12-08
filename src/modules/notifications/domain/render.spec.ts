import { describe, expect, it } from 'vitest';
import { formatDuration, lookupLabel } from './labels.js';
import { buildEmail, buildSms, formatMoney, interpolate, renderTemplate } from './render.js';
import { TEMPLATES } from './templates.js';

const en = { locale: 'en' as const, timeZone: 'Asia/Karachi' };
const ur = { locale: 'ur' as const, timeZone: 'Asia/Karachi' };

describe('notification rendering', () => {
  it('formats instants in the recipient time zone', () => {
    const text = interpolate('At {startsAt}', { startsAt: '2026-12-07T13:00:00.000Z' }, en);
    expect(text).toContain('6:00');
    expect(text).toContain('7');
  });

  it('formats minor units as money', () => {
    expect(formatMoney(600_000, 'PKR', 'en')).toMatch(/6,000/);
    expect(formatMoney(600_050, 'PKR', 'en')).toMatch(/6,000\.50/);
    expect(interpolate('{totalMinor}', { totalMinor: 150_000, currency: 'PKR' }, en)).toMatch(
      /1,500/,
    );
  });

  it('renders labels, durations and unknown keys safely', () => {
    expect(interpolate('{status:missedLearner}', { status: 'USTAD_NO_SHOW' }, en)).toContain(
      'replacement',
    );
    expect(interpolate('{status:missedUstad}', { status: 'WHATEVER' }, en)).toBe(
      'The class did not take place as planned.',
    );
    expect(interpolate('in {minutes:duration}', { minutes: 1440 }, en)).toBe('in 24 hours');
    expect(interpolate('Hello {missing} there', {}, en)).toBe('Hello there');
    expect(formatDuration(30, 'ur')).toBe('30 منٹ');
    expect(formatDuration(60, 'ur')).toBe('1 گھنٹہ');
    expect(lookupLabel('ticketCategory', 'CHILD_SAFETY', 'ur')).toBe('بچوں کا تحفظ');
  });

  it('renders every template in both languages without leftover placeholders', () => {
    const data = {
      recipientName: 'Ali',
      teacherName: 'Ustad Ahmad',
      studentName: 'Fatima',
      reason: 'Schedule',
      startsAt: '2026-12-07T13:00:00.000Z',
      scheduledAt: '2026-12-07T13:00:00.000Z',
      dueAt: '2026-12-08T13:00:00.000Z',
      totalMinor: 600_000,
      amountMinor: 100_000,
      refundMinor: 0,
      currency: 'PKR',
      status: 'STUDENT_NO_SHOW',
      ticketNumber: 'TKT-000001',
      subject: 'Help',
      category: 'GENERAL',
      minutes: 30,
    };
    for (const template of Object.values(TEMPLATES)) {
      for (const context of [en, ur]) {
        const rendered = renderTemplate(template, data, context);
        expect(rendered.title).not.toMatch(/[{}]/);
        expect(rendered.body).not.toMatch(/[{}]/);
        expect(rendered.title.length).toBeGreaterThan(0);
      }
      expect(template.channels).toContain('IN_APP');
    }
  });

  it('builds escaped emails with the right direction, and short SMS', () => {
    const email = buildEmail(
      { title: 'Hi <b>', body: 'Body & more' },
      'https://app.example/ur/app',
      'ur',
    );
    expect(email.html).toContain('dir="rtl"');
    expect(email.html).toContain('Hi &lt;b&gt;');
    expect(email.text).toContain('https://app.example/ur/app');
    const sms = buildSms({ title: 'T', body: 'x'.repeat(500) }, 'en');
    expect(sms.length).toBeLessThanOrEqual(320);
    expect(sms.startsWith('Quran Class: T.')).toBe(true);
  });

  it('keeps the settings footer out of invitations to people without an account', () => {
    const invite = buildEmail({ title: 'T', body: 'B' }, null, 'en', 'invitation');
    expect(invite.text).not.toMatch(/settings/i);
    expect(invite.text).toContain('guardian');
    expect(buildEmail({ title: 'T', body: 'B' }, null, 'en').text).toMatch(/account settings/);
  });
});
