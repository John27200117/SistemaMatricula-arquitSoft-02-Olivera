import { BadRequestException } from '@nestjs/common';

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
};

export interface DeclaredDocumentFile {
  fileExtension: string;
  contentType: string;
  sizeBytes: number;
}

export function validateDocumentDeclaration(input: DeclaredDocumentFile): string {
  const extension = input.fileExtension.replace(/^\./, '').toLowerCase();
  const expectedMime = MIME_BY_EXTENSION[extension];
  if (!expectedMime || input.contentType !== expectedMime) {
    throw new BadRequestException('La extensión y el tipo de archivo no coinciden con los formatos permitidos.');
  }
  if (!Number.isSafeInteger(input.sizeBytes) || input.sizeBytes < 1 || input.sizeBytes > MAX_DOCUMENT_BYTES) {
    throw new BadRequestException('El archivo debe tener un tamaño entre 1 byte y 10 MB.');
  }
  return expectedMime;
}

export function detectDocumentMime(bytes: Uint8Array): string | null {
  if (bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) {
    return 'application/pdf';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return 'image/png';
  }
  return null;
}

export function validateStoredDocument(
  bytes: Uint8Array,
  declared: DeclaredDocumentFile,
  storedContentType: string | null,
): string {
  const expectedMime = validateDocumentDeclaration(declared);
  const detectedMime = detectDocumentMime(bytes);
  if (!detectedMime || detectedMime !== expectedMime) {
    throw new BadRequestException('El contenido del archivo no coincide con su extensión y tipo declarados.');
  }
  if (storedContentType && storedContentType.split(';')[0].trim().toLowerCase() !== detectedMime) {
    throw new BadRequestException('El tipo MIME almacenado no coincide con el contenido real del archivo.');
  }
  if (bytes.byteLength !== declared.sizeBytes || bytes.byteLength > MAX_DOCUMENT_BYTES) {
    throw new BadRequestException('El tamaño real del archivo no coincide con el declarado o supera 10 MB.');
  }
  return detectedMime;
}
