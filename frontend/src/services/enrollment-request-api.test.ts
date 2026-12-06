import { describe, expect, it, vi } from 'vitest';
import { ApiError } from './api';

const mocks = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api')>()),
  apiFetch: mocks.apiFetch,
}));

import { createNewStudentEnrollmentRequest } from './enrollment-catalog';

describe('new student enrollment request API', () => {
  it('manda el DTO exacto con auth requerido e Idempotency-Key y confirma HTTP 201', async () => {
    const response = {
      id: 'request-1', requestKind: 'NEW_STUDENT', studentId: null, submittedByUserId: 'user-1',
      vacancyId: 'vacancy-1', periodId: 'period-1', requirementSetId: 'requirements-1',
      status: 'PENDIENTE', createdAt: '2026-12-02T00:00:00.000Z',
    };
    mocks.apiFetch.mockImplementation(async (_path: string, options: { onResponse: (response: Response) => void }) => {
      options.onResponse(new Response(null, { status: 201 }));
      return response;
    });
    const payload = {
      vacancyId: 'vacancy-1', enrollmentTypeId: 'type-1', applicant: { givenNames: 'Demo' },
    };

    await expect(createNewStudentEnrollmentRequest(payload, 'key-123456')).resolves.toEqual({ request: response, status: 201 });
    expect(mocks.apiFetch).toHaveBeenCalledWith('/enrollment-requests/new-student', expect.objectContaining({
      method: 'POST', auth: 'required', headers: { 'Idempotency-Key': 'key-123456' }, body: JSON.stringify(payload),
    }));
  });

  it('rechaza una respuesta exitosa que no sea HTTP 201', async () => {
    mocks.apiFetch.mockImplementation(async (_path: string, options: { onResponse: (response: Response) => void }) => {
      options.onResponse(new Response(null, { status: 200 }));
      return {};
    });
    await expect(createNewStudentEnrollmentRequest({ vacancyId: 'v', enrollmentTypeId: 't', applicant: {} }, 'key-123456'))
      .rejects.toBeInstanceOf(ApiError);
  });
});
