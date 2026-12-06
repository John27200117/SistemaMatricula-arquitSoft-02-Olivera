import { config } from 'dotenv';
import { defineConfig } from 'prisma/config';
import { inspectPrismaCliArguments } from './src/shared/infrastructure/prisma-cli-safety.js';
import { documentApprovalIntegrationDatabaseUrl } from './scripts/document-approval-integration-database-url.js';

config({ path: '.env.test', override: false, quiet: true });
const invocation = inspectPrismaCliArguments(
  process.argv.slice(2),
  'prisma-document-approval-integration.config.ts',
);

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: invocation.usesDatabase ? documentApprovalIntegrationDatabaseUrl() : '' },
});
