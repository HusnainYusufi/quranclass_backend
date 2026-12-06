import { InvalidStateError } from '../../../common/errors/domain-error.js';
import { TeacherStatus } from '../../../generated/prisma/enums.js';

export type TeacherAction = 'suspend' | 'reinstate' | 'deactivate';

/** @throws InvalidStateError when the action is not allowed. */
export function planTeacherTransition(
  current: TeacherStatus,
  action: TeacherAction,
  agreementAccepted: boolean,
): TeacherStatus {
  const T = TeacherStatus;
  const allowed: Record<TeacherAction, readonly TeacherStatus[]> = {
    suspend: [T.PENDING_AGREEMENT, T.ACTIVE],
    reinstate: [T.SUSPENDED],
    deactivate: [T.PENDING_AGREEMENT, T.ACTIVE, T.SUSPENDED],
  };
  if (!allowed[action].includes(current)) {
    throw new InvalidStateError(
      'teacher-transition-not-allowed',
      `An Ustad who is ${current} cannot be ${action}d.`,
      { from: current, action },
    );
  }
  switch (action) {
    case 'suspend':
      return T.SUSPENDED;
    case 'deactivate':
      return T.DEACTIVATED;
    case 'reinstate':
      return agreementAccepted ? T.ACTIVE : T.PENDING_AGREEMENT;
  }
}
