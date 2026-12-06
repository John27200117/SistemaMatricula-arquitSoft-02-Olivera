import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService } from '../../../shared/infrastructure/prisma.service.js';
import { SupabaseDocumentStorageAdapter } from '../infrastructure/supabase-document-storage.adapter.js';
import { validateStoredDocument } from '../infrastructure/document-file-validator.js';

@Injectable()
export class ConfirmDocumentUploadUseCase {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: SupabaseDocumentStorageAdapter,
  ) {}

  async execute(requestId: string, intentId: string, userId: string) {
    const intent = await this.prisma.documentUploadIntent.findFirst({
      where: { id: intentId, requestId, requestedByUserId: userId },
      include: { resultingDocument: true },
    });
    if (!intent) throw new NotFoundException('La autorización de carga no existe.');
    if (intent.resultingDocument) {
      const existing = await this.prisma.requestDocument.findUnique({
        where: { id: intent.resultingDocument.id },
        include: { reviews: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { decision: true }, take: 1 } },
      });
      return this.toResponse(existing ?? intent.resultingDocument);
    }
    // Fail fast for an already expired capability. The same deadline is checked
    // again atomically below to cover expiry while Storage is being inspected.
    if (intent.expiresAt.getTime() <= Date.now()) {
      throw new ConflictException('La autorización de carga expiró o ya fue procesada.');
    }

    const request = await this.prisma.enrollmentRequest.findFirst({
      where: { id: requestId, submittedByUserId: userId },
      select: { id: true, status: true },
    });
    if (!request || !['PENDIENTE', 'OBSERVADA'].includes(request.status)) {
      throw new ConflictException('La solicitud ya no admite confirmar documentos.');
    }

    const object = await this.storage.downloadObject(intent.storageKey);
    if (!object) throw new ConflictException('El archivo todavía no existe en el almacenamiento.');
    const contentType = validateStoredDocument(
      object.bytes,
      {
        fileExtension: intent.fileExtension,
        contentType: intent.declaredContentType,
        sizeBytes: Number(intent.declaredSizeBytes),
      },
      object.contentType,
    );
    const now = new Date();

    try {
      const document = await this.prisma.$transaction(async (tx) => {
        const currentIntent = await tx.documentUploadIntent.findUnique({ where: { id: intentId } });
        if (!currentIntent) throw new NotFoundException('La autorización de carga no existe.');
        const currentRequest = await tx.enrollmentRequest.findFirst({
          where: { id: requestId, submittedByUserId: userId },
          select: { status: true },
        });
        if (!currentRequest || !['PENDIENTE', 'OBSERVADA'].includes(currentRequest.status)) {
          throw new ConflictException('La solicitud ya no admite confirmar documentos.');
        }
        const claimed = await tx.documentUploadIntent.updateMany({
          where: { id: intentId, confirmedAt: null, expiresAt: { gt: now } },
          data: { confirmedAt: now },
        });
        if (claimed.count !== 1) {
          const alreadyCreated = await tx.requestDocument.findUnique({
            where: { uploadIntentId: intentId },
            include: { reviews: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { decision: true }, take: 1 } },
          });
          if (alreadyCreated) return alreadyCreated;
          throw new ConflictException('La autorización expiró o ya fue procesada.');
        }

        if (currentIntent.supersedesDocumentId) {
          const previous = await tx.requestDocument.findFirst({
            where: {
              id: currentIntent.supersedesDocumentId,
              requestId,
              requirementSetId: currentIntent.requirementSetId,
              versionSeriesId: currentIntent.versionSeriesId,
              requirementSetItemId: currentIntent.requirementSetItemId,
              nextVersion: null,
            },
            select: { id: true },
          });
          if (!previous) throw new ConflictException('La versión anterior ya fue reemplazada.');
        }

        const aggregate = await tx.requestDocument.aggregate({
          where: { versionSeriesId: currentIntent.versionSeriesId },
          _max: { version: true },
        });
        const version = (aggregate._max.version ?? 0) + 1;
        const created = await tx.requestDocument.create({
          data: {
            requestId,
            requirementSetId: currentIntent.requirementSetId,
            requirementSetItemId: currentIntent.requirementSetItemId,
            evidenceTypeCode: currentIntent.evidenceTypeCode,
            storageKey: currentIntent.storageKey,
            category: currentIntent.category,
            version,
            versionSeriesId: currentIntent.versionSeriesId,
            supersedesDocumentId: currentIntent.supersedesDocumentId,
            uploadIntentId: currentIntent.id,
            contentType,
            sizeBytes: BigInt(object.bytes.byteLength),
            availabilityStatus: 'AVAILABLE',
            availabilityCheckedAt: now,
            confirmedAt: now,
            uploadedByUserId: userId,
          },
        });
        return created;
      });
      return this.toResponse(document);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Otra carga creó primero una versión vigente del documento.');
      }
      throw error;
    }
  }

  private toResponse(document: {
    id: string;
    requirementSetItemId: string | null;
    evidenceTypeCode: string | null;
    category: string | null;
    version: number;
    contentType: string | null;
    sizeBytes: bigint | null;
    availabilityStatus: string;
    uploadedAt: Date;
    confirmedAt: Date | null;
    reviews?: { decision: string }[];
  }) {
    return {
      id: document.id,
      requirementSetItemId: document.requirementSetItemId,
      evidenceTypeCode: document.evidenceTypeCode,
      category: document.category,
      version: document.version,
      contentType: document.contentType,
      sizeBytes: document.sizeBytes === null ? null : Number(document.sizeBytes),
      availabilityStatus: document.availabilityStatus,
      uploadedAt: document.uploadedAt,
      confirmedAt: document.confirmedAt,
      reviewStatus: document.reviews?.[0]?.decision ?? 'PENDING_REVIEW',
    };
  }
}
