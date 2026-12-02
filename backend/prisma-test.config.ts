import 'dotenv/config';
import { defineConfig } from 'prisma/config';
import { inspectPrismaCliArguments } from './src/shared/infrastructure/prisma-cli-safety.js';
import {
  assertMatriculaTestShadowUrl,
  assertMatriculaTestUrl,
} from './src/shared/infrastructure/local-database-url.js';

// Direct CLI use with another --config loads that other file before this guard;
// official test invocations go through the guarded npm prisma:test wrapper.
const invocation = inspectPrismaCliArguments(process.argv.slice(2), 'prisma-test.config.ts');

const datasourceUrl = invocation.usesDatabase
  ? assertMatriculaTestUrl(process.env.MATRICULA_TEST_DATABASE_URL)
  : '';

const shadowDatabaseUrl = invocation.needsShadowDatabase
  ? assertMatriculaTestShadowUrl(process.env.MATRICULA_TEST_SHADOW_DATABASE_URL)
  : undefined;

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: datasourceUrl,
    ...(shadowDatabaseUrl ? { shadowDatabaseUrl } : {}),
  },
});
