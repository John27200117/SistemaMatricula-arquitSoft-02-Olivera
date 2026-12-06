import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchEnrollmentTypes, fetchVacancies } from './enrollment-catalog';

describe('enrollment catalog API', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('consulta los tipos activos del endpoint del backend', async () => {
    const types = [{ id: 'type-1', code: 'NUEVO', displayName: 'Matrícula nueva' }];
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(types), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchEnrollmentTypes()).resolves.toEqual(types);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/enrollment-types');
  });

  it('acepta una respuesta vacía de tipos activos', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('[]', { status: 200 })));
    await expect(fetchEnrollmentTypes()).resolves.toEqual([]);
  });

  it('conserva el error HTTP del endpoint de tipos', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ message: 'No disponible' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } },
    )));
    await expect(fetchEnrollmentTypes()).rejects.toMatchObject({
      status: 503,
      body: { message: 'No disponible' },
    });
  });

  it('conserva los identificadores académicos de las vacantes recibidas', async () => {
    const vacancy = {
      id: 'vacancy-1', periodId: 'period-1', academicYear: 2027,
      educationLevelId: 'level-1', educationLevelName: 'Primaria',
      gradeId: 'grade-1', gradeName: '1.º grado', sectionId: 'section-1',
      sectionName: 'A', capacity: 20, occupiedCount: 4, availableCount: 16,
      hasAvailability: true, updatedAt: '2026-12-02T00:00:00.000Z',
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify([vacancy]), { status: 200 })));

    await expect(fetchVacancies()).resolves.toEqual([vacancy]);
  });
});
