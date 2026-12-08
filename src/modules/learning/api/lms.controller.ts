import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  type Actor,
  CurrentActor,
  Permission,
  RequireAnyPermission,
} from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { Idempotent } from '../../../common/http/idempotency.js';
import type { Page } from '../../../common/http/pagination.js';
import { HifzExamUseCases } from '../application/hifz-exam.use-cases.js';
import { PlacementUseCases } from '../application/placement.use-cases.js';
import { QuranReaderUseCases } from '../application/quran-reader.use-cases.js';
import { RevisionUseCases } from '../application/revision.use-cases.js';
import { StudentInsightsQueries } from '../application/student-insights.queries.js';
import {
  bookmarkListSchema,
  bookmarkSchema,
  type BookmarkView,
  type CreateBookmarkBody,
  createBookmarkSchema,
  type CreatePlacementBody,
  createPlacementSchema,
  type CreateRevisionTrackBody,
  createRevisionTrackSchema,
  curriculumProgressSchema,
  type CurriculumProgressView,
  type HifzExamListQuery,
  hifzExamListQuerySchema,
  hifzExamPageSchema,
  hifzExamSchema,
  type HifzExamView,
  mistakeHistoryPageSchema,
  type MistakeHistoryQuery,
  mistakeHistoryQuerySchema,
  type MistakeHistoryView,
  mushafEditionListSchema,
  mushafEditionSchema,
  type MushafEditionView,
  placementListSchema,
  placementSchema,
  type PlacementView,
  type RecordHifzResultsBody,
  recordHifzResultsSchema,
  revisionDueSchema,
  revisionQuerySchema,
  revisionTrackSchema,
  type RevisionTrackView,
  revisionViewSchema,
  type RevisionView,
  type ScheduleHifzExamBody,
  scheduleHifzExamSchema,
  studentOverviewSchema,
  type StudentOverview,
  type UpdateRevisionTrackBody,
  updateRevisionTrackSchema,
  verifyEditionSchema,
} from '../learning.contracts.js';

const id = z.uuid();
const reasonSchema = z.strictObject({ reason: z.string().trim().min(3).max(1000) });
const examinerListSchema = z.object({
  items: z.array(z.object({ userId: z.uuid(), fullName: z.string() })),
});

/**
 * A learner's dashboard overview, mistake history, program progress,
 * revision schedule, placements, Hifz exams and bookmarks (PRD §13–§16).
 * Access follows the learner: the learner or guardian, their Ustad, reading staff.
 */
@ApiTags('students: learning')
@ApiBearerAuth()
@Controller('students')
export class StudentLmsController {
  constructor(
    private readonly insights: StudentInsightsQueries,
    private readonly revision: RevisionUseCases,
    private readonly placements: PlacementUseCases,
    private readonly exams: HifzExamUseCases,
    private readonly reader: QuranReaderUseCases,
  ) {}

  @Get(':id/overview')
  @ApiZodResponse(200, studentOverviewSchema)
  overview(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) studentId: string,
    @Query({ schema: revisionQuerySchema }) query: z.infer<typeof revisionQuerySchema>,
  ): Promise<StudentOverview> {
    return this.insights.overview(actor, studentId, query.tz);
  }

  @Get(':id/mistakes')
  @ApiZodResponse(200, mistakeHistoryPageSchema)
  mistakes(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) studentId: string,
    @Query({ schema: mistakeHistoryQuerySchema }) query: MistakeHistoryQuery,
  ): Promise<Page<MistakeHistoryView>> {
    return this.insights.mistakes(actor, studentId, query);
  }

  @Get(':id/curriculum-progress')
  @ApiZodResponse(200, curriculumProgressSchema)
  curriculumProgress(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) studentId: string,
  ): Promise<CurriculumProgressView> {
    return this.insights.curriculumProgress(actor, studentId);
  }

  @Get(':id/revision')
  @ApiZodResponse(200, revisionViewSchema)
  revisionSchedule(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) studentId: string,
    @Query({ schema: revisionQuerySchema }) query: z.infer<typeof revisionQuerySchema>,
  ): Promise<RevisionView> {
    return this.revision.get(actor, studentId, query.tz);
  }

  @Post(':id/revision-tracks')
  @Idempotent()
  @ApiZodResponse(201, revisionTrackSchema)
  addRevisionTrack(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) studentId: string,
    @Body({ schema: createRevisionTrackSchema }) body: CreateRevisionTrackBody,
  ): Promise<RevisionTrackView> {
    return this.revision.create(actor, studentId, body);
  }

  @Get(':id/placements')
  @ApiZodResponse(200, placementListSchema)
  listPlacements(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) studentId: string,
  ): Promise<{ items: PlacementView[] }> {
    return this.placements.list(actor, studentId);
  }

  @Post(':id/placements')
  @Idempotent()
  @ApiZodResponse(201, placementSchema)
  place(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) studentId: string,
    @Body({ schema: createPlacementSchema }) body: CreatePlacementBody,
  ): Promise<PlacementView> {
    return this.placements.create(actor, studentId, body);
  }

  @Get(':id/hifz-exams')
  @ApiZodResponse(200, z.object({ items: z.array(hifzExamSchema) }))
  hifzExams(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) studentId: string,
  ): Promise<{ items: HifzExamView[] }> {
    return this.exams.listForStudent(actor, studentId);
  }

  @Get(':id/bookmarks')
  @ApiZodResponse(200, bookmarkListSchema)
  bookmarks(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) studentId: string,
  ): Promise<{ items: BookmarkView[] }> {
    return this.reader.listBookmarks(actor, studentId);
  }

  @Post(':id/bookmarks')
  @ApiZodResponse(201, bookmarkSchema)
  addBookmark(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) studentId: string,
    @Body({ schema: createBookmarkSchema }) body: CreateBookmarkBody,
  ): Promise<BookmarkView> {
    return this.reader.addBookmark(actor, studentId, body);
  }
}

/** Changes to a revision track, and the Ustad's due list. */
@ApiTags('students: learning')
@ApiBearerAuth()
@Controller()
export class RevisionController {
  constructor(
    private readonly revision: RevisionUseCases,
    private readonly reader: QuranReaderUseCases,
  ) {}

  @Patch('revision-tracks/:id')
  @ApiZodResponse(200, revisionTrackSchema)
  update(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) trackId: string,
    @Body({ schema: updateRevisionTrackSchema }) body: UpdateRevisionTrackBody,
  ): Promise<RevisionTrackView> {
    return this.revision.update(actor, trackId, body);
  }

  /** Overdue and due-today revision across the signed-in Ustad's learners. */
  @Get('me/revision-due')
  @ApiZodResponse(200, revisionDueSchema)
  due(
    @CurrentActor() actor: Actor,
    @Query({ schema: revisionQuerySchema }) query: z.infer<typeof revisionQuerySchema>,
  ): Promise<z.infer<typeof revisionDueSchema>> {
    return this.revision.dueForUstad(actor, query.tz);
  }

  @Delete('bookmarks/:id')
  @HttpCode(204)
  async removeBookmark(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) bookmarkId: string,
  ): Promise<void> {
    await this.reader.removeBookmark(actor, bookmarkId);
  }
}

/** Results by the examiner (or a supervisor); reading by the learner side and staff. */
@ApiTags('hifz exams')
@ApiBearerAuth()
@Controller('hifz-exams')
export class HifzExamsController {
  constructor(private readonly exams: HifzExamUseCases) {}

  @Get(':id')
  @ApiZodResponse(200, hifzExamSchema)
  get(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) examId: string,
  ): Promise<HifzExamView> {
    return this.exams.get(actor, examId);
  }

  @Post(':id/results')
  @HttpCode(200)
  @ApiZodResponse(200, hifzExamSchema)
  results(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) examId: string,
    @Body({ schema: recordHifzResultsSchema }) body: RecordHifzResultsBody,
  ): Promise<HifzExamView> {
    return this.exams.recordResults(actor, examId, body);
  }
}

/** Hifz completion exam desk (PRD §15, AC-38). */
@ApiTags('admin: hifz exams')
@ApiBearerAuth()
@RequireAnyPermission(Permission.AssessmentsReview, Permission.CertificatesApprove)
@Controller('admin/hifz-exams')
export class AdminHifzExamsController {
  constructor(private readonly exams: HifzExamUseCases) {}

  @Get()
  @ApiZodResponse(200, hifzExamPageSchema)
  list(
    @Query({ schema: hifzExamListQuerySchema }) query: HifzExamListQuery,
  ): Promise<Page<HifzExamView>> {
    return this.exams.adminList(query);
  }

  @Get('examiners')
  @ApiZodResponse(200, examinerListSchema)
  examiners(): Promise<z.infer<typeof examinerListSchema>> {
    return this.exams.examiners();
  }

  @Post()
  @Idempotent()
  @ApiZodResponse(201, hifzExamSchema)
  schedule(
    @CurrentActor() actor: Actor,
    @Body({ schema: scheduleHifzExamSchema }) body: ScheduleHifzExamBody,
  ): Promise<HifzExamView> {
    return this.exams.schedule(actor, body);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @ApiZodResponse(200, hifzExamSchema)
  cancel(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) examId: string,
    @Body({ schema: reasonSchema }) body: z.infer<typeof reasonSchema>,
  ): Promise<HifzExamView> {
    return this.exams.cancel(actor, examId, body.reason);
  }
}

/** Licensed Mushaf editions: academic verification before learners see the text. */
@ApiTags('admin: quran content')
@ApiBearerAuth()
@RequireAnyPermission(Permission.CurriculumManage, Permission.AssessmentsReview)
@Controller('admin/mushaf-editions')
export class AdminMushafController {
  constructor(private readonly reader: QuranReaderUseCases) {}

  @Get()
  @ApiZodResponse(200, mushafEditionListSchema)
  list(@CurrentActor() actor: Actor): Promise<{ items: MushafEditionView[] }> {
    return this.reader.editions(actor);
  }

  @Post(':id/verify')
  @HttpCode(200)
  @RequireAnyPermission(Permission.AssessmentsReview)
  @ApiZodResponse(200, mushafEditionSchema)
  verify(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) editionId: string,
    @Body({ schema: verifyEditionSchema }) body: z.infer<typeof verifyEditionSchema>,
  ): Promise<MushafEditionView> {
    return this.reader.verify(actor, editionId, body.notes ?? null);
  }

  @Post(':id/withdraw')
  @HttpCode(200)
  @ApiZodResponse(200, mushafEditionSchema)
  withdraw(
    @CurrentActor() actor: Actor,
    @Param('id', { schema: id }) editionId: string,
    @Body({ schema: verifyEditionSchema }) body: z.infer<typeof verifyEditionSchema>,
  ): Promise<MushafEditionView> {
    return this.reader.withdraw(actor, editionId, body.notes ?? null);
  }
}
