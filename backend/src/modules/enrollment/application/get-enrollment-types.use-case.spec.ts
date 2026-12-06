import { jest } from '@jest/globals';
import { GetEnrollmentTypesUseCase } from './get-enrollment-types.use-case.js';
import type { CatalogCachePort } from './ports/catalog-cache.port.js';
import type { EnrollmentCatalogRepository } from '../domain/enrollment-catalog.repository.js';

describe('GetEnrollmentTypesUseCase cache', () => {
  const records = [{ id: 'type-1', code: 'NUEVO', displayName: 'Nuevo' }];

  function setup(cached: unknown = null) {
    const findActiveEnrollmentTypes = jest.fn<EnrollmentCatalogRepository['findActiveEnrollmentTypes']>()
      .mockResolvedValue(records);
    const repository = { findActiveEnrollmentTypes } as unknown as EnrollmentCatalogRepository;
    const get = jest.fn<CatalogCachePort['get']>().mockResolvedValue(cached);
    const set = jest.fn<CatalogCachePort['set']>().mockResolvedValue(undefined);
    const remove = jest.fn<CatalogCachePort['delete']>(async () => undefined);
    const cache: CatalogCachePort = { get, set, delete: remove };
    return { useCase: new GetEnrollmentTypesUseCase(repository, cache), findActiveEnrollmentTypes, get, set };
  }

  it('returns a cache hit without querying PostgreSQL', async () => {
    const { useCase, findActiveEnrollmentTypes, get } = setup(records);
    await expect(useCase.execute()).resolves.toEqual(records);
    expect(get).toHaveBeenCalledWith('enrollment-catalog:v1:active-types');
    expect(findActiveEnrollmentTypes).not.toHaveBeenCalled();
  });

  it('loads on miss and writes with the 300-second TTL', async () => {
    const { useCase, findActiveEnrollmentTypes, set } = setup();
    await expect(useCase.execute()).resolves.toEqual(records);
    expect(findActiveEnrollmentTypes).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith('enrollment-catalog:v1:active-types', records, 300);
  });

  it('falls back to PostgreSQL when Redis read and write fail', async () => {
    const { useCase, findActiveEnrollmentTypes, get, set } = setup();
    get.mockRejectedValue(new Error('Redis unavailable'));
    set.mockRejectedValue(new Error('Redis unavailable'));
    await expect(useCase.execute()).resolves.toEqual(records);
    expect(findActiveEnrollmentTypes).toHaveBeenCalledTimes(1);
  });
});
