import { Injectable } from '@nestjs/common';
import { IdentityFacade } from '../../identity/index.js';

/** Display names of staff (moderators) for monitoring views, through the identity facade. */
@Injectable()
export class StaffNames {
  constructor(private readonly identity: IdentityFacade) {}

  async of(userIds: readonly string[]): Promise<ReadonlyMap<string, string>> {
    const unique = [...new Set(userIds)];
    if (unique.length === 0) {
      return new Map();
    }
    const contacts = await this.identity.findContacts(unique);
    return new Map([...contacts].map(([id, contact]) => [id, contact.fullName]));
  }
}
