export interface PrismaCliInvocation {
  command: string;
  subcommand?: string;
  usesDatabase: boolean;
  needsShadowDatabase: boolean;
  isHelp: boolean;
}

const DATABASE_COMMANDS = new Set(['db', 'migrate', 'studio']);
const KNOWN_ROOT_COMMANDS = new Set([
  'db', 'migrate', 'studio', 'generate', 'validate', 'format', 'version',
  'init', 'debug', 'mcp', 'dev', 'telemetry', 'platform',
]);
const URL_OVERRIDE_FLAGS = new Set([
  '--url', '--from-url', '--to-url', '--shadow-database-url',
  '--datasource-url', '--direct-url',
]);

function optionName(argument: string): string {
  const equalsIndex = argument.indexOf('=');
  return (equalsIndex < 0 ? argument : argument.slice(0, equalsIndex)).toLowerCase();
}

function validateConfigArgument(args: readonly string[], expectedConfig: string): void {
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (optionName(argument) !== '--config' && argument.toLowerCase() !== '-c') continue;

    const selectedConfig = argument.includes('=')
      ? argument.slice(argument.indexOf('=') + 1)
      : args[index + 1];
    if (!selectedConfig) throw new Error('The Prisma --config option requires a value.');

    const normalized = selectedConfig.replaceAll('\\', '/');
    if (normalized !== expectedConfig && normalized !== `./${expectedConfig}`) {
      throw new Error(`This command must use ${expectedConfig}.`);
    }
    if (!argument.includes('=')) index += 1;
  }
}

/** Rejects CLI connection overrides before selecting a validated datasource. */
export function inspectPrismaCliArguments(
  args: readonly string[],
  expectedConfig: string,
): PrismaCliInvocation {
  validateConfigArgument(args, expectedConfig);

  for (const argument of args) {
    const name = optionName(argument);
    if (
      URL_OVERRIDE_FLAGS.has(name) ||
      (/^--.*(?:url|datasource|connection)(?:-|$)/i.test(name) && name !== '--config')
    ) {
      throw new Error(`Prisma connection override ${name} is disabled; use ${expectedConfig}.`);
    }
  }

  const positional: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (!argument.startsWith('-')) {
      positional.push(argument);
      continue;
    }

    const name = optionName(argument);
    const hasInlineValue = argument.includes('=');
    if (!hasInlineValue && ['--config', '-c', '--schema'].includes(name)) index += 1;
  }

  if (args.some((argument) => ['--help', '-h', '--version'].includes(argument))) {
    return { command: 'help', usesDatabase: false, needsShadowDatabase: false, isHelp: true };
  }

  if (args.length === 0) {
    throw new Error('A Prisma command is required.');
  }

  const commandIndex = positional.findIndex((token) => KNOWN_ROOT_COMMANDS.has(token.toLowerCase()));
  if (commandIndex < 0) {
    throw new Error('Unrecognized Prisma command; database operations require a reviewed command and configuration.');
  }

  const command = positional[commandIndex].toLowerCase();
  const subcommand = DATABASE_COMMANDS.has(command)
    ? positional[commandIndex + 1]?.toLowerCase()
    : undefined;
  const isHelp = args.some((argument) => argument === '--help' || argument === '-h');
  const usesDatabase = DATABASE_COMMANDS.has(command) && !isHelp;

  return {
    command,
    ...(subcommand ? { subcommand } : {}),
    usesDatabase,
    needsShadowDatabase: usesDatabase && command === 'migrate' && subcommand === 'dev',
    isHelp,
  };
}

/** Guard used by the official test runner; it never accepts a config override. */
export function assertTestPrismaCommand(args: readonly string[]): void {
  inspectPrismaCliArguments(args, 'prisma-test.config.ts');
}

/** Production config is limited to non-destructive migration deploy/status commands. */
export function assertProductionPrismaCommand(args: readonly string[]): PrismaCliInvocation {
  const invocation = inspectPrismaCliArguments(args, 'prisma-production.config.ts');
  if (
    invocation.usesDatabase &&
    (invocation.command !== 'migrate' || !['deploy', 'status'].includes(invocation.subcommand ?? ''))
  ) {
    throw new Error('Production Prisma config only permits migrate deploy and migrate status.');
  }
  return invocation;
}
