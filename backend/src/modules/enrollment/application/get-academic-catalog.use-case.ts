import { Inject, Injectable } from '@nestjs/common';
import { ENROLLMENT_CATALOG_REPOSITORY } from '../domain/enrollment-catalog.repository.js';
import type { EnrollmentCatalogRepository } from '../domain/enrollment-catalog.repository.js';
import { CATALOG_CACHE } from './ports/catalog-cache.port.js';
import type { CatalogCachePort } from './ports/catalog-cache.port.js';
import { readThroughCatalogCache } from './catalog-cache.helpers.js';

const CACHE_KEY = 'enrollment-catalog:v1:academic';
const CACHE_TTL_SECONDS = 300;

@Injectable()
export class GetAcademicCatalogUseCase {
  constructor(
    @Inject(ENROLLMENT_CATALOG_REPOSITORY)
    private readonly repository: EnrollmentCatalogRepository,
    @Inject(CATALOG_CACHE)
    private readonly cache: CatalogCachePort,
  ) {}

  execute() {
    return readThroughCatalogCache(
      this.cache,
      CACHE_KEY,
      CACHE_TTL_SECONDS,
      () => this.repository.findAcademicCatalog(),
    );
  }
}
