import { jest } from '@jest/globals';
import type { Prisma } from '../generated/prisma/client.js';
import { seedDemoRequirementSet } from '../prisma/seed-requirements.js';

describe('seedDemoRequirementSet', () => {
  const demoSet = {
    id: '50000000-0000-4000-8000-000000000001',
    enrollmentTypeId: '40000000-0000-4000-8000-000000000001',
    label: 'Matrícula nueva (demo)',
    academicPeriodId: '30000000-0000-4000-8000-000000000027',
    versionNo: 1,
    items: [
      {
        id: '51000000-0000-4000-8000-000000000001',
        name: 'Documento de identidad (ejemplo)',
        description: 'Requisito ilustrativo para pruebas',
        isRequired: true,
        displayOrder: 1,
      },
    ],
  };

  const matchingSet = (status: string) => ({
    id: demoSet.id,
    enrollmentTypeId: demoSet.enrollmentTypeId,
    enrollmentTypeLabelSnapshot: demoSet.label,
    academicPeriodId: demoSet.academicPeriodId,
    versionNo: demoSet.versionNo,
    status,
  });

  const matchingItem = {
    ...demoSet.items[0],
    requirementSetId: demoSet.id,
  };

  function transactionMock() {
    return {
      requirementSet: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      requirementSetItem: {
        findMany: jest.fn(),
        create: jest.fn(),
      },
    } as unknown as Prisma.TransactionClient;
  }

  it.each(['PUBLISHED', 'SUPERSEDED'])('leaves a matching %s set and its items untouched', async (status) => {
    const tx = transactionMock();
    jest.mocked(tx.requirementSet.findUnique).mockResolvedValue(matchingSet(status) as never);

    await expect(seedDemoRequirementSet(tx, demoSet)).resolves.toBe('PRESERVED');
    expect(tx.requirementSet.findFirst).not.toHaveBeenCalled();
    expect(tx.requirementSet.update).not.toHaveBeenCalled();
    expect(tx.requirementSetItem.findMany).not.toHaveBeenCalled();
    expect(tx.requirementSetItem.create).not.toHaveBeenCalled();
  });

  it('preserves an existing published sibling for the same type and period', async () => {
    const tx = transactionMock();
    jest.mocked(tx.requirementSet.findUnique).mockResolvedValue(null);
    jest.mocked(tx.requirementSet.findFirst).mockResolvedValue({ id: 'other-set' } as never);

    await expect(seedDemoRequirementSet(tx, demoSet)).resolves.toBe('PRESERVED');
    expect(tx.requirementSet.create).not.toHaveBeenCalled();
    expect(tx.requirementSet.update).not.toHaveBeenCalled();
    expect(tx.requirementSetItem.create).not.toHaveBeenCalled();
  });

  it('validates a complete draft then preserves it when a published sibling exists', async () => {
    const tx = transactionMock();
    jest.mocked(tx.requirementSet.findUnique).mockResolvedValue(matchingSet('DRAFT') as never);
    jest.mocked(tx.requirementSetItem.findMany).mockResolvedValue([matchingItem] as never);
    jest.mocked(tx.requirementSet.findFirst).mockResolvedValue({ id: 'published-sibling' } as never);

    await expect(seedDemoRequirementSet(tx, demoSet)).resolves.toBe('PRESERVED');
    expect(tx.requirementSet.update).not.toHaveBeenCalled();
    expect(tx.requirementSetItem.create).not.toHaveBeenCalled();
  });

  it('creates a set and items, then publishes the draft', async () => {
    const tx = transactionMock();
    jest.mocked(tx.requirementSet.findUnique).mockResolvedValue(null);
    jest.mocked(tx.requirementSet.findFirst).mockResolvedValue(null);

    await expect(seedDemoRequirementSet(tx, demoSet)).resolves.toBe('PUBLISHED');
    expect(tx.requirementSet.create).toHaveBeenCalledWith({
      data: {
        id: demoSet.id,
        enrollmentTypeId: demoSet.enrollmentTypeId,
        enrollmentTypeLabelSnapshot: demoSet.label,
        academicPeriodId: demoSet.academicPeriodId,
        versionNo: demoSet.versionNo,
        status: 'DRAFT',
      },
    });
    expect(tx.requirementSetItem.create).toHaveBeenCalledTimes(1);
    expect(tx.requirementSet.update).toHaveBeenCalledWith({
      where: { id: demoSet.id },
      data: { status: 'PUBLISHED', publishedAt: expect.any(Date) },
    });
  });

  it('is idempotent on a second run after publishing', async () => {
    const tx = transactionMock();
    jest.mocked(tx.requirementSet.findUnique)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(matchingSet('PUBLISHED') as never);
    jest.mocked(tx.requirementSet.findFirst).mockResolvedValue(null);

    await expect(seedDemoRequirementSet(tx, demoSet)).resolves.toBe('PUBLISHED');
    await expect(seedDemoRequirementSet(tx, demoSet)).resolves.toBe('PRESERVED');
    expect(tx.requirementSet.create).toHaveBeenCalledTimes(1);
    expect(tx.requirementSetItem.create).toHaveBeenCalledTimes(1);
    expect(tx.requirementSet.update).toHaveBeenCalledTimes(1);
  });

  it('publishes a complete matching draft without rewriting its items', async () => {
    const tx = transactionMock();
    jest.mocked(tx.requirementSet.findUnique).mockResolvedValue(matchingSet('DRAFT') as never);
    jest.mocked(tx.requirementSet.findFirst).mockResolvedValue(null);
    jest.mocked(tx.requirementSetItem.findMany).mockResolvedValue([matchingItem] as never);

    await expect(seedDemoRequirementSet(tx, demoSet)).resolves.toBe('PUBLISHED');
    expect(tx.requirementSet.create).not.toHaveBeenCalled();
    expect(tx.requirementSetItem.create).not.toHaveBeenCalled();
    expect(tx.requirementSet.update).toHaveBeenCalledTimes(1);
  });

  it('aborts for an incomplete or unexpected draft instead of repairing it', async () => {
    const tx = transactionMock();
    jest.mocked(tx.requirementSet.findUnique).mockResolvedValue(matchingSet('DRAFT') as never);
    jest.mocked(tx.requirementSet.findFirst).mockResolvedValue(null);
    jest.mocked(tx.requirementSetItem.findMany).mockResolvedValue([] as never);

    await expect(seedDemoRequirementSet(tx, demoSet)).rejects.toThrow(/missing, extra, or different items/);
    expect(tx.requirementSetItem.create).not.toHaveBeenCalled();
    expect(tx.requirementSet.update).not.toHaveBeenCalled();
  });

  it('rejects a draft that has additional items', async () => {
    const tx = transactionMock();
    jest.mocked(tx.requirementSet.findUnique).mockResolvedValue(matchingSet('DRAFT') as never);
    jest.mocked(tx.requirementSet.findFirst).mockResolvedValue(null);
    jest.mocked(tx.requirementSetItem.findMany).mockResolvedValue([
      matchingItem,
      { ...matchingItem, id: 'unexpected-item', name: 'Unexpected item' },
    ] as never);

    await expect(seedDemoRequirementSet(tx, demoSet)).rejects.toThrow(/missing, extra, or different items/);
    expect(tx.requirementSetItem.create).not.toHaveBeenCalled();
    expect(tx.requirementSet.update).not.toHaveBeenCalled();
  });

  it('rejects a draft whose existing item was modified', async () => {
    const tx = transactionMock();
    jest.mocked(tx.requirementSet.findUnique).mockResolvedValue(matchingSet('DRAFT') as never);
    jest.mocked(tx.requirementSet.findFirst).mockResolvedValue(null);
    jest.mocked(tx.requirementSetItem.findMany).mockResolvedValue([
      { ...matchingItem, description: 'Changed description' },
    ] as never);

    await expect(seedDemoRequirementSet(tx, demoSet)).rejects.toThrow(/missing, extra, or different items/);
    expect(tx.requirementSetItem.create).not.toHaveBeenCalled();
    expect(tx.requirementSet.update).not.toHaveBeenCalled();
  });

  it('rejects an incomplete draft even when another published set exists', async () => {
    const tx = transactionMock();
    jest.mocked(tx.requirementSet.findUnique).mockResolvedValue(matchingSet('DRAFT') as never);
    jest.mocked(tx.requirementSetItem.findMany).mockResolvedValue([] as never);

    await expect(seedDemoRequirementSet(tx, demoSet)).rejects.toThrow(/missing, extra, or different items/);
    expect(tx.requirementSet.findFirst).not.toHaveBeenCalled();
    expect(tx.requirementSet.update).not.toHaveBeenCalled();
  });

  it('aborts when a demo set ID belongs to different data', async () => {
    const tx = transactionMock();
    jest.mocked(tx.requirementSet.findUnique).mockResolvedValue({
      ...matchingSet('DRAFT'),
      enrollmentTypeId: 'different-type',
    } as never);

    await expect(seedDemoRequirementSet(tx, demoSet)).rejects.toThrow(/belongs to different data/);
    expect(tx.requirementSet.update).not.toHaveBeenCalled();
    expect(tx.requirementSetItem.create).not.toHaveBeenCalled();
  });
});
