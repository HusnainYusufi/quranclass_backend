import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { REQUIRED_PERMISSIONS } from '../../../common/auth/decorators.js';
import { Permission } from '../../../common/auth/permissions.js';
import { AdminChangeRequestsController } from './admin-change-requests.controller.js';

/** Change-request files can be CNIC images: opening one needs the documents permission too. */

const reflector = new Reflector();
const required = (handler: keyof AdminChangeRequestsController) =>
  reflector.getAllAndOverride<Permission[]>(REQUIRED_PERMISSIONS, [
    AdminChangeRequestsController.prototype[handler] as () => unknown,
    AdminChangeRequestsController,
  ]);

describe('AdminChangeRequestsController permissions', () => {
  it('requires teacher_documents.read to open a file', () => {
    expect(required('fileUrl')).toEqual([
      Permission.TeachersApprove,
      Permission.TeacherDocumentsRead,
    ]);
  });

  it('keeps teachers.approve alone for reading and deciding requests', () => {
    expect(required('list')).toEqual([Permission.TeachersApprove]);
    expect(required('approve')).toEqual([Permission.TeachersApprove]);
  });
});
