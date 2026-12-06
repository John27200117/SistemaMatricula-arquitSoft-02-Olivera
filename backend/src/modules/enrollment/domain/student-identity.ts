/**
 * Mirrors PostgreSQL UPPER(BTRIM(value)): only outer ASCII spaces are
 * trimmed; internal spacing and punctuation remain part of the identity.
 */
export function normalizeStudentIdentityPart(value: string): string {
  return value.replace(/^ +| +$/g, '').toUpperCase();
}

export function normalizeStudentIdentity(documentType: string, documentNumber: string) {
  return {
    documentType: normalizeStudentIdentityPart(documentType),
    documentNumber: normalizeStudentIdentityPart(documentNumber),
  };
}

export function studentIdentityKey(documentType: string, documentNumber: string): string {
  const normalized = normalizeStudentIdentity(documentType, documentNumber);
  return JSON.stringify([normalized.documentType, normalized.documentNumber]);
}
