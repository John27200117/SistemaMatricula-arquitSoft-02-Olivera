
import { jest } from '@jest/globals';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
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

    expect(prismaMock.vacancy.findUnique).not.toHaveBeenCalled();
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
    prismaMock.vacancy.findUnique.mockResolvedValue({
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

  beforeEach(() => {
    prismaMock = {
      $queryRaw: asyncMock()
        .mockResolvedValueOnce([{ locked: 1 }])
        .mockResolvedValueOnce([]),
      enrollmentRequest: {
        findUnique: jest.fn(),
        updateMany: jest.fn(),
      },
      vacancy: {
        findUnique: jest.fn(),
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
      requestDocument: {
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
    prismaMock.vacancy.findUnique.mockResolvedValue({
      id: 'vacancy-test-id', periodId: 'period-test-id', capacity: 30, occupiedCount: 10,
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
      .mockResolvedValueOnce([{ locked: 1 }])
      .mockResolvedValueOnce([{ id: 'existing-student-id' }]);

    await expect(useCase.execute(
      'request-test-id', { actorUserId: 'admin-test-id' },
      { documentType: ' dni ', documentNumber: '12345678' },
    )).rejects.toMatchObject({ status: 409 });

    expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(2);
    expect(prismaMock.$queryRaw.mock.calls[0]![0].sql).toContain('pg_advisory_xact_lock');
    expect(prismaMock.student.create).not.toHaveBeenCalled();
    expect(prismaMock.guardianStudent.create).not.toHaveBeenCalled();
    expect(prismaMock.enrollmentRequest.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.enrollment.create).not.toHaveBeenCalled();
    expect(prismaMock.vacancy.updateMany).not.toHaveBeenCalled();
    expect(prismaMock.requestReview.create).not.toHaveBeenCalled();
  });

  it('blocks approval when a required RequirementSet item has no associated RequestDocument', async () => {
    configureNewStudent();
    prismaMock.requirementSet.findUnique.mockResolvedValue({
      id: 'requirement-set-test-id', academicPeriodId: 'period-test-id', status: 'PUBLISHED',
      items: [{ id: 'required-item-id' }],
    });

    await expect(useCase.execute(
      'request-test-id', { actorUserId: 'admin-test-id' },
      { documentType: 'DNI', documentNumber: '12345678' },
    )).rejects.toThrow(ConflictException);
    expect(prismaMock.requestDocument.findMany).toHaveBeenCalledWith({
      where: {
        requestId: 'request-test-id',
        requirementSetId: 'requirement-set-test-id',
        requirementSetItemId: { in: ['required-item-id'] },
      },
      select: { requirementSetItemId: true },
    });
    expect(prismaMock.student.create).not.toHaveBeenCalled();
  });

  it('allows approval when each required item has a RequestDocument row', async () => {
    configureNewStudent();
    prismaMock.requirementSet.findUnique.mockResolvedValue({
      id: 'requirement-set-test-id', academicPeriodId: 'period-test-id', status: 'PUBLISHED',
      items: [{ id: 'required-item-id' }],
    });
    prismaMock.requestDocument.findMany.mockResolvedValue([{ requirementSetItemId: 'required-item-id' }]);

    const result = await useCase.execute(
      'request-test-id', { actorUserId: 'admin-test-id' },
      { documentType: 'DNI', documentNumber: '12345678' },
    );
    expect(result.currentStatus).toBe('APROBADA');
    expect(prismaMock.student.create).toHaveBeenCalledTimes(1);
  });

  it('does not create a Student for a legacy request with null requestKind', async () => {
    prismaMock.enrollmentRequest.findUnique.mockResolvedValue({
      id: 'request-test-id', requestKind: null, studentId: 'existing-student-id',
      periodId: 'period-test-id', vacancyId: 'vacancy-test-id', status: 'EN_REVISION',
    });
    prismaMock.vacancy.findUnique.mockResolvedValue({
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

    expect(prismaMock.vacancy.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.enrollment.create).not.toHaveBeenCalled();
  });

  it('debe impedir la aprobación si la solicitud no está EN_REVISION', async () => {
    prismaMock.enrollmentRequest.findUnique.mockResolvedValue({
      id: 'request-test-id',
      requestKind: 'RATIFICATION',
      studentId: 'student-test-id',
      periodId: 'period-test-id',
      vacancyId: 'vacancy-test-id',
      status: 'PENDIENTE',
    });

    await expect(
      useCase.execute('request-test-id', {
        actorUserId: 'admin-test-id',
      }),
    ).rejects.toThrow(ConflictException);

    expect(prismaMock.vacancy.findUnique).not.toHaveBeenCalled();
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

    prismaMock.vacancy.findUnique.mockResolvedValue(null);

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

    prismaMock.vacancy.findUnique.mockResolvedValue({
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

    prismaMock.vacancy.findUnique.mockResolvedValue({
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

    prismaMock.vacancy.findUnique.mockResolvedValue({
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
      vacancyId: 'vacancy-test-id',
      status: 'EN_REVISION',
    });

    prismaMock.vacancy.findUnique.mockResolvedValue({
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
      data: {
        requestId: 'request-test-id',
        studentId: 'student-test-id',
        periodId: 'period-test-id',
        vacancyId: 'vacancy-test-id',
        approvedAt: expect.any(Date),
      },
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
