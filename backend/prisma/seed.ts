import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import type { Prisma } from '../generated/prisma/client.js';
import { assertMatriculaDevUrl } from '../src/shared/infrastructure/local-database-url.js';
import { SeedDataError, seedDemoRequirementSet } from './seed-requirements.js';
import { assertExpectedData, ensureMigratedRecord, ensureRecord } from './seed-records.js';

const connectionString = assertMatriculaDevUrl(
  process.env.DATABASE_URL,
  'DATABASE_URL',
);

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

// Period, education level and grade IDs are created by the migrations.
const id = {
  admin: '10000000-0000-4000-8000-000000000001',
  guardian: '10000000-0000-4000-8000-000000000002',
  student: '20000000-0000-4000-8000-000000000001',
  period: '30000000-0000-4000-8000-000000000027',
  newType: '40000000-0000-4000-8000-000000000001',
  transferType: '40000000-0000-4000-8000-000000000002',
  newSet: '50000000-0000-4000-8000-000000000001',
  transferSet: '50000000-0000-4000-8000-000000000002',
  grade: '20000000-0000-4000-8000-000000000004',
  educationLevel: '10000000-0000-4000-8000-000000000002',
  sectionA: '70000000-0000-4000-8000-000000000001',
  sectionB: '70000000-0000-4000-8000-000000000002',
  vacancyA: '80000000-0000-4000-8000-000000000001',
  vacancyB: '80000000-0000-4000-8000-000000000002',
  adminRole: '90000000-0000-4000-8000-000000000001',
  guardianRole: '90000000-0000-4000-8000-000000000002',
} as const;

async function ensureSection(
  tx: Prisma.TransactionClient,
  sectionId: string,
  displayName: string,
): Promise<void> {
  const expected = { id: sectionId, gradeId: id.grade, displayName };
  const existing = await tx.section.findUnique({
    where: { id: sectionId },
    select: { id: true, gradeId: true, displayName: true },
  });

  if (existing) {
    assertExpectedData(`section ${displayName}`, existing, expected);
    return;
  }

  const matchingSection = await tx.section.findFirst({
    where: { gradeId: id.grade, displayName },
    select: { id: true },
  });
  if (matchingSection) {
    throw new SeedDataError(`A section named ${displayName} already exists for the demo grade under another ID.`);
  }

  await tx.section.create({ data: expected });
}

async function ensureVacancy(
  tx: Prisma.TransactionClient,
  vacancyId: string,
  sectionId: string,
  capacity: number,
): Promise<void> {
  const expected = {
    id: vacancyId,
    periodId: id.period,
    gradeId: id.grade,
    sectionId,
    capacity,
    occupiedCount: 0,
  };
  const existing = await tx.vacancy.findUnique({
    where: { id: vacancyId },
    select: {
      id: true,
      periodId: true,
      gradeId: true,
      sectionId: true,
      capacity: true,
      occupiedCount: true,
    },
  });

  if (existing) {
    assertExpectedData(`vacancy ${vacancyId}`, existing, expected);
    return;
  }

  const matchingVacancy = await tx.vacancy.findFirst({
    where: { periodId: id.period, gradeId: id.grade, sectionId },
    select: { id: true },
  });
  if (matchingVacancy) {
    throw new SeedDataError(`A vacancy already exists for demo section ${sectionId} under another ID.`);
  }

  await tx.vacancy.create({ data: expected });
}

async function seedDemoData(
  tx: Prisma.TransactionClient,
): Promise<['PUBLISHED' | 'PRESERVED', 'PUBLISHED' | 'PRESERVED']> {
  await ensureMigratedRecord(
    'academic period',
    () => tx.academicPeriod.findUnique({ where: { id: id.period }, select: { id: true, academicYear: true } }),
    { id: id.period, academicYear: 2027 },
  );
  await ensureMigratedRecord(
    'Primary education level',
    () => tx.educationLevel.findUnique({ where: { id: id.educationLevel }, select: { id: true, code: true, displayName: true, sortOrder: true } }),
    { id: id.educationLevel, code: 'PRIMARIA', displayName: 'Primaria', sortOrder: 2 },
  );
  await ensureMigratedRecord(
    'first Primary grade',
    () => tx.grade.findUnique({ where: { id: id.grade }, select: { id: true, educationLevelId: true, displayName: true, sortOrder: true } }),
    { id: id.grade, educationLevelId: id.educationLevel, displayName: '1.º grado', sortOrder: 1 },
  );

  await ensureRecord(
    'administrator role',
    () => tx.role.findUnique({ where: { id: id.adminRole }, select: { id: true, code: true, displayName: true } }),
    { id: id.adminRole, code: 'ADMINISTRADOR', displayName: 'Administrador de prueba' },
    () => tx.role.create({ data: { id: id.adminRole, code: 'ADMINISTRADOR', displayName: 'Administrador de prueba' } }),
  );
  await ensureRecord(
    'guardian role',
    () => tx.role.findUnique({ where: { id: id.guardianRole }, select: { id: true, code: true, displayName: true } }),
    { id: id.guardianRole, code: 'APODERADO', displayName: 'Apoderado de prueba' },
    () => tx.role.create({ data: { id: id.guardianRole, code: 'APODERADO', displayName: 'Apoderado de prueba' } }),
  );
  await ensureRecord(
    'administrator account',
    () => tx.userAccount.findUnique({ where: { id: id.admin }, select: { id: true, authSubject: true } }),
    { id: id.admin, authSubject: 'demo-admin-local' },
    () => tx.userAccount.create({ data: { id: id.admin, authSubject: 'demo-admin-local' } }),
  );
  await ensureRecord(
    'guardian account',
    () => tx.userAccount.findUnique({ where: { id: id.guardian }, select: { id: true, authSubject: true } }),
    { id: id.guardian, authSubject: 'demo-guardian-local' },
    () => tx.userAccount.create({ data: { id: id.guardian, authSubject: 'demo-guardian-local' } }),
  );
  await ensureRecord(
    'administrator role assignment',
    () => tx.userRole.findUnique({ where: { userId_roleId: { userId: id.admin, roleId: id.adminRole } }, select: { userId: true, roleId: true } }),
    { userId: id.admin, roleId: id.adminRole },
    () => tx.userRole.create({ data: { userId: id.admin, roleId: id.adminRole } }),
  );
  await ensureRecord(
    'guardian role assignment',
    () => tx.userRole.findUnique({ where: { userId_roleId: { userId: id.guardian, roleId: id.guardianRole } }, select: { userId: true, roleId: true } }),
    { userId: id.guardian, roleId: id.guardianRole },
    () => tx.userRole.create({ data: { userId: id.guardian, roleId: id.guardianRole } }),
  );
  await ensureRecord(
    'student',
    () => tx.student.findUnique({ where: { id: id.student }, select: { id: true } }),
    { id: id.student },
    () => tx.student.create({ data: { id: id.student } }),
  );
  await ensureRecord(
    'guardian-student link',
    () => tx.guardianStudent.findUnique({ where: { guardianUserId_studentId: { guardianUserId: id.guardian, studentId: id.student } }, select: { guardianUserId: true, studentId: true } }),
    { guardianUserId: id.guardian, studentId: id.student },
    () => tx.guardianStudent.create({ data: { guardianUserId: id.guardian, studentId: id.student } }),
  );

  await ensureRecord(
    'new enrollment type',
    () => tx.enrollmentType.findUnique({ where: { id: id.newType }, select: { id: true, code: true, displayName: true, isActive: true } }),
    { id: id.newType, code: 'NUEVO', displayName: 'Matrícula nueva (demo)', isActive: true },
    () => tx.enrollmentType.create({ data: { id: id.newType, code: 'NUEVO', displayName: 'Matrícula nueva (demo)', isActive: true } }),
  );
  await ensureRecord(
    'transfer enrollment type',
    () => tx.enrollmentType.findUnique({ where: { id: id.transferType }, select: { id: true, code: true, displayName: true, isActive: true } }),
    { id: id.transferType, code: 'TRASLADO', displayName: 'Traslado (demo)', isActive: true },
    () => tx.enrollmentType.create({ data: { id: id.transferType, code: 'TRASLADO', displayName: 'Traslado (demo)', isActive: true } }),
  );

  const newSetResult = await seedDemoRequirementSet(tx, {
    id: id.newSet,
    enrollmentTypeId: id.newType,
    label: 'Matrícula nueva (demo)',
    academicPeriodId: id.period,
    versionNo: 1,
    items: [
      { id: '51000000-0000-4000-8000-000000000001', name: 'Documento de identidad (ejemplo)', description: 'Requisito ilustrativo para pruebas', isRequired: true, displayOrder: 1 },
      { id: '51000000-0000-4000-8000-000000000002', name: 'Ficha de datos (ejemplo)', description: 'Requisito ilustrativo para pruebas', isRequired: true, displayOrder: 2 },
    ],
  });
  const transferSetResult = await seedDemoRequirementSet(tx, {
    id: id.transferSet,
    enrollmentTypeId: id.transferType,
    label: 'Traslado (demo)',
    academicPeriodId: id.period,
    versionNo: 1,
    items: [
      { id: '52000000-0000-4000-8000-000000000001', name: 'Constancia de estudios (ejemplo)', description: 'Requisito ilustrativo para pruebas', isRequired: true, displayOrder: 1 },
      { id: '52000000-0000-4000-8000-000000000002', name: 'Documento de identidad (ejemplo)', description: 'Requisito ilustrativo para pruebas', isRequired: true, displayOrder: 2 },
    ],
  });

  await ensureSection(tx, id.sectionA, 'A (demo)');
  await ensureSection(tx, id.sectionB, 'B (demo)');
  await ensureVacancy(tx, id.vacancyA, id.sectionA, 30);
  await ensureVacancy(tx, id.vacancyB, id.sectionB, 25);

  return [newSetResult, transferSetResult];
}

async function main(): Promise<void> {
  const [newSetResult, transferSetResult] = await prisma.$transaction(seedDemoData);
  console.log('Datos demostrativos creados o ya existentes en matricula_dev.');
  console.log('Conjuntos de requisitos:', newSetResult, transferSetResult);
  console.log('Apoderado demo: demo-guardian-local');
  console.log('Administrador demo: demo-admin-local');
  console.log('Estudiante ID:', id.student);
  console.log('Vacantes ID:', id.vacancyA, id.vacancyB);
}

main()
  .catch((error: unknown) => {
    if (error instanceof SeedDataError) {
      console.error(`Seed abortado: ${error.message}`);
    } else {
      console.error('Seed abortado; no se confirmó ningún cambio. Verifica las migraciones y las restricciones de la base local.');
    }
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
