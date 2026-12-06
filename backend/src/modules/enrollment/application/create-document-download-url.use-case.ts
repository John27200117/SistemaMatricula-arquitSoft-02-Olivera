import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';
import { SupabaseDocumentStorageAdapter } from '../infrastructure/supabase-document-storage.adapter.js';
import { validateStoredDocument } from '../infrastructure/document-file-validator.js';

@Injectable()
export class CreateDocumentDownloadUrlUseCase {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: SupabaseDocumentStorageAdapter,
  ) {}

  async execute(requestId: string, documentId: string, userId: string, roles: string[]) {
    const request = await this.prisma.enrollmentRequest.findUnique({
      where: { id: requestId },
      select: { id: true, submittedByUserId: true },
    });
    if (!request) throw new NotFoundException('La solicitud no existe.');
    const isOwner = request.submittedByUserId === userId;
    const isAdministrator = roles.includes('ADMINISTRADOR');
    if (!isOwner && !isAdministrator) throw new NotFoundException('El documento no existe.');

    const document = await this.prisma.requestDocument.findFirst({
      where: { id: documentId, requestId },
      select: { id: true, storageKey: true, availabilityStatus: true, contentType: true, sizeBytes: true, confirmedAt: true },
    });
    if (!document) throw new NotFoundException('El documento no existe.');

    const object = await this.storage.downloadObject(document.storageKey);
    const checkedAt = new Date();
    if (!object) {
      await this.prisma.requestDocument.update({
        where: { id: document.id },
        data: { availabilityStatus: 'MISSING', availabilityCheckedAt: checkedAt },
      });
      throw new ConflictException('El archivo no está disponible en el almacenamiento.');
    }

    const extension = document.storageKey.split('.').pop()?.toLowerCase() ?? '';
    const expectedType = extension === 'pdf' ? 'application/pdf'
      : extension === 'jpg' || extension === 'jpeg' ? 'image/jpeg'
        : extension === 'png' ? 'image/png' : '';
    try {
      if (
        (document.contentType !== null && document.contentType !== expectedType) ||
        (document.sizeBytes !== null && document.sizeBytes !== BigInt(object.bytes.byteLength))
      ) throw new Error('Stored document metadata mismatch');
      validateStoredDocument(object.bytes, {
        fileExtension: extension,
        contentType: expectedType,
        sizeBytes: object.bytes.byteLength,
      }, object.contentType);
    } catch {
      throw new ConflictException('El archivo no cumple los formatos y validaciones documentales permitidos.');
    }

    // Physical presence is not a document confirmation. The database CHECK
    // requires a confirmed document with MIME and size metadata before it can
    // persist AVAILABLE, so legacy/incomplete rows stay unchanged here.
    if (document.confirmedAt !== null && document.contentType !== null && document.sizeBytes !== null) {
      await this.prisma.requestDocument.update({
        where: { id: document.id },
        data: {
          availabilityStatus: 'AVAILABLE',
          availabilityCheckedAt: checkedAt,
        },
      });
    }
    const downloadUrl = await this.storage.createSignedDownloadUrl(document.storageKey);
    return { downloadUrl, expiresInSeconds: 300 };
  }
}
