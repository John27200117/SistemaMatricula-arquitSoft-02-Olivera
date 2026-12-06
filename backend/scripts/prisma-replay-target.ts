/** Fail-closed destination guard for the disposable PostgreSQL migration replay. */
export const REPLAY_DATABASE_NAME = 'matricula_migration_replay_it';
export const REPLAY_DATABASE_HOST = '127.0.0.1';
export const REPLAY_DATABASE_PORT = '5547';
export const REPLAY_DATABASE_USER = 'replay_user';
export const REPLAY_DATABASE_ENV = 'MATRICULA_REPLAY_DATABASE_URL';

export function assertReplayDatabaseUrl(value: string | undefined): string {
  const fail = (): never => {
    throw new Error(
      `${REPLAY_DATABASE_ENV} must target ${REPLAY_DATABASE_USER}@${REPLAY_DATABASE_HOST}:${REPLAY_DATABASE_PORT}/${REPLAY_DATABASE_NAME} with schema=public.`,
    );
  };

  if (!value || value.trim() !== value) return fail();

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return fail();
  }

  const queryEntries = [...url.searchParams.entries()];
  if (
    (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') ||
    url.hostname !== REPLAY_DATABASE_HOST ||
    url.port !== REPLAY_DATABASE_PORT ||
    url.pathname !== `/${REPLAY_DATABASE_NAME}` ||
    url.username !== REPLAY_DATABASE_USER ||
    url.password.length === 0 ||
    url.hash !== '' ||
    queryEntries.length !== 1 ||
    queryEntries[0]?.[0] !== 'schema' ||
    queryEntries[0]?.[1] !== 'public'
  ) {
    return fail();
  }

  return value;
}
