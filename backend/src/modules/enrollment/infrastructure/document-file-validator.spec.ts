import { BadRequestException } from '@nestjs/common';
import { detectDocumentMime, validateDocumentDeclaration, validateStoredDocument } from './document-file-validator.js';

describe('document-file-validator', () => {
  it.each([
    ['pdf', 'application/pdf'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['png', 'image/png'],
  ])('accepts allowed declaration %s', (fileExtension, contentType) => {
    expect(validateDocumentDeclaration({ fileExtension, contentType, sizeBytes: 100 })).toBe(contentType);
  });

  it('rejects unsupported extension, mismatched MIME, zero and files above 10 MB', () => {
    expect(() => validateDocumentDeclaration({ fileExtension: 'svg', contentType: 'image/svg+xml', sizeBytes: 1 })).toThrow(BadRequestException);
    expect(() => validateDocumentDeclaration({ fileExtension: 'pdf', contentType: 'image/jpeg', sizeBytes: 1 })).toThrow(BadRequestException);
    expect(() => validateDocumentDeclaration({ fileExtension: 'pdf', contentType: 'application/pdf', sizeBytes: 0 })).toThrow(BadRequestException);
    expect(() => validateDocumentDeclaration({ fileExtension: 'pdf', contentType: 'application/pdf', sizeBytes: 10 * 1024 * 1024 + 1 })).toThrow(BadRequestException);
  });

  it('checks signature, extension, MIME metadata and actual length', () => {
    const pdf = Buffer.from('%PDF-1.7 sample');
    expect(detectDocumentMime(pdf)).toBe('application/pdf');
    expect(validateStoredDocument(pdf, { fileExtension: 'pdf', contentType: 'application/pdf', sizeBytes: pdf.length }, 'application/pdf')).toBe('application/pdf');
    expect(() => validateStoredDocument(pdf, { fileExtension: 'jpg', contentType: 'image/jpeg', sizeBytes: pdf.length }, 'image/jpeg')).toThrow(BadRequestException);
    expect(() => validateStoredDocument(Buffer.from('not a file'), { fileExtension: 'pdf', contentType: 'application/pdf', sizeBytes: 9 }, 'application/pdf')).toThrow(BadRequestException);
    expect(() => validateStoredDocument(pdf, { fileExtension: 'pdf', contentType: 'application/pdf', sizeBytes: 2 }, 'application/pdf')).toThrow(BadRequestException);
  });

  it('accepts a 633-byte PDF only when the declaration also says 633 bytes', () => {
    const pdf = Buffer.alloc(633);
    pdf.write('%PDF-1.7 sample');
    const declaration = { fileExtension: 'pdf', contentType: 'application/pdf', sizeBytes: 633 };
    expect(validateStoredDocument(pdf, declaration, 'application/pdf')).toBe('application/pdf');
    expect(() => validateStoredDocument(pdf, { ...declaration, sizeBytes: 632 }, 'application/pdf')).toThrow(BadRequestException);
  });
});
