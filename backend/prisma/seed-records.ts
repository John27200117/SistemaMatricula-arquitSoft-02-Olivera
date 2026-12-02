import { SeedDataError } from './seed-requirements.js';

export function assertExpectedData(
  label: string,
  existing: object,
  expected: object,
): void {
  const actual = existing as Record<string, unknown>;
  const mismatch = Object.entries(expected).some(
    ([field, value]) => actual[field] !== value,
  );
  if (mismatch) {
    throw new SeedDataError(`Existing demo ${label} does not match the expected data.`);
  }
}

/** Creates a demo record only if absent; existing records are verified, never updated. */
export async function ensureRecord<T extends object>(
  label: string,
  findExisting: () => Promise<T | null>,
  expected: T,
  create: () => Promise<unknown>,
): Promise<void> {
  const existing = await findExisting();
  if (!existing) {
    await create();
    return;
  }
  assertExpectedData(label, existing, expected);
}

export async function ensureMigratedRecord<T extends object>(
  label: string,
  findExisting: () => Promise<T | null>,
  expected: T,
): Promise<void> {
  const existing = await findExisting();
  if (!existing) {
    throw new SeedDataError(`Migrated ${label} is missing; apply the project migrations first.`);
  }

  try {
    assertExpectedData(label, existing, expected);
  } catch {
    throw new SeedDataError(`Migrated ${label} does not match the canonical catalog.`);
  }
}
