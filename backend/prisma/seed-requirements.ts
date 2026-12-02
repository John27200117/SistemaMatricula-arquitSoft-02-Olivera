import type { Prisma } from '../generated/prisma/client.js';

export interface DemoRequirementSet {
  id: string;
  enrollmentTypeId: string;
  label: string;
  academicPeriodId: string;
  versionNo: number;
  items: Array<{
    id: string;
    name: string;
    description: string | null;
    isRequired: boolean;
    displayOrder: number;
  }>;
}

type SeedResult = 'PUBLISHED' | 'PRESERVED';

export class SeedDataError extends Error {}

function sameItems(
  stored: Array<{
    id: string;
    requirementSetId: string;
    name: string;
    description: string | null;
    isRequired: boolean;
    displayOrder: number;
  }>,
  expected: DemoRequirementSet['items'],
  setId: string,
): boolean {
  if (stored.length !== expected.length) return false;

  return expected.every((item) => {
    const match = stored.find((candidate) => candidate.id === item.id);
    return (
      match?.requirementSetId === setId &&
      match.name === item.name &&
      match.description === item.description &&
      match.isRequired === item.isRequired &&
      match.displayOrder === item.displayOrder
    );
  });
}

/** Creates the demo set once; preserves published history and rejects partial drafts. */
export async function seedDemoRequirementSet(
  tx: Prisma.TransactionClient,
  input: DemoRequirementSet,
): Promise<SeedResult> {
  const existing = await tx.requirementSet.findUnique({
    where: { id: input.id },
    select: {
      id: true,
      enrollmentTypeId: true,
      enrollmentTypeLabelSnapshot: true,
      academicPeriodId: true,
      versionNo: true,
      status: true,
    },
  });

  if (existing) {
    const identityMatches =
      existing.enrollmentTypeId === input.enrollmentTypeId &&
      existing.enrollmentTypeLabelSnapshot === input.label &&
      existing.academicPeriodId === input.academicPeriodId &&
      existing.versionNo === input.versionNo;
    if (!identityMatches) {
      throw new SeedDataError(`Demo requirement-set ID ${input.id} belongs to different data.`);
    }
    if (existing.status !== 'DRAFT') return 'PRESERVED';
  }

  if (existing) {
    const storedItems = await tx.requirementSetItem.findMany({
      where: { requirementSetId: input.id },
      select: {
        id: true,
        requirementSetId: true,
        name: true,
        description: true,
        isRequired: true,
        displayOrder: true,
      },
    });
    if (!sameItems(storedItems, input.items, input.id)) {
      throw new SeedDataError(`Draft demo requirement set ${input.id} has missing, extra, or different items.`);
    }
  }

  const publishedSibling = await tx.requirementSet.findFirst({
    where: {
      enrollmentTypeId: input.enrollmentTypeId,
      academicPeriodId: input.academicPeriodId,
      status: 'PUBLISHED',
    },
    select: { id: true },
  });
  if (publishedSibling && publishedSibling.id !== input.id) return 'PRESERVED';

  if (!existing) {
    await tx.requirementSet.create({
      data: {
        id: input.id,
        enrollmentTypeId: input.enrollmentTypeId,
        enrollmentTypeLabelSnapshot: input.label,
        academicPeriodId: input.academicPeriodId,
        versionNo: input.versionNo,
        status: 'DRAFT',
      },
    });

    for (const item of input.items) {
      await tx.requirementSetItem.create({
        data: { ...item, requirementSetId: input.id },
      });
    }
  }

  await tx.requirementSet.update({
    where: { id: input.id },
    data: { status: 'PUBLISHED', publishedAt: new Date() },
  });

  return 'PUBLISHED';
}
