import { NotFoundException } from '@nestjs/common';
import { jest } from '@jest/globals';
import type { PrismaService } from '../../../shared/infrastructure/prisma.service.js';
import { GetEnrollmentRequestByIdUseCase } from './get-enrollment-request-by-id.use-case.js';
import { GetEnrollmentRequestsUseCase } from './get-enrollment-requests.use-case.js';

describe('Enrollment request administrative queries', () => {
  let findUnique: jest.Mock<(...args: any[]) => Promise<unknown>>;
  let findMany: jest.Mock<(...args: any[]) => Promise<unknown[]>>;
  let detail: GetEnrollmentRequestByIdUseCase;
  let list: GetEnrollmentRequestsUseCase;

  beforeEach(() => {
    findUnique = jest.fn<(...args: any[]) => Promise<unknown>>();
    findMany = jest.fn<(...args: any[]) => Promise<unknown[]>>();
    const prisma = {
      enrollmentRequest: { findUnique, findMany },
    };
    detail = new GetEnrollmentRequestByIdUseCase(prisma as unknown as PrismaService);
    list = new GetEnrollmentRequestsUseCase(prisma as unknown as PrismaService);
  });

  it('returns ordered requirement items and marks only exact request/set/item document links as registered', async () => {
    const record = {
      id: 'request-new', requestKind: 'NEW_STUDENT', studentId: null,
      applicant: { submittedData: { givenNames: 'Postulante', disability: { declared: true } } },
      student: null,
      requirementSetId: 'set-1',
      documents: [
        { id: 'doc-1', requirementSetId: 'set-1', requirementSetItemId: 'item-required', storageKey: 'private/example.pdf', category: 'ID', version: 1, availabilityStatus: 'UNKNOWN', reviews: [] },
        // A general document has no unambiguous item association and must not satisfy an item.
        { id: 'doc-general', requirementSetId: 'set-1', requirementSetItemId: null, storageKey: 'private/general.pdf', category: 'OTHER', version: 1, availabilityStatus: 'UNKNOWN', reviews: [] },
        { id: 'doc-other-set', requirementSetId: 'set-other', requirementSetItemId: 'item-optional', storageKey: 'private/other.pdf', category: 'OTHER', version: 1, availabilityStatus: 'UNKNOWN', reviews: [] },
      ],
      reviews: [{ id: 'review-1', action: 'OBSERVED', comment: 'Comentario', createdAt: new Date() }],
      vacancy: { id: 'vacancy-1', grade: { displayName: 'Grado' }, section: { displayName: 'A' } },
      academicPeriod: { id: 'period-1', academicYear: 2027 },
      requirementSet: {
        id: 'set-1', enrollmentTypeLabelSnapshot: 'Tipo', versionNo: 2, status: 'PUBLISHED',
        items: [
          { id: 'item-required', name: 'Identidad', description: 'Documento de identidad', isRequired: true, displayOrder: 1 },
          { id: 'item-optional', name: 'Complementario', description: null, isRequired: false, displayOrder: 2 },
        ],
      },
    };
    findUnique.mockResolvedValue(record);

    const result = await detail.execute('request-new');
    expect(result).toMatchObject({
      requirementSet: {
        status: 'PUBLISHED',
        items: [
          { id: 'item-required', isRequired: true, displayOrder: 1, hasDocumentRecord: true },
          { id: 'item-optional', isRequired: false, displayOrder: 2, hasDocumentRecord: false },
        ],
      },
    });
    expect(result.documents[0]).not.toHaveProperty('storageKey');
    expect(result.documents[0]).toMatchObject({ availabilityStatus: 'UNKNOWN', reviewStatus: 'PENDING_REVIEW' });
    expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'request-new' },
      select: expect.objectContaining({
        requestKind: true,
        applicant: expect.objectContaining({ select: expect.objectContaining({ submittedData: true }) }),
        documents: expect.any(Object), reviews: expect.any(Object),
        vacancy: expect.any(Object), academicPeriod: expect.any(Object),
        requirementSet: expect.objectContaining({
          select: expect.objectContaining({
            items: expect.objectContaining({ orderBy: { displayOrder: 'asc' } }),
          }),
        }),
      }),
    }));
  });

  it('returns no requirement list when an inconsistent mocked request has no set relation', async () => {
    findUnique.mockResolvedValue({
      id: 'request-without-set', requirementSetId: 'missing-set', documents: [], requirementSet: null,
    });

    await expect(detail.execute('request-without-set')).resolves.toMatchObject({ requirementSet: null });
  });

  it('returns Student data for RATIFICATION', async () => {
    const record = {
      id: 'request-ratification', requestKind: 'RATIFICATION', studentId: 'student-1',
      student: { givenNames: 'Estudiante' }, applicant: null, requirementSetId: 'set-ratification',
      documents: [], requirementSet: { id: 'set-ratification', enrollmentTypeLabelSnapshot: 'Ratificación', versionNo: 1, status: 'PUBLISHED', items: [] },
    };
    findUnique.mockResolvedValue(record);
    await expect(detail.execute('request-ratification')).resolves.toMatchObject({
      student: record.student, requirementSet: { items: [] },
    });
  });

  it('supports legacy requests with null requestKind', async () => {
    const record = {
      id: 'request-legacy', requestKind: null, studentId: 'student-legacy',
      student: { givenNames: 'Legado' }, applicant: null, requirementSetId: 'set-legacy',
      documents: [], requirementSet: { id: 'set-legacy', enrollmentTypeLabelSnapshot: 'Tipo histórico', versionNo: 1, status: 'PUBLISHED', items: [] },
    };
    findUnique.mockResolvedValue(record);
    await expect(detail.execute('request-legacy')).resolves.toMatchObject({
      requestKind: null, student: record.student, requirementSet: { items: [] },
    });
  });

  it('throws NotFoundException for an unknown request', async () => {
    findUnique.mockResolvedValue(null);
    await expect(detail.execute('missing')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns request kind and only a basic applicant name in the list', async () => {
    findMany.mockResolvedValue([{
      id: 'request-new', requestKind: 'NEW_STUDENT', student: null,
      applicant: { submittedData: {
        givenNames: 'Ana', paternalSurname: 'Pérez', maternalSurname: 'López',
        documentNumber: 'sensitive-document-number', disability: { declared: true }, address: 'private address',
      } },
    }]);

    const result = await list.execute();
    expect(result).toEqual([expect.objectContaining({
      requestKind: 'NEW_STUDENT', applicant: { name: 'Ana Pérez López' },
    })]);
    expect(JSON.stringify(result)).not.toContain('sensitive-document-number');
    expect(JSON.stringify(result)).not.toContain('disability');
    expect(JSON.stringify(result)).not.toContain('private address');
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.objectContaining({ requestKind: true, applicant: expect.any(Object) }),
    }));
  });

  it('uses Student name and does not fabricate an applicant for an existing student request', async () => {
    findMany.mockResolvedValue([{
      id: 'request-existing', requestKind: 'RATIFICATION', student: { givenNames: 'Luis', paternalSurname: 'Quispe', maternalSurname: null }, applicant: null,
    }]);
    await expect(list.execute()).resolves.toEqual([
      expect.objectContaining({ requestKind: 'RATIFICATION', student: { givenNames: 'Luis', paternalSurname: 'Quispe', maternalSurname: null }, applicant: null }),
    ]);
  });
});
