import { defineConfig } from 'prisma/config';
import { inspectPrismaCliArguments } from './src/shared/infrastructure/prisma-cli-safety.js';
import { documentIntegrationDatabaseUrl } from './scripts/document-integration-database-url.js';

const invocation = inspectPrismaCliArguments(
  process.argv.slice(2),
  'prisma-document-integration.config.ts',
);
const datasourceUrl = invocation.usesDatabase ? documentIntegrationDatabaseUrl() : '';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: datasourceUrl },
});
