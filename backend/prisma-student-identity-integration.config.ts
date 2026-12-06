import { config } from 'dotenv';
import { defineConfig } from 'prisma/config';
import { inspectPrismaCliArguments } from './src/shared/infrastructure/prisma-cli-safety.js';
import { studentIdentityIntegrationDatabaseUrl } from './scripts/student-identity-integration-database-url.js';

config({ path: '.env.test', override: false, quiet: true });
const invocation = inspectPrismaCliArguments(
  process.argv.slice(2),
  'prisma-student-identity-integration.config.ts',
);

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: invocation.usesDatabase ? studentIdentityIntegrationDatabaseUrl() : '' },
});
