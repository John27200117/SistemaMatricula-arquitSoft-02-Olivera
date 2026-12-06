import type { NewStudentApplicant } from '../services/enrollment-catalog';

export interface ApplicantDraft {
  givenNames: string;
  paternalSurname: string;
  maternalSurname: string;
  documentType: string;
  documentNumber: string;
  birthDate: string;
  sex: string;
  birthPlace: string;
  department: string;
  province: string;
  district: string;
  address: string;
  identityDocuments: { documentType: string; documentNumber: string }[];
  disabilityDeclared: '' | 'true' | 'false';
  supportingDocumentTypes: string[];
}

export const emptyApplicantDraft: ApplicantDraft = {
  givenNames: '', paternalSurname: '', maternalSurname: '', documentType: '',
  documentNumber: '', birthDate: '', sex: '', birthPlace: '', department: '',
  province: '', district: '', address: '', identityDocuments: [],
  disabilityDeclared: '', supportingDocumentTypes: [],
};

export const applicantTextFields: { name: keyof Pick<ApplicantDraft,
  'givenNames' | 'paternalSurname' | 'maternalSurname' | 'documentType' |
  'documentNumber' | 'birthDate' | 'sex' | 'birthPlace' | 'department' |
  'province' | 'district' | 'address'>; label: string; type?: string }[] = [
  { name: 'givenNames', label: 'Nombres' },
  { name: 'paternalSurname', label: 'Apellido paterno' },
  { name: 'maternalSurname', label: 'Apellido materno' },
  { name: 'documentType', label: 'Tipo de documento principal' },
  { name: 'documentNumber', label: 'Número de documento principal' },
  { name: 'birthDate', label: 'Fecha de nacimiento', type: 'date' },
  { name: 'sex', label: 'Sexo' },
  { name: 'birthPlace', label: 'Lugar de nacimiento' },
  { name: 'department', label: 'Departamento' },
  { name: 'province', label: 'Provincia' },
  { name: 'district', label: 'Distrito' },
  { name: 'address', label: 'Dirección actual' },
];

export function buildNewStudentApplicant(draft: ApplicantDraft): NewStudentApplicant {
  const applicant: NewStudentApplicant = {};
  for (const field of applicantTextFields) {
    const value = draft[field.name].trim();
    if (value) applicant[field.name] = value;
  }
  const identityDocuments = draft.identityDocuments
    .map(({ documentType, documentNumber }) => ({
      ...(documentType.trim() && { documentType: documentType.trim() }),
      ...(documentNumber.trim() && { documentNumber: documentNumber.trim() }),
    }))
    .filter((document) => Object.keys(document).length > 0);
  if (identityDocuments.length) applicant.identityDocuments = identityDocuments;

  const supportingDocumentTypes = draft.supportingDocumentTypes
    .map((documentType) => documentType.trim())
    .filter(Boolean);
  const disability = {
    ...(draft.disabilityDeclared !== '' && { declared: draft.disabilityDeclared === 'true' }),
    ...(supportingDocumentTypes.length > 0 && { supportingDocumentTypes }),
  };
  if (Object.keys(disability).length > 0) applicant.disability = disability;
  return applicant;
}

export function applicantDraftFromData(value: unknown): ApplicantDraft {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return { ...emptyApplicantDraft };
  const data = value as Record<string, unknown>;
  const stringValue = (key: string) => typeof data[key] === 'string' ? data[key] as string : '';
  const documents = Array.isArray(data.identityDocuments) ? data.identityDocuments : [];
  const disability = data.disability !== null && typeof data.disability === 'object' && !Array.isArray(data.disability)
    ? data.disability as Record<string, unknown>
    : {};
  return {
    ...emptyApplicantDraft,
    ...Object.fromEntries(applicantTextFields.map(({ name }) => [name, stringValue(name)])) as Pick<ApplicantDraft,
      'givenNames' | 'paternalSurname' | 'maternalSurname' | 'documentType' | 'documentNumber' |
      'birthDate' | 'sex' | 'birthPlace' | 'department' | 'province' | 'district' | 'address'>,
    identityDocuments: documents.flatMap((item) => {
      if (item === null || typeof item !== 'object' || Array.isArray(item)) return [];
      const record = item as Record<string, unknown>;
      return [{
        documentType: typeof record.documentType === 'string' ? record.documentType : '',
        documentNumber: typeof record.documentNumber === 'string' ? record.documentNumber : '',
      }];
    }),
    disabilityDeclared: typeof disability.declared === 'boolean' ? String(disability.declared) as 'true' | 'false' : '',
    supportingDocumentTypes: Array.isArray(disability.supportingDocumentTypes)
      ? disability.supportingDocumentTypes.filter((item): item is string => typeof item === 'string')
      : [],
  };
}

export function buildNewStudentApplicantPatch(
  draft: ApplicantDraft,
  originalValue: unknown,
): NewStudentApplicant {
  const original = originalValue !== null && typeof originalValue === 'object' && !Array.isArray(originalValue)
    ? originalValue as Record<string, unknown>
    : {};
  const patch: NewStudentApplicant = {};

  for (const { name } of applicantTextFields) {
    const value = draft[name].trim();
    const previous = typeof original[name] === 'string' ? original[name] : '';
    if (value !== previous) patch[name] = value;
  }

  const identityDocuments = draft.identityDocuments
    .map(({ documentType, documentNumber }) => ({
      ...(documentType.trim() && { documentType: documentType.trim() }),
      ...(documentNumber.trim() && { documentNumber: documentNumber.trim() }),
    }))
    .filter((document) => Object.keys(document).length > 0);
  const originalDocuments = Array.isArray(original.identityDocuments) ? original.identityDocuments : [];
  if (JSON.stringify(identityDocuments) !== JSON.stringify(originalDocuments)) {
    patch.identityDocuments = identityDocuments;
  }

  const originalDisability = original.disability !== null && typeof original.disability === 'object' && !Array.isArray(original.disability)
    ? original.disability as Record<string, unknown>
    : {};
  const disabilityPatch: NonNullable<NewStudentApplicant['disability']> = {};
  if (draft.disabilityDeclared !== '' && String(draft.disabilityDeclared === 'true') !== String(originalDisability.declared)) {
    disabilityPatch.declared = draft.disabilityDeclared === 'true';
  }
  const supportingDocumentTypes = draft.supportingDocumentTypes.map((item) => item.trim()).filter(Boolean);
  const originalSupportingTypes = Array.isArray(originalDisability.supportingDocumentTypes)
    ? originalDisability.supportingDocumentTypes
    : [];
  if (JSON.stringify(supportingDocumentTypes) !== JSON.stringify(originalSupportingTypes)) {
    disabilityPatch.supportingDocumentTypes = supportingDocumentTypes;
  }
  if (Object.keys(disabilityPatch).length > 0) patch.disability = disabilityPatch;
  return patch;
}

export function validateNewStudentRequest(
  vacancyId: string,
  enrollmentTypeId: string,
  draft: ApplicantDraft,
): string[] {
  const errors: string[] = [];
  const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuidV4.test(enrollmentTypeId)) errors.push('Selecciona un tipo de matrícula válido.');
  if (!uuidV4.test(vacancyId)) errors.push('Selecciona una vacante válida.');
  if (draft.birthDate && !/^\d{4}-\d{2}-\d{2}$/.test(draft.birthDate)) {
    errors.push('La fecha de nacimiento debe tener un formato de fecha válido.');
  } else if (draft.birthDate) {
    const [year, month, day] = draft.birthDate.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
      errors.push('La fecha de nacimiento no es válida.');
    }
  }
  return errors;
}
