import 'dotenv/config';
import { defineConfig } from 'prisma/config';
import { assertProductionPrismaCommand } from './src/shared/infrastructure/prisma-cli-safety.js';
import { assertSupabaseProductionDatabaseUrl } from './src/shared/infrastructure/production-database-url.js';

const invocation = assertProductionPrismaCommand(process.argv.slice(2));

const datasourceUrl = invocation.usesDatabase
  ? assertSupabaseProductionDatabaseUrl(
      process.env.DIRECT_URL,
      process.env.SUPABASE_DEMO_PROJECT_REF,
    )
  : '';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: datasourceUrl },
});
