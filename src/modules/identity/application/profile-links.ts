import { Injectable } from '@nestjs/common';

/** The profiles other modules keep for one user. */
export interface ProfileLinks {
  /** The user's own learner profile, if any. */
  studentProfileId: string | null;
  /** Learner profiles the user guards: a parent's children. */
  guardedStudentIds: string[];
  /** The user's Ustad profile, if any. */
  teacherProfileId: string | null;
  /** Guardian confirmation state of the user's own learner profile, if any (PRD §5). */
  guardianConsent: 'NOT_REQUIRED' | 'PENDING' | 'GRANTED' | 'DECLINED' | null;
}

/** Answers the links one module owns; fields it does not own are left out. */
export type ProfileLinkSource = (userId: string) => Promise<Partial<ProfileLinks>>;

/**
 * Port: students and teachers depend on identity, so identity cannot call them.
 * They register a source at start-up and identity reads profile links here.
 */
@Injectable()
export class ProfileLinksRegistry {
  private readonly sources = new Map<string, ProfileLinkSource>();

  register(name: string, source: ProfileLinkSource): void {
    this.sources.set(name, source);
  }

  async forUser(userId: string): Promise<ProfileLinks> {
    const parts = await Promise.all([...this.sources.values()].map((source) => source(userId)));
    const links: ProfileLinks = {
      studentProfileId: null,
      guardedStudentIds: [],
      teacherProfileId: null,
      guardianConsent: null,
    };
    for (const part of parts) {
      Object.assign(links, part);
    }
    return links;
  }
}
