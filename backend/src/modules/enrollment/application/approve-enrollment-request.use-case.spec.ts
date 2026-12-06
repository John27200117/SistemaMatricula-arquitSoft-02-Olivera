
import { jest } from '@jest/globals';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../../../generated/prisma/client.js';
import { ApproveEnrollmentRequestUseCase } from './approve-enrollment-request.use-case.js';

const asyncMock = () => jest.fn<(...args: any[]) => Promise<any>>();

describe('ApproveEnrollmentRequestUseCase', () => {
  let useCase: ApproveEnrollmentRequestUseCase;
  let prismaMock: any;

  it('rejects ratification approval without a linked student', async () => {
    prismaMock.enrollmentRequest.findUnique.mockResolvedValue({
      id: 'request-test-id',
      requestKind: 'RATIFICATION',
      studentId: null,
      periodId: 'period-test-id',
      vacancyId: 'vacancy-test-id',
      status: 'EN_REVISION',
    });

    await expect(
      useCase.execute('request-test-id', { actorUserId: 'admin-test-id' }),
    ).rejects.toThrow(ConflictException);

    expect(prismaMock.vacancy.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.enrollmentRequest.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.enrollment.create).not.toHaveBeenCalled();
  });

  it('approves NEW_STUDENT with the selected declared identity document', async () => {
    prismaMock.enrollmentRequest.findUnique.mockResolvedValue({
      id: 'request-test-id',
      requestKind: 'NEW_STUDENT',
      studentId: null,
      submittedByUserId: 'guardian-test-id',
      periodId: 'period-test-id',
      vacancyId: 'vacancy-test-id',
      requirementSetId: 'requirement-set-test-id',
      status: 'EN_REVISION',
    });
    prismaMock.enrollmentRequestApplicant.findUnique.mockResolvedValue({
      submittedData: {
        givenNames: 'Postulante',
        paternalSurname: 'Pérez',
        documentType: 'CE',
        documentNumber: 'OLD-123',
        identityDocuments: [
          { documentType: 'DNI', documentNumber: '12345678' },
          { documentType: 'CE', documentNumber: 'CE-123' },
        ],
        disability: { declared: true },
        changeHistory: [{ field: 'paternalSurname', previousValue: 'Lopez', newValue: 'Pérez' }],
      },
    });
    prismaMock.vacancy.findFirst.mockResolvedValue({
      id: 'vacancy-test-id', periodId: 'period-test-id', capacity: 30, occupiedCount: 10,
    });
    prismaMock.enrollmentRequest.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.vacancy.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.enrollment.create.mockResolvedValue({ id: 'enrollment-test-id' });
    prismaMock.requestReview.create.mockResolvedValue({ id: 'review-test-id', action: 'APROBADA' });

    const result = await useCase.execute(
      'request-test-id',
      { actorUserId: 'admin-test-id' },
      { documentType: 'ce', documentNumber: ' ce-123 ' },
    );

    expect(result.currentStatus).toBe('APROBADA');
    expect(prismaMock.student.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        givenNames: 'Postulante', paternalSurname: 'Pérez',
        documentType: 'CE', documentNumber: 'CE-123',
      }),
    });
    expect(prismaMock.student.create.mock.calls[0]![0].data).not.toHaveProperty('disability');
    expect(prismaMock.student.create.mock.calls[0]![0].data).not.toHaveProperty('changeHistory');
    expect(prismaMock.guardianStudent.create).toHaveBeenCalledWith({
      data: { guardianUserId: 'guardian-test-id', studentId: 'student-new-id' },
    });
    expect(prismaMock.enrollmentRequest.updateMany).toHaveBeenCalledWith({
      where: { id: 'request-test-id', requestKind: 'NEW_STUDENT', studentId: null, status: 'EN_REVISION' },
      data: { studentId: 'student-new-id', status: 'APROBADA' },
    });
    expect(prismaMock.enrollment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ studentId: 'student-new-id', periodId: 'period-test-id' }),
    });
    expect(prismaMock.vacancy.updateMany).toHaveBeenCalled();
    expect(prismaMock.requestReview.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ actorUserId: 'admin-test-id', action: 'APROBADA' }),
    });
  });

  it('allows the same document number when the declared document type differs', async () => {
    configureNewStudent({
      identityDocuments: [
        { documentType: 'DNI', documentNumber: '123 45-6' },
        { documentType: 'CE', documentNumber: '123 45-6' },
      ],
    });

    await useCase.execute(
      'request-test-id',
      { actorUserId: 'admin-test-id' },
      { documentType: 'CE', documentNumber: '123 45-6' },
    );

    expect(prismaMock.student.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ documentType: 'CE', documentNumber: '123 45-6' }),
    });
  });

  it('stores identity using the approved outer-space and uppercase normalization', async () => {
    configureNewStudent({
      identityDocuments: [{ documentType: ' dni ', documentNumber: ' ab 12-x ' }],
    });

    await useCase.execute(
      'request-test-id',
      { actorUserId: 'admin-test-id' },
      { documentType: 'DNI', documentNumber: 'AB 12-X' },
    );

    expect(prismaMock.student.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ documentType: 'DNI', documentNumber: 'AB 12-X' }),
    });
  });

  it('maps the database unique identity conflict to a controlled HTTP 409', async () => {
    configureNewStudent();
    prismaMock.student.create.mockRejectedValueOnce({
      code: 'P2002',
      meta: { target: 'student_document_identity_normalized_uq' },
    });

    try {
      await useCase.execute(
        'request-test-id',
        { actorUserId: 'admin-test-id' },
        { documentType: 'DNI', documentNumber: '12345678' },
      );
      throw new Error('Expected conflict');
    } catch (error) {
      expect(error).toBeInstanceOf(ConflictException);
      expect((error as ConflictException).getStatus()).toBe(409);
      expect((error as ConflictException).getResponse()).toMatchObject({
        code: 'STUDENT_IDENTITY_DUPLICATE',
      });
    }

    expect(prismaMock.guardianStudent.create).not.toHaveBeenCalled();
    expect(prismaMock.enrollment.create).not.toHaveBeenCalled();
    expect(prismaMock.vacancy.updateMany).not.toHaveBeenCalled();
  });

  beforeEach(() => {
    prismaMock = {
      $queryRaw: asyncMock()
        .mockResolvedValueOnce([{ id: 'request-test-id' }])
        .mockResolvedValueOnce([{ id: 'request-test-id' }])
        .mockResolvedValueOnce([{ locked: 1 }])
        .mockResolvedValueOnce([]),
      enrollmentRequest: {
        findUnique: jest.fn(),
        updateMany: jest.fn(),
      },
      vacancy: {
        findFirst: jest.fn(),
        updateMany: jest.fn(),
      },
      enrollment: {
        create: jest.fn(),
      },
      student: {
        create: asyncMock().mockResolvedValue({ id: 'student-new-id' }),
      },
      guardianStudent: {
        create: jest.fn(),
      },
      enrollmentRequestApplicant: {
        findUnique: asyncMock().mockResolvedValue({
          submittedData: {
            givenNames: 'Postulante',
            identityDocuments: [{ documentType: 'DNI', documentNumber: '12345678' }],
          },
        }),
      },
      requirementSet: {
        findUnique: asyncMock().mockResolvedValue({
          id: 'requirement-set-test-id',
          academicPeriodId: 'period-test-id',
          status: 'PUBLISHED',
          items: [],
        }),
      },
      academicPeriod: {
        findUnique: asyncMock().mockResolvedValue({ academicYear: 2026 }),
      },
      disabilityPriorityPolicy: {
        findUnique: asyncMock().mockResolvedValue({ enabled: false }),
      },
      grade: {
        findUnique: asyncMock().mockResolvedValue({ sortOrder: 2, educationLevel: { code: 'PRIMARIA' } }),
      },
      requestDocument: {
        findMany: asyncMock().mockResolvedValue([]),
      },
      enrollmentRequestAssessment: {
        findMany: asyncMock().mockResolvedValue([]),
      },
      requestReview: {
        create: jest.fn(),
      },
      $transaction: jest.fn(),
    };

    prismaMock.$transaction.mockImplementation(
      async (callback: any) => callback(prismaMock),
    );

    useCase = new ApproveEnrollmentRequestUseCase(prismaMock);
  });

  function configureNewStudent(data?: any) {
    prismaMock.enrollmentRequest.findUnique.mockResolvedValue({
      id: 'request-test-id',
      requestKind: 'NEW_STUDENT',
      studentId: null,
      submittedByUserId: 'guardian-test-id',
      periodId: 'period-test-id',
      gradeId: 'grade-test-id',
      vacancyId: 'vacancy-test-id',
      requirementSetId: 'requirement-set-test-id',
      status: 'EN_REVISION',
    });
    prismaMock.enrollmentRequestApplicant.findUnique.mockResolvedValue({
      submittedData: data ?? {
        givenNames: 'Postulante',
        identityDocuments: [{ documentType: 'DNI', documentNumber: '12345678' }],
      },
    });
    prismaMock.vacancy.findFirst.mockResolvedValue({
      id: 'vacancy-test-id', periodId: 'period-test-id', gradeId: 'grade-test-id', sectionId: 'section-test-id', capacity: 30, occupiedCount: 10,
    });
    prismaMock.enrollmentRequest.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.vacancy.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.enrollment.create.mockResolvedValue({ id: 'enrollment-test-id' });
    prismaMock.requestReview.create.mockResolvedValue({ id: 'review-test-id', action: 'APROBADA' });
  }

  function configureRatification() {
    prismaMock.enrollmentRequest.findUnique.mockResolvedValue({
      id: 'request-test-id',
      requestKind: 'RATIFICATION',
      studentId: 'existing-student-id',
      submittedByUserId: 'guardian-test-id',
      periodId: 'period-test-id',
      gradeId: 'grade-test-id',
      vacancyId: 'vacancy-test-id',
      requirementSetId: 'requirement-set-test-id',
      status: 'EN_REVISION',
    });
    prismaMock.vacancy.findFirst.mockResolvedValue({
      id: 'vacancy-test-id', periodId: 'period-test-id', gradeId: 'grade-test-id', sectionId: 'section-test-id', capacity: 30, occupiedCount: 10,
    });
    prismaMock.enrollmentRequest.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.vacancy.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.enrollment.create.mockResolvedValue({ id: 'enrollment-test-id' });
    prismaMock.requestReview.create.mockResolvedValue({ id: 'review-test-id', action: 'APROBADA' });
  }

  it('rejects an administrator-selected document that was not declared', async () => {
    configureNewStudent({ identityDocuments: [{ documentType: 'DNI', documentNumber: '12345678' }] });
    await expect(useCase.execute(
      'request-test-id', { actorUserId: 'admin-test-id' },
      { documentType: 'DNI', documentNumber: '99999999' },
    )).rejects.toThrow(BadRequestException);
    expect(prismaMock.student.create).not.toHaveBeenCalled();
    expect(prismaMock.enrollmentRequest.updateMany).not.toHaveBeenCalled();
  });

  it('blocks a normalized duplicate before any creation or vacancy update', async () => {
    configureNewStudent();
    prismaMock.$queryRaw
      .mockReset()
      .mockResolvedValueOnce([{ id: 'request-test-id' }])
      .mockResolvedValueOnce([{ id: 'request-test-id' }])
      .mockResolvedValueOnce([{ locked: 1 }])
      .mockResolvedValueOnce([{ id: 'existing-student-id' }]);

    await expect(useCase.execute(
      'request-test-id', { actorUserId: 'admin-test-id' },
      { documentType: ' dni ', documentNumber: '12345678' },
    )).rejects.toMatchObject({ status: 409 });

    expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(4);
    expect(prismaMock.$queryRaw.mock.calls[2]![0].sql).toContain('pg_advisory_xact_lock');
    expect(prismaMock.student.create).not.toHaveBeenCalled();
    expect(prismaMock.guardianStudent.create).not.toHaveBeenCalled();
    expect(prismaMock.enrollmentRequest.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.enrollment.create).not.toHaveBeenCalled();
    expect(prismaMock.vacancy.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.requestReview.create).not.toHaveBeenCalled();
  });

  it('blocks approval without an eligible document and identifies pending requirements', async () => {
    configureNewStudent();
    prismaMock.requirementSet.findUnique.mockResolvedValue({
      id: 'requirement-set-test-id', academicPeriodId: 'period-test-id', status: 'PUBLISHED',
      items: [{ id: 'required-item-id', name: 'Documento obligatorio' }],
    });

    const error = await useCase.execute(
      'request-test-id', { actorUserId: 'admin-test-id' },
      { documentType: 'DNI', documentNumber: '12345678' },
    ).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ConflictException);
    if (!(error instanceof ConflictException)) throw error;
    expect(error.getResponse()).toMatchObject({
      code: 'REQUIRED_DOCUMENTS_INCOMPLETE',
      pendingRequirements: [{ requirementSetItemId: 'required-item-id', name: 'Documento obligatorio' }],
    });
    expect(prismaMock.requestDocument.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        requestId: 'request-test-id',
        requirementSetId: 'requirement-set-test-id',
        requirementSetItemId: { in: ['required-item-id'] },
        nextVersion: { is: null },
        confirmedAt: { not: null },
        availabilityStatus: 'AVAILABLE',
      }),
      select: expect.objectContaining({
        reviews: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 1,
          select: { decision: true, verifiedEvidenceTypeCode: true },
        },
      }),
    }));
    expect(prismaMock.student.create).not.toHaveBeenCalled();
    expect(prismaMock.enrollmentRequest.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.vacancy.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.enrollment.create).not.toHaveBeenCalled();
  });

  it('allows NEW_STUDENT approval when every mandatory item has an approved current document', async () => {
    configureNewStudent();
    prismaMock.requirementSet.findUnique.mockResolvedValue({
      id: 'requirement-set-test-id', academicPeriodId: 'period-test-id', status: 'PUBLISHED',
      items: [{ id: 'required-item-id', name: 'Documento obligatorio' }],
    });
    prismaMock.requestDocument.findMany.mockResolvedValue([{
      requirementSetItemId: 'required-item-id', reviews: [{ decision: 'APPROVED' }],
    }]);

    const result = await useCase.execute(
      'request-test-id', { actorUserId: 'admin-test-id' },
      { documentType: 'DNI', documentNumber: '12345678' },
    );
    expect(result.currentStatus).toBe('APROBADA');
    expect(prismaMock.student.create).toHaveBeenCalledTimes(1);
  });

  it('requires the same approved documents for RATIFICATION', async () => {
    configureRatification();
    prismaMock.requirementSet.findUnique.mockResolvedValue({
      id: 'requirement-set-test-id', academicPeriodId: 'period-test-id', status: 'PUBLISHED',
      items: [{ id: 'required-item-id', name: 'Documento obligatorio' }],
    });
    prismaMock.requestDocument.findMany.mockResolvedValue([{
      requirementSetItemId: 'required-item-id', reviews: [{ decision: 'APPROVED' }],
    }]);

    const result = await useCase.execute('request-test-id', { actorUserId: 'admin-test-id' });
    expect(result.currentStatus).toBe('APROBADA');
    expect(prismaMock.student.create).not.toHaveBeenCalled();
    expect(prismaMock.requestDocument.findMany).toHaveBeenCalled();
  });

  it.each([
    'unconfirmed',
    'UNKNOWN availability',
    'MISSING availability',
    'OBSERVED latest review',
    'no review',
  ])('rejects approval if the required document is %s', async (condition) => {
    configureNewStudent();
    prismaMock.requirementSet.findUnique.mockResolvedValue({
      id: 'requirement-set-test-id', academicPeriodId: 'period-test-id', status: 'PUBLISHED',
      items: [{ id: 'required-item-id', name: 'Documento obligatorio' }],
    });
    const failsBeforeReview = condition === 'unconfirmed' || condition.includes('availability');
    prismaMock.requestDocument.findMany.mockResolvedValue(failsBeforeReview ? [] : [{
      requirementSetItemId: 'required-item-id',
      reviews: condition === 'OBSERVED latest review' ? [{ decision: 'OBSERVED' }] : [],
    }]);

    await expect(useCase.execute(
      'request-test-id', { actorUserId: 'admin-test-id' },
      { documentType: 'DNI', documentNumber: '12345678' },
    )).rejects.toBeInstanceOf(ConflictException);
    expect(prismaMock.requestDocument.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        confirmedAt: { not: null },
        availabilityStatus: 'AVAILABLE',
        nextVersion: { is: null },
      }),
    }));
    expect(prismaMock.student.create).not.toHaveBeenCalled();
    expect(prismaMock.enrollmentRequest.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.vacancy.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.enrollment.create).not.toHaveBeenCalled();
  });

  it('rejects an older APPROVED review when a later OBSERVED decision exists', async () => {
    configureRatification();
    prismaMock.requirementSet.findUnique.mockResolvedValue({
      id: 'requirement-set-test-id', academicPeriodId: 'period-test-id', status: 'PUBLISHED',
      items: [{ id: 'required-item-id', name: 'Documento obligatorio' }],
    });
    prismaMock.requestDocument.findMany.mockResolvedValue([{
      requirementSetItemId: 'required-item-id',
      reviews: [{ decision: 'OBSERVED' }, { decision: 'APPROVED' }],
    }]);

    await expect(useCase.execute(
      'request-test-id', { actorUserId: 'admin-test-id' },
    )).rejects.toBeInstanceOf(ConflictException);
    expect(prismaMock.requestDocument.findMany).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.objectContaining({
        reviews: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1, select: { decision: true, verifiedEvidenceTypeCode: true } },
      }),
    }));
    expect(prismaMock.enrollmentRequest.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.vacancy.updateMany).not.toHaveBeenCalled();
  });

  it('does not count a superseded historical version', async () => {
    configureRatification();
    prismaMock.requirementSet.findUnique.mockResolvedValue({
      id: 'requirement-set-test-id', academicPeriodId: 'period-test-id', status: 'PUBLISHED',
      items: [{ id: 'required-item-id', name: 'Documento obligatorio' }],
    });
    prismaMock.requestDocument.findMany.mockResolvedValue([]);

    await expect(useCase.execute(
      'request-test-id', { actorUserId: 'admin-test-id' },
    )).rejects.toBeInstanceOf(ConflictException);
    expect(prismaMock.requestDocument.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ nextVersion: { is: null } }),
    }));
    expect(prismaMock.enrollment.create).not.toHaveBeenCalled();
    expect(prismaMock.vacancy.updateMany).not.toHaveBeenCalled();
  });

  it('does not let an approved historical version satisfy an unapproved current version', async () => {
    configureRatification();
    prismaMock.requirementSet.findUnique.mockResolvedValue({
      id: 'requirement-set-test-id', academicPeriodId: 'period-test-id', status: 'PUBLISHED',
      items: [{ id: 'required-item-id', name: 'Documento obligatorio' }],
    });
    // The query must select only the current leaf. That version's OBSERVED
    // review means the superseded version's prior APPROVED review is irrelevant.
    prismaMock.requestDocument.findMany.mockResolvedValue([{
      id: 'current-document-version',
      requirementSetItemId: 'required-item-id',
      reviews: [{ decision: 'OBSERVED' }],
    }]);

    await expect(useCase.execute(
      'request-test-id', { actorUserId: 'admin-test-id' },
    )).rejects.toBeInstanceOf(ConflictException);
    expect(prismaMock.requestDocument.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ nextVersion: { is: null } }),
      select: expect.objectContaining({
        reviews: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1, select: { decision: true, verifiedEvidenceTypeCode: true } },
      }),
    }));
    expect(prismaMock.enrollmentRequest.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.enrollment.create).not.toHaveBeenCalled();
    expect(prismaMock.vacancy.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.student.create).not.toHaveBeenCalled();
  });

  it('does not count a document associated with another request', async () => {
    configureNewStudent();
    prismaMock.requirementSet.findUnique.mockResolvedValue({
      id: 'requirement-set-test-id', academicPeriodId: 'period-test-id', status: 'PUBLISHED',
      items: [{ id: 'required-item-id', name: 'Documento obligatorio' }],
    });
    prismaMock.requestDocument.findMany.mockResolvedValue([]);

    await expect(useCase.execute(
      'request-test-id', { actorUserId: 'admin-test-id' },
      { documentType: 'DNI', documentNumber: '12345678' },
    )).rejects.toBeInstanceOf(ConflictException);
    expect(prismaMock.requestDocument.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ requestId: 'request-test-id' }),
    }));
    expect(prismaMock.student.create).not.toHaveBeenCalled();
    expect(prismaMock.vacancy.updateMany).not.toHaveBeenCalled();
  });

  it('does not block approval for optional requirements without a document', async () => {
    configureRatification();
    prismaMock.requirementSet.findUnique.mockResolvedValue({
      id: 'requirement-set-test-id', academicPeriodId: 'period-test-id', status: 'PUBLISHED', items: [],
    });

    const result = await useCase.execute('request-test-id', { actorUserId: 'admin-test-id' });
    expect(result.currentStatus).toBe('APROBADA');
    expect(prismaMock.requirementSet.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.objectContaining({ items: expect.objectContaining({ select: expect.objectContaining({ id: true, name: true, isRequired: true, applicabilityMode: true, verificationMode: true }) }) }),
    }));
    expect(prismaMock.requestDocument.findMany).not.toHaveBeenCalled();
  });

  it('rejects RATIFICATION when a mandatory document is incomplete without creating a Student', async () => {
    configureRatification();
    prismaMock.requirementSet.findUnique.mockResolvedValue({
      id: 'requirement-set-test-id', academicPeriodId: 'period-test-id', status: 'PUBLISHED',
      items: [{ id: 'required-item-id', name: 'Documento obligatorio' }],
    });
    prismaMock.requestDocument.findMany.mockResolvedValue([]);

    await expect(useCase.execute('request-test-id', { actorUserId: 'admin-test-id' }))
      .rejects.toMatchObject({ status: 409 });

    expect(prismaMock.student.create).not.toHaveBeenCalled();
    expect(prismaMock.enrollmentRequest.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.enrollment.create).not.toHaveBeenCalled();
    expect(prismaMock.vacancy.updateMany).not.toHaveBeenCalled();
  });

  it('rejects approval if one among several mandatory items is pending', async () => {
    configureNewStudent();
    prismaMock.requirementSet.findUnique.mockResolvedValue({
      id: 'requirement-set-test-id', academicPeriodId: 'period-test-id', status: 'PUBLISHED',
      items: [
        { id: 'required-item-1', name: 'Documento uno' },
        { id: 'required-item-2', name: 'Documento dos' },
      ],
    });
    prismaMock.requestDocument.findMany.mockResolvedValue([{
      requirementSetItemId: 'required-item-1', reviews: [{ decision: 'APPROVED' }],
    }]);

    const error = await useCase.execute(
      'request-test-id', { actorUserId: 'admin-test-id' },
      { documentType: 'DNI', documentNumber: '12345678' },
    ).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(ConflictException);
    if (!(error instanceof ConflictException)) throw error;
    expect(error.getResponse()).toMatchObject({
      pendingRequirements: [{ requirementSetItemId: 'required-item-2', name: 'Documento dos' }],
    });
    expect(prismaMock.enrollmentRequest.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.vacancy.updateMany).not.toHaveBeenCalled();
  });

  it('does not create a Student for a legacy request with null requestKind', async () => {
    prismaMock.enrollmentRequest.findUnique.mockResolvedValue({
      id: 'request-test-id', requestKind: null, studentId: 'existing-student-id',
      periodId: 'period-test-id', vacancyId: 'vacancy-test-id', status: 'EN_REVISION',
    });
    prismaMock.vacancy.findFirst.mockResolvedValue({
      id: 'vacancy-test-id', capacity: 30, occupiedCount: 3,
    });
    prismaMock.enrollmentRequest.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.vacancy.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.enrollment.create.mockResolvedValue({ id: 'legacy-enrollment-id' });
    prismaMock.requestReview.create.mockResolvedValue({ id: 'review-id', action: 'APROBADA' });

    const result = await useCase.execute('request-test-id', { actorUserId: 'admin-test-id' });
    expect(result.currentStatus).toBe('APROBADA');
    expect(prismaMock.student.create).not.toHaveBeenCalled();
    expect(prismaMock.guardianStudent.create).not.toHaveBeenCalled();
    expect(prismaMock.enrollment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ studentId: 'existing-student-id' }),
    });
  });

  it('requires an explicit final vacancy for an explicit 2027 request', async () => {
    configureRatification();
    prismaMock.academicPeriod.findUnique.mockResolvedValue({ academicYear: 2027 });
    await expect(useCase.execute('request-test-id', { actorUserId: 'admin-test-id' }))
      .rejects.toMatchObject({ status: 400, response: expect.objectContaining({ code: 'ASSIGNED_VACANCY_REQUIRED' }) });
    expect(prismaMock.enrollmentRequest.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.enrollment.create).not.toHaveBeenCalled();
  });

  it('allows a different final vacancy only for the same period and grade', async () => {
    configureRatification();
    prismaMock.academicPeriod.findUnique.mockResolvedValue({ academicYear: 2027 });
    prismaMock.vacancy.findFirst.mockResolvedValue({
      id: 'assigned-vacancy', periodId: 'period-test-id', gradeId: 'grade-test-id',
      sectionId: 'section-b', capacity: 30, occupiedCount: 4,
    });
    await useCase.execute('request-test-id', { actorUserId: 'admin-test-id' }, { assignedVacancyId: 'assigned-vacancy' });
    expect(prismaMock.vacancy.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'assigned-vacancy', periodId: 'period-test-id', gradeId: 'grade-test-id' },
    }));
    expect(prismaMock.enrollment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ vacancyId: 'assigned-vacancy', gradeId: 'grade-test-id' }),
    }));
  });

  it('checks first-grade 2027 age against the inclusive 31 March 2021 cutoff', async () => {
    configureNewStudent({
      birthDate: '2021-03-31',
      identityDocuments: [{ documentType: 'DNI', documentNumber: '12345678' }],
    });
    prismaMock.academicPeriod.findUnique.mockResolvedValue({ academicYear: 2027 });
    prismaMock.grade.findUnique.mockResolvedValue({ sortOrder: 1, educationLevel: { code: 'PRIMARIA' } });
    const result = await useCase.execute('request-test-id', { actorUserId: 'admin-test-id' }, {
      documentType: 'DNI', documentNumber: '12345678', assignedVacancyId: 'vacancy-test-id',
    });
    expect(result.currentStatus).toBe('APROBADA');

    prismaMock.$queryRaw.mockReset()
      .mockResolvedValueOnce([{ id: 'request-test-id' }])
      .mockResolvedValueOnce([{ id: 'request-test-id' }])
      .mockResolvedValueOnce([]);
    configureNewStudent({
      birthDate: '2021-04-01',
      identityDocuments: [{ documentType: 'DNI', documentNumber: '12345679' }],
    });
    await expect(useCase.execute('request-test-id', { actorUserId: 'admin-test-id' }, {
      documentType: 'DNI', documentNumber: '12345679', assignedVacancyId: 'vacancy-test-id',
    })).rejects.toMatchObject({ status: 409, response: expect.objectContaining({ code: 'FIRST_GRADE_MINIMUM_AGE_NOT_MET' }) });
  });

  it('sets disability eligibility only from the latest confirmed assessment and approved current evidence', async () => {
    configureNewStudent();
    prismaMock.requirementSet.findUnique.mockResolvedValue({
      id: 'requirement-set-test-id', academicPeriodId: 'period-test-id', status: 'PUBLISHED',
      items: [{ id: 'disability-item', code: 'DISABILITY_EVIDENCE', name: 'Evidencia de discapacidad', isRequired: false }],
    });
    prismaMock.enrollmentRequestAssessment.findMany.mockResolvedValue([
      { assessmentType: 'PRIORITY', criterionCode: 'DISABILITY', result: 'CONFIRMED', requirementSetItemId: 'disability-item', evidenceDocumentId: 'disability-doc' },
    ]);
    prismaMock.requestDocument.findMany.mockResolvedValue([{ id: 'disability-doc', requirementSetItemId: 'disability-item', reviews: [{ decision: 'APPROVED' }] }]);
    prismaMock.disabilityPriorityPolicy.findUnique.mockResolvedValue({ enabled: true });
    prismaMock.$queryRaw.mockReset()
      .mockResolvedValueOnce([{ id: 'request-test-id' }])
      .mockResolvedValueOnce([{ id: 'request-test-id' }])
      .mockResolvedValueOnce([{ locked: 1 }])
      .mockResolvedValueOnce([{ count: 1 }])
      .mockResolvedValueOnce([{ locked: 1 }])
      .mockResolvedValueOnce([]);

    await useCase.execute('request-test-id', { actorUserId: 'admin-test-id' }, { documentType: 'DNI', documentNumber: '12345678' });
    expect(prismaMock.enrollment.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ disabilityPriorityEligible: true }),
    }));
    expect(prismaMock.$queryRaw.mock.calls[2]![0].sql).toContain('disability-classroom:');
  });

  it('rejects a third confirmed disability-priority enrollment in the same classroom before writes', async () => {
    configureRatification();
    prismaMock.enrollmentRequestAssessment.findMany.mockResolvedValue([
      { assessmentType: 'PRIORITY', criterionCode: 'DISABILITY', result: 'CONFIRMED', requirementSetItemId: 'item', evidenceDocumentId: 'doc' },
    ]);
    prismaMock.requirementSet.findUnique.mockResolvedValue({ id: 'requirement-set-test-id', academicPeriodId: 'period-test-id', status: 'PUBLISHED', items: [{ id: 'item', code: 'DISABILITY_EVIDENCE', name: 'Evidencia', isRequired: false }] });
    prismaMock.requestDocument.findMany.mockResolvedValue([{ id: 'doc', requirementSetItemId: 'item', reviews: [{ decision: 'APPROVED' }] }]);
    prismaMock.disabilityPriorityPolicy.findUnique.mockResolvedValue({ enabled: true });
    prismaMock.$queryRaw.mockReset()
      .mockResolvedValueOnce([{ id: 'request-test-id' }])
      .mockResolvedValueOnce([{ id: 'request-test-id' }])
      .mockResolvedValueOnce([{ locked: 1 }])
      .mockResolvedValueOnce([{ count: 2 }]);

    await expect(useCase.execute('request-test-id', { actorUserId: 'admin-test-id' }))
      .rejects.toMatchObject({ status: 409, response: expect.objectContaining({ code: 'DISABILITY_CLASSROOM_LIMIT_REACHED' }) });
    expect(prismaMock.enrollmentRequest.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.vacancy.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.enrollment.create).not.toHaveBeenCalled();
  });

  it('serializes concurrent approvals with fresh occupancy reads and returns the classroom-limit conflict', async () => {
    const createMutex = () => {
      let tail: Promise<void> = Promise.resolve();
      return async () => {
        let release!: () => void;
        const previous = tail;
        tail = new Promise<void>((resolve) => { release = resolve; });
        await previous;
        return release;
      };
    };
    const acquirePeriodLock = createMutex();
    const acquireClassroomLock = createMutex();
    let confirmedEnrollmentCount = 0;
    const transactionOptions: Array<{ isolationLevel?: Prisma.TransactionIsolationLevel }> = [];
    const vacancyOccupancy = new Map(['vacancy-1', 'vacancy-2', 'vacancy-3'].map((id) => [id, 0]));

    const clients = [0, 1, 2].map((index) => {
      const requestId = `request-${index + 1}`;
      const studentId = `student-${index + 1}`;
      const vacancyId = `vacancy-${index + 1}`;
      const documentId = `document-${index + 1}`;
      const releases: Array<() => void> = [];
      const tx: any = {
        $queryRaw: async (query: { sql?: string }) => {
          const sql = query.sql ?? '';
          if (sql.includes('FOR UPDATE OF p')) {
            releases.push(await acquirePeriodLock());
            return [{ id: 'period-2027' }];
          }
          if (sql.includes('disability-classroom:')) {
            releases.push(await acquireClassroomLock());
            return [{ locked: 1 }];
          }
          if (sql.includes('count(*)::integer AS count')) return [{ count: confirmedEnrollmentCount }];
          return [{ id: requestId }];
        },
        enrollmentRequest: {
          findUnique: async () => ({
            id: requestId, requestKind: 'RATIFICATION', studentId, submittedByUserId: `guardian-${index + 1}`,
            periodId: 'period-2027', vacancyId, gradeId: 'grade-2027', requirementSetId: 'set-2027', status: 'EN_REVISION',
          }),
          updateMany: async () => ({ count: 1 }),
        },
        requirementSet: {
          findUnique: async () => ({ id: 'set-2027', academicPeriodId: 'period-2027', status: 'PUBLISHED', items: [
            { id: 'disability-item', code: 'DISABILITY_EVIDENCE', name: 'Evidencia', isRequired: false },
          ] }),
        },
        enrollmentRequestAssessment: {
          findMany: async () => [{
            assessmentType: 'PRIORITY', criterionCode: 'DISABILITY', result: 'CONFIRMED',
            requirementSetItemId: 'disability-item', evidenceDocumentId: documentId,
          }],
        },
        requestDocument: {
          findMany: async () => [{
            id: documentId, requirementSetItemId: 'disability-item', evidenceTypeCode: 'IPRESS_DISABILITY_CERTIFICATE',
            requirementSetItem: { code: 'DISABILITY_EVIDENCE', disabilityEvidenceTypes: [{ evidenceTypeCode: 'IPRESS_DISABILITY_CERTIFICATE' }] },
            reviews: [{ decision: 'APPROVED', verifiedEvidenceTypeCode: 'IPRESS_DISABILITY_CERTIFICATE' }],
          }],
        },
        academicPeriod: { findUnique: async () => ({ academicYear: 2027 }) },
        vacancy: {
          findFirst: async () => ({ id: vacancyId, periodId: 'period-2027', gradeId: 'grade-2027', sectionId: 'section-2027', capacity: 10, occupiedCount: 0 }),
          updateMany: async () => {
            vacancyOccupancy.set(vacancyId, (vacancyOccupancy.get(vacancyId) ?? 0) + 1);
            return { count: 1 };
          },
        },
        disabilityPriorityPolicy: { findUnique: async () => ({ enabled: true }) },
        enrollment: {
          create: async () => {
            confirmedEnrollmentCount += 1;
            return { id: `enrollment-${index + 1}` };
          },
        },
        requestReview: { create: async () => ({ id: `review-${index + 1}` }) },
      };
      return {
        $transaction: jest.fn(async (callback: (transaction: any) => Promise<unknown>, options: { isolationLevel?: Prisma.TransactionIsolationLevel }) => {
          transactionOptions.push(options);
          try {
            return await callback(tx);
          } finally {
            releases.reverse().forEach((release) => release());
          }
        }),
        requestId,
        vacancyId,
      };
    });

    const outcomes = await Promise.allSettled(clients.map((client) => new ApproveEnrollmentRequestUseCase(client as any)
      .execute(client.requestId, { actorUserId: 'admin-id' }, { assignedVacancyId: client.vacancyId })));
    const fulfilled = outcomes.filter((outcome) => outcome.status === 'fulfilled');
    const rejected = outcomes.filter((outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected');

    expect(fulfilled).toHaveLength(2);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.reason).toMatchObject({
      status: 409,
      response: expect.objectContaining({ code: 'DISABILITY_CLASSROOM_LIMIT_REACHED' }),
    });
    expect(confirmedEnrollmentCount).toBe(2);
    expect([...vacancyOccupancy.values()].sort()).toEqual([0, 1, 1]);
    expect(transactionOptions).toEqual(Array(3).fill({ isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted }));
  });

  it('keeps the two-per-classroom cap inactive until the period policy is enabled', async () => {
    configureRatification();
    prismaMock.disabilityPriorityPolicy.findUnique.mockResolvedValue({ enabled: false });
    prismaMock.enrollmentRequestAssessment.findMany.mockResolvedValue([
      { assessmentType: 'PRIORITY', criterionCode: 'DISABILITY', result: 'CONFIRMED', requirementSetItemId: 'item', evidenceDocumentId: 'doc' },
    ]);
    prismaMock.requirementSet.findUnique.mockResolvedValue({ id: 'requirement-set-test-id', academicPeriodId: 'period-test-id', status: 'PUBLISHED', items: [{ id: 'item', code: 'DISABILITY_EVIDENCE', name: 'Evidencia', isRequired: false }] });
    prismaMock.requestDocument.findMany.mockResolvedValue([{ id: 'doc', requirementSetItemId: 'item', reviews: [{ decision: 'APPROVED' }] }]);
    await useCase.execute('request-test-id', { actorUserId: 'admin-test-id' });
    expect(prismaMock.enrollment.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ disabilityPriorityEligible: true }) }));
    expect(prismaMock.$queryRaw.mock.calls.some((call: any[]) => call[0]?.sql?.includes('disability-classroom:'))).toBe(false);
  });

  it('rolls back the NEW_STUDENT branch when another approval has already changed the request', async () => {
    configureNewStudent();
    prismaMock.enrollmentRequest.updateMany.mockResolvedValue({ count: 0 });

    await expect(useCase.execute(
      'request-test-id', { actorUserId: 'admin-test-id' },
      { documentType: 'DNI', documentNumber: '12345678' },
    )).rejects.toThrow(ConflictException);
    expect(prismaMock.student.create).toHaveBeenCalledTimes(1);
    expect(prismaMock.guardianStudent.create).toHaveBeenCalledTimes(1);
    expect(prismaMock.enrollment.create).not.toHaveBeenCalled();
    expect(prismaMock.vacancy.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.requestReview.create).not.toHaveBeenCalled();
  });

  it('propagates a later failure through the interactive transaction', async () => {
    configureNewStudent();
    prismaMock.requestReview.create.mockRejectedValue(new Error('review insert failed'));
    await expect(useCase.execute(
      'request-test-id', { actorUserId: 'admin-test-id' },
      { documentType: 'DNI', documentNumber: '12345678' },
    )).rejects.toThrow('review insert failed');
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(prismaMock.student.create).toHaveBeenCalledTimes(1);
    expect(prismaMock.guardianStudent.create).toHaveBeenCalledTimes(1);
    expect(prismaMock.enrollment.create).toHaveBeenCalledTimes(1);
    expect(prismaMock.vacancy.updateMany).toHaveBeenCalledTimes(1);
  });

  it('debe impedir la aprobación si la solicitud no existe', async () => {
    prismaMock.enrollmentRequest.findUnique.mockResolvedValue(null);

    await expect(
      useCase.execute('request-test-id', {
        actorUserId: 'admin-test-id',
      }),
    ).rejects.toThrow(NotFoundException);

    expect(prismaMock.vacancy.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.enrollment.create).not.toHaveBeenCalled();
  });

  it('debe impedir la aprobación si la solicitud no está EN_REVISION', async () => {
    prismaMock.enrollmentRequest.findUnique.mockResolvedValue({
      id: 'request-test-id',
      requestKind: 'RATIFICATION',
      studentId: 'student-test-id',
      periodId: 'period-test-id',
      gradeId: 'grade-test-id',
      vacancyId: 'vacancy-test-id',
      status: 'PENDIENTE',
    });

    await expect(
      useCase.execute('request-test-id', {
        actorUserId: 'admin-test-id',
      }),
    ).rejects.toThrow(ConflictException);

    expect(prismaMock.vacancy.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.enrollment.create).not.toHaveBeenCalled();
  });

  it('debe impedir la aprobación si la vacante no existe', async () => {
    prismaMock.enrollmentRequest.findUnique.mockResolvedValue({
      id: 'request-test-id',
      requestKind: 'RATIFICATION',
      studentId: 'student-test-id',
      periodId: 'period-test-id',
      vacancyId: 'vacancy-test-id',
      status: 'EN_REVISION',
    });

    prismaMock.vacancy.findFirst.mockResolvedValue(null);

    await expect(
      useCase.execute('request-test-id', {
        actorUserId: 'admin-test-id',
      }),
    ).rejects.toThrow(NotFoundException);

    expect(prismaMock.enrollmentRequest.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.enrollment.create).not.toHaveBeenCalled();
  });

  it('debe impedir la aprobación si la vacante está llena', async () => {
    prismaMock.enrollmentRequest.findUnique.mockResolvedValue({
      id: 'request-test-id',
      requestKind: 'RATIFICATION',
      studentId: 'student-test-id',
      periodId: 'period-test-id',
      vacancyId: 'vacancy-test-id',
      status: 'EN_REVISION',
    });

    prismaMock.vacancy.findFirst.mockResolvedValue({
      id: 'vacancy-test-id',
      capacity: 30,
      occupiedCount: 30,
    });

    await expect(
      useCase.execute('request-test-id', {
        actorUserId: 'admin-test-id',
      }),
    ).rejects.toThrow(ConflictException);

    expect(prismaMock.enrollmentRequest.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.enrollment.create).not.toHaveBeenCalled();
  });

  it('debe impedir la aprobación si la solicitud cambia de estado durante la operación', async () => {
    prismaMock.enrollmentRequest.findUnique.mockResolvedValue({
      id: 'request-test-id',
      requestKind: 'RATIFICATION',
      studentId: 'student-test-id',
      periodId: 'period-test-id',
      vacancyId: 'vacancy-test-id',
      status: 'EN_REVISION',
    });

    prismaMock.vacancy.findFirst.mockResolvedValue({
      id: 'vacancy-test-id',
      capacity: 30,
      occupiedCount: 10,
    });

    prismaMock.enrollmentRequest.updateMany.mockResolvedValue({
      count: 0,
    });

    await expect(
      useCase.execute('request-test-id', {
        actorUserId: 'admin-test-id',
      }),
    ).rejects.toThrow(ConflictException);

    expect(prismaMock.vacancy.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.enrollment.create).not.toHaveBeenCalled();
  });

  it('debe impedir la aprobación si cambia la disponibilidad de la vacante', async () => {
    prismaMock.enrollmentRequest.findUnique.mockResolvedValue({
      id: 'request-test-id',
      requestKind: 'RATIFICATION',
      studentId: 'student-test-id',
      periodId: 'period-test-id',
      vacancyId: 'vacancy-test-id',
      status: 'EN_REVISION',
    });

    prismaMock.vacancy.findFirst.mockResolvedValue({
      id: 'vacancy-test-id',
      capacity: 30,
      occupiedCount: 29,
    });

    prismaMock.enrollmentRequest.updateMany.mockResolvedValue({
      count: 1,
    });

    prismaMock.vacancy.updateMany.mockResolvedValue({
      count: 0,
    });

    await expect(
      useCase.execute('request-test-id', {
        actorUserId: 'admin-test-id',
      }),
    ).rejects.toThrow(ConflictException);

    expect(prismaMock.enrollment.create).not.toHaveBeenCalled();
    expect(prismaMock.requestReview.create).not.toHaveBeenCalled();
  });

  it('debe aprobar la solicitud y registrar la matrícula', async () => {
    const enrollmentMock = {
      id: 'enrollment-test-id',
      requestId: 'request-test-id',
    };

    const reviewMock = {
      id: 'review-test-id',
      action: 'APROBADA',
    };

    prismaMock.enrollmentRequest.findUnique.mockResolvedValue({
      id: 'request-test-id',
      requestKind: 'RATIFICATION',
      studentId: 'student-test-id',
      periodId: 'period-test-id',
      gradeId: 'grade-test-id',
      vacancyId: 'vacancy-test-id',
      status: 'EN_REVISION',
    });

    prismaMock.vacancy.findFirst.mockResolvedValue({
      id: 'vacancy-test-id',
      capacity: 30,
      occupiedCount: 10,
    });

    prismaMock.enrollmentRequest.updateMany.mockResolvedValue({
      count: 1,
    });

    prismaMock.vacancy.updateMany.mockResolvedValue({
      count: 1,
    });

    prismaMock.enrollment.create.mockResolvedValue(enrollmentMock);
    prismaMock.requestReview.create.mockResolvedValue(reviewMock);

    const result = await useCase.execute('request-test-id', {
      actorUserId: 'admin-test-id',
    });

    expect(result.currentStatus).toBe('APROBADA');
    expect(result.enrollment).toEqual(enrollmentMock);
    expect(result.vacancy.currentOccupiedCount).toBe(11);
    expect(result.review).toEqual(reviewMock);

    expect(prismaMock.enrollmentRequest.updateMany).toHaveBeenCalled();
    expect(prismaMock.vacancy.updateMany).toHaveBeenCalled();
    expect(prismaMock.enrollment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        requestId: 'request-test-id',
        studentId: 'student-test-id',
        periodId: 'period-test-id',
        vacancyId: 'vacancy-test-id',
        gradeId: 'grade-test-id',
        disabilityPriorityEligible: null,
        approvedAt: expect.any(Date),
      }),
    });

    expect(prismaMock.requestReview.create).toHaveBeenCalledWith({
      data: {
        requestId: 'request-test-id',
        actorUserId: 'admin-test-id',
        action: 'APROBADA',
        comment: 'La solicitud fue aprobada y se registró la matrícula.',
      },
    });
  });
});
