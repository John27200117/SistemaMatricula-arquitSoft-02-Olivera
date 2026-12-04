import {
  assertProductionPrismaCommand,
  assertTestPrismaCommand,
  inspectPrismaCliArguments,
} from '../src/shared/infrastructure/prisma-cli-safety.js';

describe('Prisma CLI safety', () => {
  it.each([
    ['migrate', 'dev', '--url', 'postgresql://someone@remote.test/db'],
    ['db', 'push', '--url=postgresql://someone@remote.test/db'],
    ['--config=prisma7.config.ts', 'migrate', 'deploy', '--url', 'remote'],
    ['migrate', 'diff', '--from-url', 'postgresql://remote/db', '--to-schema', 'prisma/schema.prisma'],
    ['migrate', 'diff', '--to-url=postgresql://remote/db', '--from-empty'],
    ['migrate', 'dev', '--shadow-database-url', 'postgresql://remote/shadow'],
    ['studio', '--url', 'postgresql://remote/db'],
  ])('rejects connection overrides regardless of command/argument order: %j', (...args) => {
    expect(() => inspectPrismaCliArguments(args, 'prisma7.config.ts')).toThrow(/connection override/);
  });

  it.each([
    ['--config', 'prisma-test.config.ts', 'migrate', 'status'],
    ['--config=./prisma-test.config.ts', 'db', 'pull'],
    ['migrate', 'dev', '--config=prisma-test.config.ts'],
  ])('recognizes commands with configuration options in different positions: %j', (...args) => {
    expect(inspectPrismaCliArguments(args, 'prisma-test.config.ts').usesDatabase).toBe(true);
  });

  it.each([
    ['--config', 'prisma7.config.ts', 'migrate', 'deploy'],
    ['migrate', 'dev', '--config=../prisma7.config.ts'],
  ])('rejects selecting a different config when this guard is loaded: %j', (...args) => {
    expect(() => inspectPrismaCliArguments(args, 'prisma-test.config.ts')).toThrow(/must use prisma-test.config.ts/);
  });

  it.each([
    ['db', 'push'],
    ['db', 'pull'],
    ['db', 'execute'],
    ['db', 'seed'],
    ['migrate', 'dev'],
    ['migrate', 'deploy'],
    ['migrate', 'reset'],
    ['migrate', 'resolve'],
    ['migrate', 'status'],
    ['migrate', 'diff'],
    ['studio'],
  ])('classifies %s %s as a database command', (...args) => {
    expect(inspectPrismaCliArguments(args, 'prisma7.config.ts').usesDatabase).toBe(true);
  });

  it('validates the shadow URL for migrate dev only', () => {
    expect(inspectPrismaCliArguments(['migrate', 'dev'], 'prisma-test.config.ts').needsShadowDatabase).toBe(true);
    expect(inspectPrismaCliArguments(['migrate', 'deploy'], 'prisma-test.config.ts').needsShadowDatabase).toBe(false);
  });

  it.each([
    ['generate'],
    ['validate'],
    ['format'],
    ['--version'],
    ['migrate', '--help'],
  ])('allows offline Prisma command %j without a database URL', (...args) => {
    expect(inspectPrismaCliArguments(args, 'prisma7.config.ts').usesDatabase).toBe(false);
  });

  it.each([
    ['migrate', 'deploy', '--config=prisma7.config.ts'],
    ['db', 'push', '--url=postgresql://remote/db'],
    ['migrate', 'diff', '--from-url', 'postgresql://remote/db'],
  ])('the test wrapper blocks non-test configuration or URL selection: %j', (...args) => {
    expect(() => assertTestPrismaCommand(args)).toThrow();
  });

  it.each([
    ['migrate', 'deploy'],
    ['--config=prisma-production.config.ts', 'migrate', 'status'],
  ])('allows reviewed production migration command %j', (...args) => {
    expect(assertProductionPrismaCommand(args).usesDatabase).toBe(true);
  });

  it.each([
    ['db', 'push'],
    ['migrate', 'dev'],
    ['migrate', 'reset'],
    ['--config=prisma-test.config.ts', 'migrate', 'deploy'],
  ])('rejects other production Prisma commands/configurations %j', (...args) => {
    expect(() => assertProductionPrismaCommand(args)).toThrow();
  });
});
