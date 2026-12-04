import 'dotenv/config';

import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../../generated/prisma/client.js';
import { resolvePrismaServiceDatabaseUrl } from './local-database-url.js';
import {
  createSecureSupabasePoolConfig,
  readSupabaseDatabaseCaCertificate,
} from './production-postgres-tls.js';

const logger = new Logger('PrismaService');

/** Builds the PrismaPg adapter while keeping production TLS options explicit. */
export function createPrismaServiceAdapter(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): PrismaPg {
  const connectionString = resolvePrismaServiceDatabaseUrl(environment);
  const adapterConfig = environment.NODE_ENV === 'production'
    ? createSecureSupabasePoolConfig(
        connectionString,
        readSupabaseDatabaseCaCertificate(environment.SUPABASE_DB_CA_CERT_PATH),
      )
    : { connectionString };

  return new PrismaPg(adapterConfig);
}

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    super({
      adapter: createPrismaServiceAdapter(),
    });
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.$connect();
    } catch {
      logger.error('Could not connect Prisma to PostgreSQL. Check DATABASE_URL and database availability.');
      throw new Error('Prisma could not connect to PostgreSQL.');
    }
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.$disconnect();
    } catch {
      logger.error('Prisma could not disconnect cleanly.');
    }
  }
}
