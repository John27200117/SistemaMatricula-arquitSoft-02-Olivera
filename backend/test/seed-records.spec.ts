import { jest } from '@jest/globals';
import { ensureMigratedRecord, ensureRecord } from '../prisma/seed-records.js';
import { SeedDataError } from '../prisma/seed-requirements.js';

describe('seed record guards', () => {
  const expected = { id: 'demo-id', code: 'DEMO', isActive: true };

  it('does not create or update a matching existing record', async () => {
    const create = jest.fn(async (): Promise<unknown> => undefined);
    const update = jest.fn();

    await expect(ensureRecord(
      'demo item',
      async () => ({ ...expected }),
      expected,
      create,
    )).resolves.toBeUndefined();

    expect(create).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('aborts on an ID collision with different content without creating over it', async () => {
    const create = jest.fn(async (): Promise<unknown> => undefined);

    await expect(ensureRecord(
      'demo item',
      async () => ({ ...expected, isActive: false }),
      expected,
      create,
    )).rejects.toBeInstanceOf(SeedDataError);

    expect(create).not.toHaveBeenCalled();
  });

  it('creates a missing demo item exactly once', async () => {
    const create = jest.fn(async (): Promise<unknown> => undefined);
    const findExisting = jest.fn(async (): Promise<typeof expected | null> => null);

    await ensureRecord('demo item', findExisting, expected, create);

    expect(create).toHaveBeenCalledTimes(1);
  });

  it('requires migrated catalog records to exist and match without writing', async () => {
    const create = jest.fn();
    await expect(ensureMigratedRecord('period', async () => null, expected))
      .rejects.toThrow(/is missing/);
    await expect(ensureMigratedRecord('period', async () => ({ ...expected, code: 'OTHER' }), expected))
      .rejects.toThrow(/canonical catalog/);
    expect(create).not.toHaveBeenCalled();
  });
});
