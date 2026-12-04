import 'dotenv/config';
import { defineConfig } from 'prisma/config';
import { assertProductionPrismaCommand } from './src/shared/infrastructure/prisma-cli-safety.js';
import { createPrismaMigrationTlsUrl } from './src/shared/infrastructure/production-postgres-tls.js';

const invocation = assertProductionPrismaCommand(process.argv.slice(2));

const datasourceUrl = invocation.usesDatabase
  ? createPrismaMigrationTlsUrl(
      process.env.DIRECT_URL,
      process.env.SUPABASE_DEMO_PROJECT_REF,
      process.env.SUPABASE_DB_CA_CERT_PATH,
    )
  : '';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: datasourceUrl },
});
