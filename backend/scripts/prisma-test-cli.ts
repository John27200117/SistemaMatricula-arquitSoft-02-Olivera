import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertTestPrismaCommand } from '../src/shared/infrastructure/prisma-cli-safety.js';

const args = process.argv.slice(2);
assertTestPrismaCommand(args);

const backendRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const prismaCli = resolve(backendRoot, 'node_modules/prisma/build/index.js');
const result = spawnSync(
  process.execPath,
  [prismaCli, ...args, '--config=prisma-test.config.ts'],
  {
    cwd: backendRoot,
    env: {
      ...process.env,
      DOTENV_CONFIG_PATH: resolve(backendRoot, '.env.test'),
    },
    stdio: 'inherit',
  },
);

if (result.error) {
  console.error('Could not start Prisma with the isolated test configuration.');
  process.exitCode = 1;
} else {
  process.exitCode = result.status ?? 1;
}
