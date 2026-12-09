import { Injectable } from '@nestjs/common';
import type { Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { CmsFacade, type PublishedPage } from '../../cms/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { policyFromTerms, resolvePolicy } from '../domain/agreement-policy.js';
import {
  AGREEMENT_DOCUMENT_SLUG,
  type AgreementDocument,
  type AgreementDocumentText,
  type AgreementInput,
  type AgreementPolicy,
  type AgreementTerms,
  buildAgreementTerms,
} from '../domain/agreement-terms.js';
import { BookingRepository } from '../infrastructure/booking.repository.js';

export type AgreementContent = Omit<AgreementInput, 'version' | 'policy' | 'document'>;

/**
 * Builds booking agreements (PRD §8, AC-11) and reads their rules back
 * (PRD §20). One place for the version, the policy settings and the
 * published wording, so a preview shows exactly what acceptance stores.
 */
@Injectable()
export class AgreementTermsService {
  constructor(
    private readonly settings: SettingsFacade,
    private readonly cms: CmsFacade,
    private readonly repository: BookingRepository,
  ) {}

  /** The policy new agreements carry, from current settings. */
  async currentPolicy(): Promise<AgreementPolicy> {
    const [noticeHours, feeBasisPoints, graceMinutes, noShowPays] = await Promise.all([
      this.settings.get('cancellation.noticeHours'),
      this.settings.get('cancellation.feeBasisPoints'),
      this.settings.get('attendance.graceMinutes'),
      this.settings.get('attendance.studentNoShowPaysTeacher'),
    ]);
    return {
      cancellationNoticeHours: noticeHours,
      cancellationFeeBasisPoints: feeBasisPoints,
      rescheduleNoticeHours: noticeHours,
      graceMinutes,
      studentNoShowPaysTeacher: noShowPays,
    };
  }

  /** The agreement wording published for this version, per locale. */
  async currentDocument(version: string): Promise<AgreementDocument> {
    const [en, ur] = await Promise.all([
      this.cms.publishedPage(AGREEMENT_DOCUMENT_SLUG, 'en'),
      this.cms.publishedPage(AGREEMENT_DOCUMENT_SLUG, 'ur'),
    ]);
    return { slug: AGREEMENT_DOCUMENT_SLUG, version, en: toText(en), ur: toText(ur) };
  }

  /** Terms for a new agreement or a preview, with today's version, policy and wording. */
  async build(content: AgreementContent): Promise<{ version: string; terms: AgreementTerms }> {
    const version = await this.settings.get('legal.bookingAgreementVersion');
    const [policy, document] = await Promise.all([
      this.currentPolicy(),
      this.currentDocument(version),
    ]);
    return { version, terms: buildAgreementTerms({ ...content, version, policy, document }) };
  }

  /**
   * The rules a booking accepted: its agreement snapshot first, current
   * settings only where the snapshot has no value (bookings without an
   * agreement, or older snapshots).
   */
  async forBooking(bookingId: string, tx?: Tx): Promise<AgreementPolicy> {
    const [agreement, defaults] = await Promise.all([
      this.repository.findAgreementByBooking(bookingId, tx),
      this.currentPolicy(),
    ]);
    return resolvePolicy(policyFromTerms(agreement?.terms), defaults);
  }
}

function toText(page: PublishedPage | null): AgreementDocumentText | null {
  return page
    ? {
        title: page.title,
        body: page.body,
        publishedAt: page.publishedAt?.toISOString() ?? null,
        updatedAt: page.updatedAt.toISOString(),
      }
    : null;
}
